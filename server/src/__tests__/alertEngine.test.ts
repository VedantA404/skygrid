import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  initDatabase,
  closeDatabase,
  createMonitoringZone,
  syncMonitoringZones,
  updateMonitoringZone,
  deleteMonitoringZone,
  getMonitoringZones,
  queryAlerts,
  acknowledgeAlertById,
  acknowledgeAllAlerts,
} from '../db.js';
import { processAircraftObservations, isPointInZone } from '../alertEngine.js';
import type { AircraftState } from '../types.js';

function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    icao24: 'aa1001',
    callsign: 'AIC101',
    originCountry: 'India',
    longitude: 72.85,
    latitude: 19.05,
    barometricAltitude: 9000,
    geometricAltitude: 9100,
    onGround: false,
    velocity: 210,
    heading: 90,
    verticalRate: 0,
    lastContact: 1700000000,
    isDemo: false,
    ...overrides,
  };
}

function addZone(id = 'zone-1', overrides: Partial<{
  name: string;
  south: number;
  west: number;
  north: number;
  east: number;
  enabled: boolean;
}> = {}) {
  return createMonitoringZone({
    id,
    name: overrides.name ?? 'Mumbai TMA',
    south: overrides.south ?? 18.8,
    west: overrides.west ?? 72.6,
    north: overrides.north ?? 19.3,
    east: overrides.east ?? 73.1,
    enabled: overrides.enabled ?? true,
    createdAt: 1700000000000,
  });
}

