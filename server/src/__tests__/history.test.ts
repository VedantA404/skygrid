import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildServer } from '../index.js';
import { initDatabase, closeDatabase, insertAircraftPositions } from '../db.js';
import type { AircraftState } from '../types.js';

describe('GET /api/aircraft/:icao24/history endpoint', () => {
  let app: ReturnType<typeof buildServer>;

  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
    app = buildServer();
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  it('returns empty history array when no points recorded for icao24', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/aircraft/unknown1/history',
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.status).toBe('success');
    expect(body.icao24).toBe('unknown1');
    expect(body.count).toBe(0);
    expect(body.data).toEqual([]);
    expect(typeof body.timestamp).toBe('number');
  });

  it('returns chronological points for tracked aircraft', async () => {
    const now = Date.now();
    const records: AircraftState[] = [
      {
        icao24: 'aa1001',
        callsign: 'AIC101',
        originCountry: 'India',
        longitude: 72.87,
        latitude: 19.07,
        barometricAltitude: 10000,
        geometricAltitude: 10100,
        onGround: false,
        velocity: 220,
        heading: 45,
        verticalRate: 0,
        lastContact: 1700000000,
        isDemo: false,
      },
    ];

    insertAircraftPositions(records, now - 60000);

    const record2: AircraftState = {
      ...records[0]!,
      longitude: 72.90,
      latitude: 19.10,
      lastContact: 1700000060,
    };
    insertAircraftPositions([record2], now - 10000);

    const response = await app.inject({
      method: 'GET',
      url: '/api/aircraft/AA1001/history', // testing case-insensitivity
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.status).toBe('success');
    expect(body.icao24).toBe('aa1001');
    expect(body.count).toBe(2);
    expect(body.data).toHaveLength(2);
    expect(body.data[0].longitude).toBe(72.87);
    expect(body.data[1].longitude).toBe(72.90);
    expect(body.data[0].altitude).toBe(10000);
    expect(body.data[0].altitudeType).toBe('BARO');
  });

  it('honors window parameter to constrain historical interval', async () => {
    const now = Date.now();
    const records: AircraftState[] = [
      {
        icao24: 'test01',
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

    // Older than 2 hours (7200s)
    insertAircraftPositions(records, now - 7200 * 1000);

    // Recent: 10 minutes ago (600s)
    insertAircraftPositions([{ ...records[0]!, lastContact: 2000, longitude: 72.2 }], now - 600 * 1000);

    // Query 1800s window (30 mins)
    const response = await app.inject({
      method: 'GET',
      url: '/api/aircraft/test01/history?window=1800',
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.count).toBe(1);
    expect(body.data[0].longitude).toBe(72.2);
    expect(body.windowSeconds).toBe(1800);
  });

  it('allows querying aircraft history by callsign via GET /api/aircraft/:icao24/history', async () => {
    const records: AircraftState[] = [
      {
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
      },
    ];

    insertAircraftPositions(records, Date.now());

    // Query using callsign in route parameter
    const response = await app.inject({
      method: 'GET',
      url: '/api/aircraft/qtr556/history?window=3600',
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.status).toBe('success');
    expect(body.count).toBe(1);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].callsign).toBe('QTR556');
    expect(body.data[0].latitude).toBe(19.65);
    expect(body.data[0].longitude).toBe(72.32);
  });
});
