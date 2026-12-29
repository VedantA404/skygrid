/**
 * Development-only alert engine verification script.
 *
 * Strictly isolated from production:
 * - Refuses to run when NODE_ENV === 'production'.
 * - Uses a dedicated temporary SQLite file (never opens data/skygrid.db).
 * - Cleans up the temp file automatically when finished.
 *
 * Run from C:\Skygrid\server:
 *   npx tsx scripts/simulate-alerts.ts
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  initDatabase,
  closeDatabase,
  createMonitoringZone,
  queryAlerts,
  acknowledgeAlertById,
} from '../src/db.js';
import { processAircraftObservations } from '../src/alertEngine.js';
import type { AircraftState } from '../src/types.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run simulation script when NODE_ENV=production.');
  process.exit(1);
}

const tempDbPath = path.join(os.tmpdir(), `skygrid-alert-sim-${Date.now()}.db`);

function makeAircraft(
  lat: number,
  lon: number,
  lastContact: number,
  overrides: Partial<AircraftState> = {},
): AircraftState {
  return {
    icao24: '800b12',
    callsign: 'AIC101',
    originCountry: 'India',
    latitude: lat,
    longitude: lon,
    barometricAltitude: 9000,
    geometricAltitude: 9100,
    onGround: false,
    velocity: 210,
    heading: 90,
    verticalRate: 0,
    lastContact,
    isDemo: false,
    ...overrides,
  };
}

try {
  initDatabase(tempDbPath);

  const zone = createMonitoringZone({
    id: 'sim-mumbai-tma',
    name: 'Mumbai TMA (Sim)',
    south: 18.8,
    west: 72.6,
    north: 19.3,
    east: 73.1,
    enabled: true,
    createdAt: Date.now(),
  });

  console.log(`1. Created zone "${zone.name}" in isolated DB: ${tempDbPath}`);

  const t0 = Math.floor(Date.now() / 1000) - 300;
  console.log('2. First observation outside zone (should establish baseline, 0 alerts):',
    processAircraftObservations([makeAircraft(18.5, 72.2, t0)], { source: 'live', upstreamStatus: 'ok' }));

  console.log('3. Aircraft enters zone (should create 1 ZONE_ENTRY alert):',
    processAircraftObservations([makeAircraft(19.05, 72.85, t0 + 30)], { source: 'live', upstreamStatus: 'ok' }));

  console.log('4. Aircraft stays inside zone (should create 0 duplicate alerts):',
    processAircraftObservations([makeAircraft(19.08, 72.88, t0 + 60)], { source: 'live', upstreamStatus: 'ok' }));

  console.log('5. Demo aircraft enters zone (should be excluded, 0 alerts):',
    processAircraftObservations([makeAircraft(19.05, 72.85, t0 + 90, { icao24: 'demo01', isDemo: true })], { source: 'live', upstreamStatus: 'ok' }));

  console.log('6. Simulated backend restart (closing & reopening isolated DB)...');
  closeDatabase();
  initDatabase(tempDbPath);

  console.log('7. Aircraft exits zone after restart (should create 1 ZONE_EXIT alert):',
    processAircraftObservations([makeAircraft(19.6, 73.4, t0 + 120)], { source: 'live', upstreamStatus: 'ok' }));

  const beforeAck = queryAlerts();
  console.log(`8. Recorded alerts (${beforeAck.total} total, ${beforeAck.unacknowledgedCount} unacknowledged):`);
  for (const a of beforeAck.data) {
    console.log(`   - [${a.severity}] ${a.type}: ${a.message} (ack=${a.acknowledged})`);
  }

  if (beforeAck.data[0]) {
    const acked = acknowledgeAlertById(beforeAck.data[0].id);
    console.log(`9. Acknowledged alert #${acked?.id}: ack=${acked?.acknowledged}, at=${acked?.acknowledgedAt}`);
  }
} finally {
  closeDatabase();
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${tempDbPath}${suffix}`;
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }
  console.log('Cleaned up isolated temp database. Production data untouched.');
}