describe('Alert Engine unit tests', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('matches inclusive point-in-zone bounding box geometry', () => {
    const zone = addZone('geom-zone');
    expect(isPointInZone(19.0, 72.8, zone)).toBe(true);
    expect(isPointInZone(18.8, 72.6, zone)).toBe(true); // SW corner
    expect(isPointInZone(19.3, 73.1, zone)).toBe(true); // NE corner
    expect(isPointInZone(18.79, 72.8, zone)).toBe(false);
    expect(isPointInZone(19.0, 73.11, zone)).toBe(false);
  });

  it('establishes initial state without creating alerts for either inside or outside', () => {
    addZone();

    const res = processAircraftObservations(
      [
        makeAircraft({ icao24: 'in0001', latitude: 19.0, longitude: 72.8, lastContact: 100 }),
        makeAircraft({ icao24: 'out001', latitude: 20.5, longitude: 74.0, lastContact: 100 }),
      ],
      { source: 'live', upstreamStatus: 'ok' },
    );

    expect(res.skipped).toBe(false);
    expect(res.initialStatesCreated).toBe(2);
    expect(res.alertsCreated).toBe(0);
    expect(queryAlerts().total).toBe(0);
  });

  it('detects zone entry on transition from outside to inside', () => {
    addZone();

    processAircraftObservations(
      [makeAircraft({ latitude: 18.2, longitude: 72.1, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(0);

    const entryRes = processAircraftObservations(
      [makeAircraft({ latitude: 19.05, longitude: 72.85, lastContact: 1030 })],
      { source: 'live', upstreamStatus: 'ok' },
    );

    expect(entryRes.alertsCreated).toBe(1);
    const alerts = queryAlerts();
    expect(alerts.total).toBe(1);
    expect(alerts.data[0]?.type).toBe('ZONE_ENTRY');
    expect(alerts.data[0]?.severity).toBe('WARNING');
    expect(alerts.data[0]?.aircraftIcao24).toBe('aa1001');
    expect(alerts.data[0]?.callsign).toBe('AIC101');
    expect(alerts.data[0]?.zoneId).toBe('zone-1');
    expect(alerts.data[0]?.zoneName).toBe('Mumbai TMA');
    expect(alerts.data[0]?.occurredAt).toBe(1030 * 1000);
    expect(alerts.data[0]?.acknowledged).toBe(false);
    expect(alerts.data[0]?.message).toContain('AIC101');
    expect(alerts.data[0]?.message).toContain('AA1001');
  });

  it('detects zone exit on transition from inside to outside', () => {
    addZone();

    processAircraftObservations(
      [makeAircraft({ latitude: 19.05, longitude: 72.85, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );

    const exitRes = processAircraftObservations(
      [makeAircraft({ latitude: 19.6, longitude: 73.5, lastContact: 1030 })],
      { source: 'live', upstreamStatus: 'ok' },
    );

    expect(exitRes.alertsCreated).toBe(1);
    const alerts = queryAlerts();
    expect(alerts.data[0]?.type).toBe('ZONE_EXIT');
    expect(alerts.data[0]?.severity).toBe('INFO');
    expect(alerts.data[0]?.latitude).toBe(19.6);
    expect(alerts.data[0]?.longitude).toBe(73.5);
  });

  it('never generates repeated alerts while aircraft remains inside or outside', () => {
    addZone();

    // Start outside
    processAircraftObservations([makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1000 })], { source: 'live' });
    // Still outside
    processAircraftObservations([makeAircraft({ latitude: 18.1, longitude: 72.1, lastContact: 1010 })], { source: 'live' });
    expect(queryAlerts().total).toBe(0);

    // Enter zone
    processAircraftObservations([makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })], { source: 'live' });
    expect(queryAlerts().total).toBe(1);

    // Stay inside for multiple ticks
    processAircraftObservations([makeAircraft({ latitude: 19.1, longitude: 72.9, lastContact: 1030 })], { source: 'live' });
    processAircraftObservations([makeAircraft({ latitude: 19.2, longitude: 73.0, lastContact: 1040 })], { source: 'live' });
    expect(queryAlerts().total).toBe(1);

    // Exit zone
    processAircraftObservations([makeAircraft({ latitude: 19.8, longitude: 73.8, lastContact: 1050 })], { source: 'live' });
    expect(queryAlerts().total).toBe(2);

    // Stay outside
    processAircraftObservations([makeAircraft({ latitude: 20.0, longitude: 74.0, lastContact: 1060 })], { source: 'live' });
    expect(queryAlerts().total).toBe(2);
  });

  it('handles missing callsign using ICAO24 in message', () => {
    addZone();

    processAircraftObservations(
      [makeAircraft({ icao24: 'ab12cd', callsign: null, latitude: 18.0, longitude: 72.0, lastContact: 1000 })],
      { source: 'live' },
    );
    processAircraftObservations(
      [makeAircraft({ icao24: 'ab12cd', callsign: '   ', latitude: 19.0, longitude: 72.8, lastContact: 1010 })],
      { source: 'live' },
    );

    const alert = queryAlerts().data[0];
    expect(alert?.callsign).toBeNull();
    expect(alert?.message).toBe('AB12CD entered zone "Mumbai TMA"');
  });

  it('tracks multiple aircraft independently across the same zone', () => {
    addZone();

    // Baseline: A outside, B inside
    processAircraftObservations(
      [
        makeAircraft({ icao24: 'ac0001', callsign: 'FLT1', latitude: 18.0, longitude: 72.0, lastContact: 1000 }),
        makeAircraft({ icao24: 'ac0002', callsign: 'FLT2', latitude: 19.0, longitude: 72.8, lastContact: 1000 }),
      ],
      { source: 'live' },
    );

    // Swap: A enters, B exits
    const res = processAircraftObservations(
      [
        makeAircraft({ icao24: 'ac0001', callsign: 'FLT1', latitude: 19.0, longitude: 72.8, lastContact: 1020 }),
        makeAircraft({ icao24: 'ac0002', callsign: 'FLT2', latitude: 20.0, longitude: 74.0, lastContact: 1020 }),
      ],
      { source: 'live' },
    );

    expect(res.alertsCreated).toBe(2);
    const alerts = queryAlerts().data;
    expect(alerts.find((a) => a.aircraftIcao24 === 'ac0001')?.type).toBe('ZONE_ENTRY');
    expect(alerts.find((a) => a.aircraftIcao24 === 'ac0002')?.type).toBe('ZONE_EXIT');
  });

  it('tracks a single aircraft across multiple enabled zones and ignores disabled zones', () => {
    addZone('zone-a', { name: 'Zone A', south: 18.8, west: 72.6, north: 19.3, east: 73.1, enabled: true });
    addZone('zone-b', { name: 'Zone B', south: 19.1, west: 72.9, north: 19.6, east: 73.4, enabled: true });
    addZone('zone-off', { name: 'Disabled Zone', south: 18.0, west: 72.0, north: 20.0, east: 74.0, enabled: false });

    // Start outside both A and B
    processAircraftObservations(
      [makeAircraft({ latitude: 18.5, longitude: 72.2, lastContact: 1000 })],
      { source: 'live' },
    );

    // Move into overlap of A and B
    const res = processAircraftObservations(
      [makeAircraft({ latitude: 19.2, longitude: 73.0, lastContact: 1020 })],
      { source: 'live' },
    );

    expect(res.alertsCreated).toBe(2);
    const zoneIds = queryAlerts().data.map((a) => a.zoneId).sort();
    expect(zoneIds).toEqual(['zone-a', 'zone-b']);
  });

  it('ignores invalid coordinates without corrupting state', () => {
    addZone();

    processAircraftObservations(
      [makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1000 })],
      { source: 'live' },
    );

    const badSamples: Array<Partial<AircraftState>> = [
      { latitude: null, longitude: 72.8, lastContact: 1010 },
      { latitude: 19.0, longitude: null, lastContact: 1011 },
      { latitude: Number.NaN, longitude: 72.8, lastContact: 1012 },
      { latitude: 19.0, longitude: Number.POSITIVE_INFINITY, lastContact: 1013 },
      { latitude: 95, longitude: 72.8, lastContact: 1014 },
      { latitude: 19.0, longitude: 185, lastContact: 1015 },
    ];

    const res = processAircraftObservations(
      badSamples.map((s) => makeAircraft(s)),
      { source: 'live' },
    );

    expect(res.alertsCreated).toBe(0);
    expect(res.evaluatedPairs).toBe(0);
    expect(queryAlerts().total).toBe(0);
  });

  it('excludes demo aircraft completely', () => {
    addZone();

    processAircraftObservations(
      [makeAircraft({ icao24: 'demo01', isDemo: true, latitude: 18.0, longitude: 72.0, lastContact: 1000 })],
      { source: 'live' },
    );
    processAircraftObservations(
      [makeAircraft({ icao24: 'demo01', isDemo: true, latitude: 19.0, longitude: 72.8, lastContact: 1020 })],
      { source: 'live' },
    );

    expect(queryAlerts().total).toBe(0);
  });

  it('excludes cached, stale, rate-limited, and error fallback data', () => {
    addZone();

    processAircraftObservations(
      [makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );

    const inside = [makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })];

    expect(processAircraftObservations(inside, { source: 'cached', upstreamStatus: 'ok' }).skipped).toBe(true);
    expect(processAircraftObservations(inside, { source: 'live', upstreamStatus: 'stale' }).skipped).toBe(true);
    expect(processAircraftObservations(inside, { source: 'live', upstreamStatus: 'rate_limited' }).skipped).toBe(true);
    expect(processAircraftObservations(inside, { source: 'live', upstreamStatus: 'error' }).skipped).toBe(true);
    expect(processAircraftObservations(inside, { source: 'live', upstreamStatus: 'ok', isStale: true }).skipped).toBe(true);

    expect(queryAlerts().total).toBe(0);
  });

  it('prevents duplicate and out-of-order observation processing', () => {
    addZone();

    processAircraftObservations([makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1000 })], { source: 'live' });
    processAircraftObservations([makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })], { source: 'live' });

    // Exact same observation timestamp repeated
    const dupRes = processAircraftObservations(
      [makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1020 })],
      { source: 'live' },
    );
    expect(dupRes.duplicatesSkipped).toBe(1);
    expect(dupRes.alertsCreated).toBe(0);

    // Older out-of-order observation
    const oldRes = processAircraftObservations(
      [makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1015 })],
      { source: 'live' },
    );
    expect(oldRes.duplicatesSkipped).toBe(1);
    expect(oldRes.alertsCreated).toBe(0);

    expect(queryAlerts().total).toBe(1);
  });

  it('does not invent exit alerts when aircraft disappear from observations', () => {
    addZone();

    processAircraftObservations(
      [makeAircraft({ icao24: 'vanish1', latitude: 19.0, longitude: 72.8, lastContact: 1000 })],
      { source: 'live' },
    );

    // Empty observation batch and another aircraft batch
    processAircraftObservations([], { source: 'live' });
    processAircraftObservations(
      [makeAircraft({ icao24: 'other01', latitude: 18.0, longitude: 72.0, lastContact: 1020 })],
      { source: 'live' },
    );

    expect(queryAlerts().total).toBe(0);
  });

  it('recovers exact prior aircraft-zone state after backend restart without duplicate alerts', () => {
    const tempDb = path.join(os.tmpdir(), `skygrid-restart-test-${Date.now()}.db`);
    try {
      closeDatabase();
      initDatabase(tempDb);
      addZone();

      // Establish outside, then enter inside
      processAircraftObservations([makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1000 })], { source: 'live' });
      processAircraftObservations([makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })], { source: 'live' });
      expect(queryAlerts().total).toBe(1);

      // Simulate restart by closing and reopening the SQLite file
      closeDatabase();
      initDatabase(tempDb);

      // Replaying the same observation must not duplicate
      const replayRes = processAircraftObservations(
        [makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })],
        { source: 'live' },
      );
      expect(replayRes.duplicatesSkipped).toBe(1);
      expect(queryAlerts().total).toBe(1);

      // Remaining inside must not emit another entry
      processAircraftObservations(
        [makeAircraft({ latitude: 19.1, longitude: 72.9, lastContact: 1040 })],
        { source: 'live' },
      );
      expect(queryAlerts().total).toBe(1);

      // Exiting after restart must emit exactly one ZONE_EXIT
      processAircraftObservations(
        [makeAircraft({ latitude: 20.0, longitude: 74.0, lastContact: 1060 })],
        { source: 'live' },
      );
      const alerts = queryAlerts();
      expect(alerts.total).toBe(2);
      expect(alerts.data[0]?.type).toBe('ZONE_EXIT');
      expect(alerts.data[1]?.type).toBe('ZONE_ENTRY');
    } finally {
      closeDatabase();
      for (const suffix of ['', '-wal', '-shm']) {
        const p = `${tempDb}${suffix}`;
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
  });

  it('syncs zones idempotently without overwriting existing server zones and preserves alerts on zone delete', () => {
    addZone('existing', { name: 'Server Name' });

    const syncRes = syncMonitoringZones([
      {
        id: 'existing',
        name: 'Stale Client Name',
        south: 18.8,
        west: 72.6,
        north: 19.3,
        east: 73.1,
        enabled: true,
        createdAt: 1000,
      },
      {
        id: 'imported-1',
        name: 'Imported Zone',
        south: 18.0,
        west: 72.0,
        north: 18.5,
        east: 72.5,
        enabled: true,
        createdAt: 2000,
      },
    ]);

    expect(syncRes.imported).toBe(1);
    const allZones = getMonitoringZones();
    expect(allZones).toHaveLength(2);
    expect(allZones.find((z) => z.id === 'existing')?.name).toBe('Server Name');
    expect(allZones.find((z) => z.id === 'imported-1')?.name).toBe('Imported Zone');

    // Generate alert in 'existing' zone
    processAircraftObservations([makeAircraft({ latitude: 18.6, longitude: 72.2, lastContact: 1000 })], { source: 'live' });
    processAircraftObservations([makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })], { source: 'live' });
    expect(queryAlerts().total).toBe(1);

    // Delete zone -> historical alert must remain preserved
    expect(deleteMonitoringZone('existing')).toBe(true);
    const alertsAfterDelete = queryAlerts();
    expect(alertsAfterDelete.total).toBe(1);
    expect(alertsAfterDelete.data[0]?.zoneName).toBe('Server Name');

    // Updating bounds resets baseline state so next observation doesn't false-alert
    updateMonitoringZone('imported-1', { north: 18.6 });
    const afterBoundsEdit = processAircraftObservations(
      [makeAircraft({ latitude: 18.55, longitude: 72.2, lastContact: 1050 })],
      { source: 'live' },
    );
    expect(afterBoundsEdit.initialStatesCreated).toBe(1);
    expect(afterBoundsEdit.alertsCreated).toBe(0);
  });

  it('acknowledges individual and all alerts idempotently', () => {
    addZone();
    processAircraftObservations([makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1000 })], { source: 'live' });
    processAircraftObservations([makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })], { source: 'live' });
    processAircraftObservations([makeAircraft({ latitude: 20.0, longitude: 74.0, lastContact: 1040 })], { source: 'live' });

    const initial = queryAlerts();
    const firstId = initial.data[0]!.id;

    const ack1 = acknowledgeAlertById(firstId, 500000);
    expect(ack1?.acknowledged).toBe(true);
    expect(ack1?.acknowledgedAt).toBe(500000);

    // Idempotent second ack preserves original timestamp
    const ack1Again = acknowledgeAlertById(firstId, 900000);
    expect(ack1Again?.acknowledgedAt).toBe(500000);

    expect(acknowledgeAllAlerts(600000)).toBe(1);
    expect(acknowledgeAllAlerts(700000)).toBe(0);
    expect(queryAlerts().unacknowledgedCount).toBe(0);
  });
});
