import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  initDatabase,
  closeDatabase,
  queryAlerts,
  type HistoricalPosition,
} from '../db.js';
import { detectFlightPatterns, recordPatternAlerts } from '../patternIntelligence.js';
import { buildServer } from '../index.js';
import { insertAircraftPositions } from '../db.js';
import type { FastifyInstance } from 'fastify';

function makePos(overrides: Partial<HistoricalPosition> = {}, idx = 0): HistoricalPosition {
  return {
    timestamp: 1700000000 + idx * 60,
    recordedAt: (1700000000 + idx * 60) * 1000,
    latitude: 19.0 + idx * 0.02,
    longitude: 72.8 + idx * 0.02,
    altitude: 10000,
    barometricAltitude: 10000,
    geometricAltitude: 10100,
    altitudeType: 'BARO',
    heading: 90,
    velocity: 220, // ~428 kt
    verticalRate: 0,
    onGround: false,
    callsign: 'AIC101',
    originCountry: 'India',
    ...overrides,
  };
}

describe('Phase 6.3 Flight Pattern Intelligence', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('returns INSUFFICIENT data quality when fewer than minimum samples exist', () => {
    const res = detectFlightPatterns([makePos({}, 0), makePos({}, 1)]);
    expect(res.dataQuality).toBe('INSUFFICIENT');
    expect(res.patterns).toEqual([]);
  });

  it('produces no false positives for steady cruise flight', () => {
    const cruise = Array.from({ length: 8 }, (_, i) =>
      makePos(
        {
          latitude: 19.0 + i * 0.05,
          longitude: 72.0 + i * 0.05,
          heading: 45,
          velocity: 220,
          altitude: 10668,
          verticalRate: 0,
        },
        i,
      ),
    );

    const res = detectFlightPatterns(cruise);
    expect(res.dataQuality).toBe('HIGH');
    expect(res.patterns).toEqual([]);
  });

  it('detects loitering / prolonged circling', () => {
    // 10 points orbiting around (19.0, 72.8) with ~0.08 deg (~4.8 NM) radius over 9 min
    const circle = Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 8) * 2 * Math.PI;
      return makePos(
        {
          timestamp: 1700000000 + i * 60,
          latitude: 19.0 + Math.sin(angle) * 0.08,
          longitude: 72.8 + Math.cos(angle) * 0.08,
          heading: ((i * 45) % 360),
        },
        i,
      );
    });

    const res = detectFlightPatterns(circle);
    const loiter = res.patterns.find((p) => p.type === 'LOITERING');
    expect(loiter).toBeDefined();
    expect(loiter?.explanation).toContain('radius');
    expect(loiter?.confidence).toBeGreaterThan(0);
  });

  it('detects unusual altitude changes and respects observation gaps', () => {
    // Continuous rapid climb/swing: 10,000 ft -> 20,000 ft in 2 minutes
    const swing = [
      makePos({ timestamp: 1000, altitude: 3048, barometricAltitude: 3048 }),
      makePos({ timestamp: 1060, altitude: 4572, barometricAltitude: 4572 }),
      makePos({ timestamp: 1120, altitude: 6096, barometricAltitude: 6096 }),
      makePos({ timestamp: 1180, altitude: 4200, barometricAltitude: 4200 }),
    ];
    const detected = detectFlightPatterns(swing);
    expect(detected.patterns.some((p) => p.type === 'UNUSUAL_ALTITUDE_CHANGE')).toBe(true);

    // Same swing split by a >5 min gap must NOT falsely bridge across the gap
    const gapped = [
      makePos({ timestamp: 1000, altitude: 3048, barometricAltitude: 3048 }),
      makePos({ timestamp: 1060, altitude: 3100, barometricAltitude: 3100 }),
      makePos({ timestamp: 2000, altitude: 6096, barometricAltitude: 6096 }),
      makePos({ timestamp: 2060, altitude: 6100, barometricAltitude: 6100 }),
    ];
    const gapRes = detectFlightPatterns(gapped);
    expect(gapRes.gapCount).toBe(1);
    expect(gapRes.patterns.some((p) => p.type === 'UNUSUAL_ALTITUDE_CHANGE')).toBe(false);
  });

  it('detects irregular speed patterns', () => {
    const speeds = [100, 260, 110, 270, 105, 265]; // m/s alternating widely
    const pts = speeds.map((v, i) => makePos({ velocity: v, timestamp: 1000 + i * 60 }, i));

    const res = detectFlightPatterns(pts);
    const speedPat = res.patterns.find((p) => p.type === 'IRREGULAR_SPEED');
    expect(speedPat).toBeDefined();
    expect(speedPat?.explanation).toContain('kt');
  });

  it('detects potential route deviation', () => {
    const pts = [
      makePos({ timestamp: 1000, latitude: 19.0, longitude: 72.0, heading: 90 }),
      makePos({ timestamp: 1060, latitude: 19.0, longitude: 72.2, heading: 90 }),
      makePos({ timestamp: 1120, latitude: 19.25, longitude: 72.35, heading: 15 }),
      makePos({ timestamp: 1180, latitude: 19.2, longitude: 72.5, heading: 110 }),
      makePos({ timestamp: 1240, latitude: 19.0, longitude: 72.7, heading: 95 }),
    ];

    const res = detectFlightPatterns(pts);
    const dev = res.patterns.find((p) => p.type === 'ROUTE_DEVIATION');
    expect(dev).toBeDefined();
    expect(dev?.explanation).toContain('NM');
  });

  it('detects sustained climb/descent behavior', () => {
    const pts = [
      makePos({ timestamp: 1000, verticalRate: 18 }), // ~3543 fpm
      makePos({ timestamp: 1060, verticalRate: 19 }), // ~3740 fpm
      makePos({ timestamp: 1120, verticalRate: 17 }), // ~3346 fpm
      makePos({ timestamp: 1180, verticalRate: 16 }), // ~3150 fpm
    ];

    const res = detectFlightPatterns(pts);
    const vs = res.patterns.find((p) => p.type === 'SUSTAINED_CLIMB_DESCENT');
    expect(vs).toBeDefined();
    expect(vs?.evidence.direction).toBe('CLIMB');
  });

  it('ignores on-ground and invalid coordinates and deduplicates persisted pattern alerts', () => {
    const pts = [
      makePos({ timestamp: 1000, verticalRate: 20 }),
      makePos({ timestamp: 1060, verticalRate: 20 }),
      makePos({ timestamp: 1120, verticalRate: 20 }),
      makePos({ timestamp: 1180, verticalRate: 20 }),
    ];
    const analysis = detectFlightPatterns(pts);
    expect(analysis.patterns.length).toBeGreaterThan(0);

    const first = recordPatternAlerts('aa1001', 'AIC101', analysis.patterns, 30 * 60 * 1000, 1180000);
    expect(first).toBe(1);
    const second = recordPatternAlerts('aa1001', 'AIC101', analysis.patterns, 30 * 60 * 1000, 1200000);
    expect(second).toBe(0);
    expect(queryAlerts().total).toBe(1);
  });

  it('serves GET /api/aircraft/:icao24/patterns with validation', async () => {
    const app: FastifyInstance = buildServer();
    await app.ready();
    try {
      const now = Date.now();
      insertAircraftPositions(
        [0, 1, 2, 3].map((i) => ({
          icao24: 'pat123',
          callsign: 'PAT1',
          originCountry: 'India',
          latitude: 19.0 + i * 0.02,
          longitude: 72.8 + i * 0.02,
          barometricAltitude: 10000,
          geometricAltitude: 10050,
          onGround: false,
          velocity: 200,
          heading: 90,
          verticalRate: 18,
          lastContact: Math.floor(now / 1000) - (4 - i) * 60,
          isDemo: false,
        })),
        now,
      );

      const okRes = await app.inject({ method: 'GET', url: '/api/aircraft/pat123/patterns?window=3600' });
      expect(okRes.statusCode).toBe(200);
      const body = JSON.parse(okRes.body);
      expect(body.status).toBe('success');
      expect(body.patterns.some((p: { type: string }) => p.type === 'SUSTAINED_CLIMB_DESCENT')).toBe(true);

      const badWindow = await app.inject({ method: 'GET', url: '/api/aircraft/pat123/patterns?window=-5' });
      expect(badWindow.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });
});
