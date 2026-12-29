import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  initDatabase,
  closeDatabase,
  getDatabase,
  insertAircraftPositions,
} from '../db.js';
import { listReplayAircraft, getReplayData } from '../replay.js';
import { buildServer } from '../index.js';
import type { AircraftState } from '../types.js';
import type { FastifyInstance } from 'fastify';

function makeAc(overrides: Partial<AircraftState> = {}, lastContact = 1700000000): AircraftState {
  return {
    icao24: 'aa1001',
    callsign: 'AIC101',
    originCountry: 'India',
    longitude: 72.8,
    latitude: 19.0,
    barometricAltitude: 10000,
    geometricAltitude: 10050,
    onGround: false,
    velocity: 220,
    heading: 90,
    verticalRate: 0,
    lastContact,
    isDemo: false,
    ...overrides,
  };
}

describe('Phase 7 Flight Replay API', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('lists recorded aircraft sorted by most recent contact', () => {
    const now = Date.now();
    insertAircraftPositions([makeAc({ icao24: 'old001', callsign: 'OLD1' }, 1000)], now);
    insertAircraftPositions([makeAc({ icao24: 'new002', callsign: 'NEW2' }, 2000)], now);

    const list = listReplayAircraft();
    expect(list).toHaveLength(2);
    expect(list[0]?.icao24).toBe('new002');
    expect(list[1]?.icao24).toBe('old001');
  });

  it('returns empty positions for unknown aircraft without inventing data', () => {
    const res = getReplayData('missing', { windowSeconds: 0 });
    expect(res.positions).toEqual([]);
    expect(res.gaps).toEqual([]);
    expect(res.events).toEqual([]);
    expect(res.patternAnalysis.dataQuality).toBe('INSUFFICIENT');
  });

  it('returns chronological positions, detects gaps, and correlates alerts/incidents', () => {
    const now = Date.now();
    const baseSec = Math.floor(now / 1000) - 1800;

    // Insert out of order intentionally to verify chronological ordering
    insertAircraftPositions(
      [
        makeAc({ latitude: 19.1, longitude: 72.9, velocity: null, verticalRate: null }, baseSec + 900), // 10 min gap after previous
        makeAc({ latitude: 19.0, longitude: 72.8 }, baseSec),
        makeAc({ latitude: 19.02, longitude: 72.82 }, baseSec + 60),
      ],
      now,
    );

    getDatabase()
      .prepare(
        `INSERT INTO alerts (
           aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
           message, latitude, longitude, observed_value, threshold_value, unit,
           occurred_at, acknowledged, acknowledged_at
         ) VALUES ('aa1001', 'AIC101', 'z1', 'Mumbai TMA', NULL, 'ZONE_ENTRY', 'WARNING',
           'AIC101 entered Mumbai TMA', 19.02, 72.82, NULL, NULL, NULL, ?, 0, NULL)`,
      )
      .run((baseSec + 60) * 1000);

    const res = getReplayData('aa1001', { windowSeconds: 3600, gapThresholdSec: 300 });
    expect(res.positions).toHaveLength(3);
    expect(res.positions[0]!.timestamp).toBe(baseSec);
    expect(res.positions[1]!.timestamp).toBe(baseSec + 60);
    expect(res.positions[2]!.timestamp).toBe(baseSec + 900);
    // Missing telemetry preserved as null (never fabricated)
    expect(res.positions[2]!.velocity).toBeNull();
    expect(res.positions[2]!.verticalRate).toBeNull();
    // Explicit gap detected (840s > 300s)
    expect(res.gaps).toHaveLength(1);
    expect(res.gaps[0]?.afterIndex).toBe(1);
    expect(res.gaps[0]?.durationSec).toBe(840);
    // Correlated alert event present
    expect(res.events.some((e) => e.kind === 'ALERT' && e.type === 'ZONE_ENTRY')).toBe(true);
  });

  it('serves replay HTTP endpoints with validation and pagination', async () => {
    const app: FastifyInstance = buildServer();
    await app.ready();
    try {
      const now = Date.now();
      const base = Math.floor(now / 1000) - 300;
      insertAircraftPositions(
        [0, 1, 2, 3].map((i) => makeAc({ latitude: 19.0 + i * 0.01 }, base + i * 60)),
        now,
      );

      const listRes = await app.inject({ method: 'GET', url: '/api/replay/aircraft' });
      expect(listRes.statusCode).toBe(200);
      expect(JSON.parse(listRes.body).count).toBe(1);

      const pageRes = await app.inject({ method: 'GET', url: '/api/replay/aa1001?window=3600&limit=2&offset=0' });
      expect(pageRes.statusCode).toBe(200);
      const body = JSON.parse(pageRes.body);
      expect(body.positions).toHaveLength(2);
      expect(body.pagination).toEqual({ limit: 2, offset: 0, total: 4, hasMore: true });

      expect((await app.inject({ method: 'GET', url: '/api/replay/aa1001?window=-1' })).statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: '/api/replay/aa1001?limit=0' })).statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: '/api/replay/aa1001?offset=abc' })).statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: '/api/replay/bad!id' })).statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });
});
