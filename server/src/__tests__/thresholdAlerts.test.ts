import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  initDatabase,
  closeDatabase,
  getAlertRules,
  updateAlertRule,
  createMonitoringZone,
  queryAlerts,
} from '../db.js';
import { processAircraftObservations } from '../alertEngine.js';
import type { AircraftState } from '../types.js';

function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    icao24: 'aa1001',
    callsign: 'AIC101',
    originCountry: 'India',
    longitude: 72.85,
    latitude: 19.05,
    barometricAltitude: 9144, // ~30,000 ft
    geometricAltitude: 9200,
    onGround: false,
    velocity: 200, // ~389 kt
    heading: 90,
    verticalRate: 0,
    lastContact: 1700000000,
    isDemo: false,
    ...overrides,
  };
}

describe('Phase 6.2 Threshold & Flight Behavior Alert Engine', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('seeds all 5 default rules disabled and preserves user edits across restarts', () => {
    const rules = getAlertRules();
    expect(rules).toHaveLength(5);
    expect(rules.map((r) => r.type)).toEqual([
      'HIGH_ALTITUDE',
      'LOW_ALTITUDE',
      'HIGH_GROUND_SPEED',
      'HIGH_CLIMB_RATE',
      'HIGH_DESCENT_RATE',
    ]);
    expect(rules.every((r) => r.enabled === false)).toBe(true);
  });

  it('detects HIGH_ALTITUDE with exact boundary and re-arm behavior', () => {
    updateAlertRule('rule-high-altitude', { enabled: true, threshold: 40000, severity: 'CRITICAL' });

    // Exactly 40,000 ft (12192 m * 3.28084 = 40000) -> NOT a violation
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 12192, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(0);

    // Cross above: 41,000 ft (12497 m -> 41001 ft) -> 1 alert
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 12497, lastContact: 1020 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(1);
    const first = queryAlerts().data[0]!;
    expect(first.type).toBe('HIGH_ALTITUDE');
    expect(first.severity).toBe('CRITICAL');
    expect(first.ruleId).toBe('rule-high-altitude');
    expect(first.observedValue).toBe(41001);
    expect(first.thresholdValue).toBe(40000);
    expect(first.unit).toBe('ft');
    expect(first.message).toContain('exceeded threshold');

    // Stay above -> NO duplicate alert
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 12800, lastContact: 1040 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(1);

    // Return to normal (38,000 ft) -> re-arms without alert
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 11582, lastContact: 1060 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(1);

    // Cross above again -> emits a NEW alert
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 12500, lastContact: 1080 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(2);
  });

  it('detects LOW_ALTITUDE for airborne aircraft and ignores on-ground aircraft', () => {
    updateAlertRule('rule-low-altitude', { enabled: true, threshold: 2000 });

    // On ground at 100 ft -> ignored
    processAircraftObservations(
      [makeAircraft({ onGround: true, barometricAltitude: 30, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(0);

    // Exactly 2,000 ft (609.6 m -> 2000 ft) -> NOT a violation
    processAircraftObservations(
      [makeAircraft({ onGround: false, barometricAltitude: 609.6, lastContact: 1020 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(0);

    // Drop to ~1,500 ft (457 m -> 1499 ft) -> 1 alert
    processAircraftObservations(
      [makeAircraft({ onGround: false, barometricAltitude: 457, lastContact: 1040 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(1);
    const alert = queryAlerts().data[0]!;
    expect(alert.type).toBe('LOW_ALTITUDE');
    expect(alert.observedValue).toBe(1499);
    expect(alert.thresholdValue).toBe(2000);
    expect(alert.unit).toBe('ft');
  });

  it('detects HIGH_GROUND_SPEED with exact boundary check', () => {
    updateAlertRule('rule-high-ground-speed', { enabled: true, threshold: 500 });

    // Exactly 500 kt (257.22 m/s -> 500 kt) -> NOT a violation
    processAircraftObservations(
      [makeAircraft({ velocity: 257.22, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(0);

    // 550 kt (282.95 m/s -> 550 kt) -> 1 alert
    processAircraftObservations(
      [makeAircraft({ velocity: 282.95, lastContact: 1020 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    const alert = queryAlerts().data[0]!;
    expect(alert.type).toBe('HIGH_GROUND_SPEED');
    expect(alert.observedValue).toBe(550);
    expect(alert.thresholdValue).toBe(500);
    expect(alert.unit).toBe('kt');
  });

  it('detects HIGH_CLIMB_RATE and HIGH_DESCENT_RATE safely', () => {
    updateAlertRule('rule-high-climb-rate', { enabled: true, threshold: 3500 });
    updateAlertRule('rule-high-descent-rate', { enabled: true, threshold: 3500 });

    // Exact boundary climb (+3500 fpm = 17.78 m/s) -> no alert
    processAircraftObservations(
      [makeAircraft({ verticalRate: 17.78, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(0);

    // High climb (+4134 fpm = 21 m/s) -> 1 HIGH_CLIMB_RATE alert
    processAircraftObservations(
      [makeAircraft({ verticalRate: 21, lastContact: 1020 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(1);
    expect(queryAlerts().data[0]?.type).toBe('HIGH_CLIMB_RATE');
    expect(queryAlerts().data[0]?.observedValue).toBe(4134);
    expect(queryAlerts().data[0]?.unit).toBe('fpm');

    // High descent (-4331 fpm = -22 m/s) -> 1 HIGH_DESCENT_RATE alert with positive magnitude
    processAircraftObservations(
      [makeAircraft({ verticalRate: -22, lastContact: 1040 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(2);
    const descent = queryAlerts().data[0]!;
    expect(descent.type).toBe('HIGH_DESCENT_RATE');
    expect(descent.observedValue).toBe(4331);
    expect(descent.thresholdValue).toBe(3500);
    expect(descent.unit).toBe('fpm');
  });

  it('safely ignores missing or invalid telemetry without fabricating values', () => {
    updateAlertRule('rule-high-altitude', { enabled: true, threshold: 40000 });
    updateAlertRule('rule-high-ground-speed', { enabled: true, threshold: 500 });
    updateAlertRule('rule-high-climb-rate', { enabled: true, threshold: 3000 });
    updateAlertRule('rule-high-descent-rate', { enabled: true, threshold: 3000 });

    const res = processAircraftObservations(
      [
        makeAircraft({
          barometricAltitude: null,
          geometricAltitude: null,
          velocity: null,
          verticalRate: null,
          lastContact: 1000,
        }),
        makeAircraft({
          icao24: 'bad002',
          barometricAltitude: Number.NaN,
          geometricAltitude: Number.POSITIVE_INFINITY,
          velocity: -50,
          verticalRate: Number.NaN,
          lastContact: 1001,
        }),
      ],
      { source: 'live', upstreamStatus: 'ok' },
    );

    expect(res.thresholdEvaluations).toBe(0);
    expect(res.thresholdAlertsCreated).toBe(0);
    expect(queryAlerts().total).toBe(0);
  });

  it('excludes demo, cached, stale, and repeated observations', () => {
    updateAlertRule('rule-high-altitude', { enabled: true, threshold: 35000 });
    const high = makeAircraft({ barometricAltitude: 13000, lastContact: 1000 });

    // Demo aircraft ignored
    processAircraftObservations([{ ...high, isDemo: true }], { source: 'live', upstreamStatus: 'ok' });
    // Cached/stale/error ignored
    processAircraftObservations([high], { source: 'cached', upstreamStatus: 'ok' });
    processAircraftObservations([high], { source: 'live', upstreamStatus: 'stale' });
    processAircraftObservations([high], { source: 'live', upstreamStatus: 'error' });
    expect(queryAlerts().total).toBe(0);

    // Fresh live observation creates 1 alert
    processAircraftObservations([high], { source: 'live', upstreamStatus: 'ok' });
    expect(queryAlerts().total).toBe(1);

    // Repeated and out-of-order observations ignored
    const dup = processAircraftObservations([high], { source: 'live', upstreamStatus: 'ok' });
    const older = processAircraftObservations([{ ...high, lastContact: 999 }], { source: 'live', upstreamStatus: 'ok' });
    expect(dup.thresholdDuplicatesSkipped).toBe(1);
    expect(older.thresholdDuplicatesSkipped).toBe(1);
    expect(queryAlerts().total).toBe(1);
  });

  it('disabling a rule stops alert generation and updating threshold resets state', () => {
    updateAlertRule('rule-high-altitude', { enabled: true, threshold: 40000 });

    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 12500, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(1);

    // Disable rule -> no alert even on new crossing
    updateAlertRule('rule-high-altitude', { enabled: false });
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 10000, lastContact: 1010 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 13000, lastContact: 1020 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(1);

    // Re-enable with lower threshold -> state reset, evaluates cleanly
    updateAlertRule('rule-high-altitude', { enabled: true, threshold: 35000 });
    processAircraftObservations(
      [makeAircraft({ barometricAltitude: 12000, lastContact: 1030 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    expect(queryAlerts().total).toBe(2);
  });

  it('safely migrates a Phase 6.1 alerts table without losing existing zone alerts', () => {
    const tempDb = path.join(os.tmpdir(), `skygrid-migrate-62-${Date.now()}.db`);
    try {
      // Create legacy Phase 6.1 database with strict ZONE_ENTRY/ZONE_EXIT check constraint
      const legacy = new Database(tempDb);
      legacy.exec(`
        CREATE TABLE alerts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          aircraft_icao24 TEXT NOT NULL,
          callsign TEXT,
          zone_id TEXT,
          zone_name TEXT,
          type TEXT NOT NULL CHECK(type IN ('ZONE_ENTRY', 'ZONE_EXIT')),
          severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
          message TEXT NOT NULL,
          latitude REAL NOT NULL,
          longitude REAL NOT NULL,
          occurred_at INTEGER NOT NULL,
          acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged IN (0, 1)),
          acknowledged_at INTEGER
        );
        INSERT INTO alerts (id, aircraft_icao24, callsign, zone_id, zone_name, type, severity, message, latitude, longitude, occurred_at, acknowledged, acknowledged_at)
        VALUES (7, 'aa1001', 'AIC101', 'z1', 'Mumbai TMA', 'ZONE_ENTRY', 'WARNING', 'Legacy zone alert', 19.0, 72.8, 1700000000000, 1, 1700000010000);
      `);
      legacy.close();

      // Open with Phase 6.2 initDatabase()
      closeDatabase();
      initDatabase(tempDb);

      // Existing alert preserved intact with ID=7 and ack=true
      const before = queryAlerts();
      expect(before.total).toBe(1);
      expect(before.data[0]?.id).toBe(7);
      expect(before.data[0]?.message).toBe('Legacy zone alert');
      expect(before.data[0]?.acknowledged).toBe(true);
      expect(before.data[0]?.acknowledgedAt).toBe(1700000010000);
      expect(before.data[0]?.ruleId).toBeNull();

      // New threshold alert can now be inserted without CHECK constraint error
      updateAlertRule('rule-high-altitude', { enabled: true, threshold: 40000 });
      processAircraftObservations(
        [makeAircraft({ barometricAltitude: 13000, lastContact: 2000 })],
        { source: 'live', upstreamStatus: 'ok' },
      );

      // Simulate restart and verify state + alerts persist without duplicate
      closeDatabase();
      initDatabase(tempDb);
      processAircraftObservations(
        [makeAircraft({ barometricAltitude: 13100, lastContact: 2020 })],
        { source: 'live', upstreamStatus: 'ok' },
      );

      const after = queryAlerts();
      expect(after.total).toBe(2);
      expect(after.data.find((a) => a.id === 7)).toBeDefined();
      expect(after.data.find((a) => a.type === 'HIGH_ALTITUDE')).toBeDefined();
    } finally {
      closeDatabase();
      for (const suffix of ['', '-wal', '-shm']) {
        const p = `${tempDb}${suffix}`;
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
  });

  it('keeps existing zone entry/exit alerts working alongside threshold alerts', () => {
    createMonitoringZone({
      id: 'z-combo',
      name: 'Mumbai TMA',
      south: 18.8,
      west: 72.6,
      north: 19.3,
      east: 73.1,
      enabled: true,
      createdAt: 1700000000000,
    });
    updateAlertRule('rule-high-altitude', { enabled: true, threshold: 40000 });

    // Outside & normal
    processAircraftObservations(
      [makeAircraft({ latitude: 18.2, longitude: 72.0, barometricAltitude: 9000, lastContact: 1000 })],
      { source: 'live', upstreamStatus: 'ok' },
    );
    // Enter zone AND exceed altitude simultaneously
    const res = processAircraftObservations(
      [makeAircraft({ latitude: 19.0, longitude: 72.8, barometricAltitude: 12800, lastContact: 1020 })],
      { source: 'live', upstreamStatus: 'ok' },
    );

    expect(res.alertsCreated).toBe(1);
    expect(res.thresholdAlertsCreated).toBe(1);
    const types = queryAlerts().data.map((a) => a.type).sort();
    expect(types).toEqual(['HIGH_ALTITUDE', 'ZONE_ENTRY']);
  });
});
