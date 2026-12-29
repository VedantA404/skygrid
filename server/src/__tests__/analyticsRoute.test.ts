import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildServer } from '../index.js';
import { initDatabase, closeDatabase, insertAircraftPositions } from '../db.js';
import type { AircraftState } from '../types.js';
import type { FastifyInstance } from 'fastify';

function makeRecord(overrides: Partial<AircraftState> = {}, idx = 0): AircraftState {
  return {
    icao24: `aa${String(idx).padStart(4, '0')}`,
    callsign: `TEST${idx}`,
    originCountry: 'India',
    longitude: 72.8 + idx * 0.01,
    latitude: 19.0 + idx * 0.01,
    barometricAltitude: 10000,
    geometricAltitude: 10100,
    onGround: false,
    velocity: 200,
    heading: 90,
    verticalRate: 0,
    lastContact: 1700000000 + idx,
    isDemo: false,
    ...overrides,
  };
}

describe('GET /api/analytics', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    closeDatabase();
    initDatabase(':memory:');
    app = buildServer();
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  it('returns status=success with empty data when database is empty', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/analytics?window=3600' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('success');
    expect(body.distinctAircraft).toBe(0);
    expect(body.totalObservations).toBe(0);
    expect(body.heatmapPoints).toEqual([]);
    expect(body.altitudeBands).toHaveLength(6);
    expect(body.speedBands).toHaveLength(5);
    expect(body.timeBuckets).toEqual([]);
  });

  it('returns aggregated data for records within the window', async () => {
    const now = Date.now();
    insertAircraftPositions([makeRecord({}, 0), makeRecord({}, 1)], now - 5000);

    const res = await app.inject({ method: 'GET', url: '/api/analytics?window=3600' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.distinctAircraft).toBe(2);
    expect(body.totalObservations).toBe(2);
    expect(body.heatmapPoints.length).toBe(2);
  });

  it('returns 400 for invalid window parameter (non-numeric)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/analytics?window=abc' });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('error');
    expect(body.code).toBe('INVALID_WINDOW');
  });

  it('returns 400 for zero window', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/analytics?window=0' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for negative window', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/analytics?window=-1' });
    expect(res.statusCode).toBe(400);
  });

  it('uses default 3600s window when window param is omitted', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/analytics' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.windowSeconds).toBe(3600);
  });

  it('caps window at 7 days (604800 seconds)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/analytics?window=9999999' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.windowSeconds).toBe(7 * 86400);
  });

  it('excludes records outside the window', async () => {
    const now = Date.now();
    // Old record: 2 hours ago
    insertAircraftPositions([makeRecord({}, 0)], now - 7200 * 1000);
    // Recent record: 10 seconds ago
    insertAircraftPositions([makeRecord({ icao24: 'recent01', lastContact: 9999991 }, 1)], now - 10_000);

    const res = await app.inject({ method: 'GET', url: '/api/analytics?window=3600' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.totalObservations).toBe(1);
    expect(body.distinctAircraft).toBe(1);
  });

  it('includes timestamp field in response', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/analytics' });
    const body = JSON.parse(res.body);
    expect(body.timestamp).toBeTypeOf('number');
    expect(body.timestamp).toBeGreaterThan(0);
  });
});
