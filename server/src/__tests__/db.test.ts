import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  initDatabase,
  closeDatabase,
  insertAircraftPositions,
  getAircraftHistory,
  pruneOldPositions,
  ALL_ALERT_TYPES,
} from '../db.js';
import type { AircraftState } from '../types.js';

describe('SQLite database tracking & history', () => {
  beforeEach(() => {
    closeDatabase();
    // Use in-memory SQLite database for clean test isolation
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('initializes tables and indexes without error', () => {
    const db = initDatabase(':memory:');
    const tableCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='aircraft_positions'").get();
    expect(tableCheck).toBeDefined();

    const indexCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_positions_icao_recorded'").get();
    expect(indexCheck).toBeDefined();
  });

  it('inserts valid aircraft state records', () => {
    const testRecords: AircraftState[] = [
      {
        icao24: 'aa1001',
        callsign: 'AIC101',
        originCountry: 'India',
        longitude: 72.8777,
        latitude: 19.076,
        barometricAltitude: 10000,
        geometricAltitude: 10100,
        onGround: false,
        velocity: 220,
        heading: 45,
        verticalRate: 0,
        lastContact: 1700000000,
        isDemo: false,
      },
      {
        icao24: 'bb2002',
        callsign: 'IGO202',
        originCountry: 'India',
        longitude: 73.12,
        latitude: 19.22,
        barometricAltitude: null,
        geometricAltitude: 8000,
        onGround: false,
        velocity: 190,
        heading: 180,
        verticalRate: -2.5,
        lastContact: 1700000001,
        isDemo: false,
      },
    ];

    const inserted = insertAircraftPositions(testRecords, 1700000005000);
    expect(inserted).toBe(2);

    const history = getAircraftHistory('aa1001', { windowSeconds: 0 });
    expect(history).toHaveLength(1);
    expect(history[0]?.callsign).toBe('AIC101');
    expect(history[0]?.latitude).toBe(19.076);
    expect(history[0]?.longitude).toBe(72.8777);
    expect(history[0]?.altitude).toBe(10000);
    expect(history[0]?.altitudeType).toBe('BARO');
    expect(history[0]?.timestamp).toBe(1700000000);
  });

  it('falls back to geometric altitude if barometric is null', () => {
    const record: AircraftState = {
      icao24: 'geo123',
      callsign: 'GPS1',
      originCountry: 'India',
      longitude: 72.5,
      latitude: 19.1,
      barometricAltitude: null,
      geometricAltitude: 5500,
      onGround: false,
      velocity: 150,
      heading: 90,
      verticalRate: null,
      lastContact: 1700000010,
      isDemo: false,
    };

    insertAircraftPositions([record], 1700000010000);
    const history = getAircraftHistory('geo123', { windowSeconds: 0 });
    expect(history).toHaveLength(1);
    expect(history[0]?.altitude).toBe(5500);
    expect(history[0]?.altitudeType).toBe('GEO');
  });

  it('deduplicates identical observations with the same lastContact', () => {
    const record: AircraftState = {
      icao24: 'dup123',
      callsign: 'DUP1',
      originCountry: 'India',
      longitude: 72.8,
      latitude: 19.0,
      barometricAltitude: 3000,
      geometricAltitude: 3050,
      onGround: false,
      velocity: 120,
      heading: 0,
      verticalRate: 0,
      lastContact: 1700000000,
      isDemo: false,
    };

    // First insert
    const inserted1 = insertAircraftPositions([record], 1700000000000);
    expect(inserted1).toBe(1);

    // Second insert with identical lastContact (e.g. from cached poll)
    const inserted2 = insertAircraftPositions([record], 1700000015000);
    expect(inserted2).toBe(0);

    const history = getAircraftHistory('dup123', { windowSeconds: 0 });
    expect(history).toHaveLength(1);
  });

  it('records new position when lastContact updates', () => {
    const base: AircraftState = {
      icao24: 'mov123',
      callsign: 'MOV1',
      originCountry: 'India',
      longitude: 72.8,
      latitude: 19.0,
      barometricAltitude: 3000,
      geometricAltitude: 3050,
      onGround: false,
      velocity: 120,
      heading: 0,
      verticalRate: 0,
      lastContact: 1700000000,
      isDemo: false,
    };

    insertAircraftPositions([base], 1700000000000);

    const next: AircraftState = {
      ...base,
      longitude: 72.82,
      latitude: 19.05,
      lastContact: 1700000015,
    };

    const inserted2 = insertAircraftPositions([next], 1700000015000);
    expect(inserted2).toBe(1);

    const history = getAircraftHistory('mov123', { windowSeconds: 0 });
    expect(history).toHaveLength(2);
    expect(history[0]?.longitude).toBe(72.8);
    expect(history[1]?.longitude).toBe(72.82);
  });

  it('rejects demo records and records missing coordinates', () => {
    const demoRecord: AircraftState = {
      icao24: 'demo01',
      callsign: 'DEMO',
      originCountry: 'India',
      longitude: 72.8,
      latitude: 19.0,
      barometricAltitude: 1000,
      geometricAltitude: 1000,
      onGround: false,
      velocity: 100,
      heading: 0,
      verticalRate: 0,
      lastContact: 1700000000,
      isDemo: true,
    };

    const noCoords: AircraftState = {
      icao24: 'nocoord',
      callsign: 'NONE',
      originCountry: 'India',
      longitude: null,
      latitude: null,
      barometricAltitude: 1000,
      geometricAltitude: 1000,
      onGround: false,
      velocity: 100,
      heading: 0,
      verticalRate: 0,
      lastContact: 1700000000,
      isDemo: false,
    };

    const inserted = insertAircraftPositions([demoRecord, noCoords], 1700000000000);
    expect(inserted).toBe(0);

    expect(getAircraftHistory('demo01', { windowSeconds: 0 })).toHaveLength(0);
    expect(getAircraftHistory('nocoord', { windowSeconds: 0 })).toHaveLength(0);
  });

  it('filters history by windowSeconds correctly', () => {
    const now = Date.now();
    const records: AircraftState[] = [
      {
        icao24: 'time1',
        callsign: 'T1',
        originCountry: 'India',
        longitude: 72.0,
        latitude: 19.0,
        barometricAltitude: 1000,
        geometricAltitude: 1000,
        onGround: false,
        velocity: 100,
        heading: 0,
        verticalRate: 0,
        lastContact: 1000,
        isDemo: false,
      },
    ];

    // Point 1: 2 hours ago
    insertAircraftPositions(records, now - 7200 * 1000);

    // Point 2: 30 minutes ago
    const point2 = { ...records[0]!, lastContact: 1001, longitude: 72.1 };
    insertAircraftPositions([point2], now - 1800 * 1000);

    // Query 1 hour window (3600s) -> should only return point 2
    const oneHourHistory = getAircraftHistory('time1', { windowSeconds: 3600 });
    expect(oneHourHistory).toHaveLength(1);
    expect(oneHourHistory[0]?.longitude).toBe(72.1);

    // Query 3 hour window (10800s) -> should return both
    const threeHourHistory = getAircraftHistory('time1', { windowSeconds: 10800 });
    expect(threeHourHistory).toHaveLength(2);
  });

  it('prunes old positions correctly', () => {
    const now = Date.now();
    const oldRecord: AircraftState = {
      icao24: 'old01',
      callsign: 'OLD',
      originCountry: 'India',
      longitude: 72.0,
      latitude: 19.0,
      barometricAltitude: 1000,
      geometricAltitude: 1000,
      onGround: false,
      velocity: 100,
      heading: 0,
      verticalRate: 0,
      lastContact: 1000,
      isDemo: false,
    };

    // Recorded 10 days ago
    insertAircraftPositions([oldRecord], now - 10 * 86400 * 1000);

    // Recorded 1 day ago
    insertAircraftPositions([{ ...oldRecord, lastContact: 2000 }], now - 1 * 86400 * 1000);

    // Prune records older than 7 days
    const pruned = pruneOldPositions(7 * 86400);
    expect(pruned).toBe(1);

    const history = getAircraftHistory('old01', { windowSeconds: 0 });
    expect(history).toHaveLength(1);
    expect(history[0]?.timestamp).toBe(2000);
  });

  it('retrieves aircraft history by callsign case-insensitively', () => {
    const record: AircraftState = {
      icao24: 'aa1007',
      callsign: 'QTR556',
      originCountry: 'Qatar',
      longitude: 72.32,
      latitude: 19.65,
      barometricAltitude: 9144,
      geometricAltitude: 9200,
      onGround: false,
      velocity: 218,
      heading: 135,
      verticalRate: 4.2,
      lastContact: 1700000000,
      isDemo: false,
    };

    insertAircraftPositions([record], Date.now());

    // Query by exact callsign
    const byCallsign = getAircraftHistory('QTR556');
    expect(byCallsign).toHaveLength(1);
    expect(byCallsign[0]?.callsign).toBe('QTR556');
    expect(byCallsign[0]?.latitude).toBe(19.65);

    // Query by lowercase callsign
    const byLowerCallsign = getAircraftHistory('qtr556');
    expect(byLowerCallsign).toHaveLength(1);
    expect(byLowerCallsign[0]?.callsign).toBe('QTR556');

    // Query by icao24 still works
    const byIcao = getAircraftHistory('aa1007');
    expect(byIcao).toHaveLength(1);
    expect(byIcao[0]?.callsign).toBe('QTR556');
  });

  it('accepts every canonical alert type on a fresh database', () => {
    const db = initDatabase(':memory:');
    const insert = db.prepare(
      `INSERT INTO alerts (aircraft_icao24, type, severity, message, latitude, longitude, occurred_at)
       VALUES ('abc123', ?, 'INFO', 'test', 19.0, 72.8, 1700000000000)`,
    );
    for (const type of ALL_ALERT_TYPES) {
      expect(() => insert.run(type)).not.toThrow();
    }
    const count = db.prepare('SELECT COUNT(*) AS c FROM alerts').get() as { c: number };
    expect(count.c).toBe(ALL_ALERT_TYPES.length);
  });

  it('migrates an old alerts table (7-type CHECK) preserving rows and incident links', () => {
    closeDatabase();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skygrid-db-test-'));
    const dbPath = path.join(dir, 'old.db');
    try {
      // Recreate the legacy schema: alerts CHECK without pattern/conflict
      // types, plus an incident linked to an existing alert.
      const legacy = new Database(dbPath);
      legacy.exec(`
        CREATE TABLE alerts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          aircraft_icao24 TEXT NOT NULL,
          callsign TEXT,
          zone_id TEXT,
          zone_name TEXT,
          rule_id TEXT,
          type TEXT NOT NULL CHECK(type IN (
            'ZONE_ENTRY', 'ZONE_EXIT',
            'HIGH_ALTITUDE', 'LOW_ALTITUDE', 'HIGH_GROUND_SPEED',
            'HIGH_CLIMB_RATE', 'HIGH_DESCENT_RATE'
          )),
          severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
          message TEXT NOT NULL,
          latitude REAL NOT NULL,
          longitude REAL NOT NULL,
          observed_value REAL,
          threshold_value REAL,
          unit TEXT,
          occurred_at INTEGER NOT NULL,
          acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged IN (0, 1)),
          acknowledged_at INTEGER
        );
        CREATE TABLE incidents (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          aircraft_icao24 TEXT NOT NULL,
          callsign TEXT,
          zone_id TEXT,
          zone_name TEXT,
          title TEXT NOT NULL,
          severity TEXT NOT NULL DEFAULT 'INFO',
          status TEXT NOT NULL DEFAULT 'OPEN',
          alert_count INTEGER NOT NULL DEFAULT 1,
          first_alert_at INTEGER NOT NULL,
          last_alert_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE incident_alerts (
          incident_id INTEGER NOT NULL,
          alert_id INTEGER NOT NULL UNIQUE,
          PRIMARY KEY (incident_id, alert_id),
          FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
          FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE CASCADE
        );
        INSERT INTO alerts (aircraft_icao24, type, severity, message, latitude, longitude, occurred_at)
          VALUES ('abc123', 'ZONE_ENTRY', 'INFO', 'legacy row', 19.0, 72.8, 1700000000000);
        INSERT INTO incidents (aircraft_icao24, title, first_alert_at, last_alert_at, created_at, updated_at)
          VALUES ('abc123', 'legacy incident', 1700000000000, 1700000000000, 1700000000000, 1700000000000);
        INSERT INTO incident_alerts (incident_id, alert_id) VALUES (1, 1);
      `);
      legacy.close();

      const db = initDatabase(dbPath);

      // Existing row and its incident link survived the table rebuild.
      const legacyRow = db
        .prepare('SELECT message FROM alerts WHERE id = 1')
        .get() as { message: string } | undefined;
      expect(legacyRow?.message).toBe('legacy row');
      const links = db.prepare('SELECT COUNT(*) AS c FROM incident_alerts').get() as { c: number };
      expect(links.c).toBe(1);
      expect(db.pragma('foreign_key_check')).toEqual([]);

      // Pattern/conflict types that used to fail the CHECK now insert.
      const insert = db.prepare(
        `INSERT INTO alerts (aircraft_icao24, type, severity, message, latitude, longitude, occurred_at)
         VALUES ('abc123', ?, 'WARNING', 'post-migration', 19.0, 72.8, 1700000001000)`,
      );
      for (const type of ALL_ALERT_TYPES) {
        expect(() => insert.run(type)).not.toThrow();
      }
    } finally {
      closeDatabase();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
