import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initDatabase, closeDatabase, queryAlerts } from '../db.js';
import {
  haversineDistanceNm,
  estimateProximityTrend,
  evaluateAirspaceProximity,
  persistConflictEvents,
  queryConflictEvents,
  acknowledgeConflictEvent,
} from '../conflictIntelligence.js';
import { buildServer } from '../index.js';
import type { AircraftState } from '../types.js';
import type { FastifyInstance } from 'fastify';

function makeAc(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    icao24: 'aa1001',
    callsign: 'AIC101',
    originCountry: 'India',
    longitude: 72.8,
    latitude: 19.0,
    barometricAltitude: 9144, // 30,000 ft
    geometricAltitude: 9200,
    onGround: false,
    velocity: 200, // ~389 kt
    heading: 90, // East
    verticalRate: 0,
    lastContact: 1700000000,
    isDemo: false,
    ...overrides,
  };
}

describe('Phase 8 Conflict Intelligence & Multi-Aircraft Correlation', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('computes accurate horizontal separation in nautical miles', () => {
    // 1 degree latitude ≈ 60 NM
    const d = haversineDistanceNm(19.0, 72.0, 20.0, 72.0);
    expect(d).toBeGreaterThan(59.5);
    expect(d).toBeLessThan(60.5);
    expect(haversineDistanceNm(19.0, 72.0, 19.0, 72.0)).toBe(0);
  });

  it('classifies converging, diverging, and insufficient-data trends accurately', () => {
    // Head-on converging: A heading East (90), B East of A heading West (270)
    const conv = estimateProximityTrend(
      makeAc({ icao24: 'a', latitude: 19.0, longitude: 72.0, heading: 90, velocity: 200 }),
      makeAc({ icao24: 'b', latitude: 19.0, longitude: 72.1, heading: 270, velocity: 200 }),
    );
    expect(conv.trend).toBe('CONVERGING');
    expect(conv.closingRateKt).toBeGreaterThan(700);

    // Diverging: A heading West (270), B East of A heading East (90)
    const div = estimateProximityTrend(
      makeAc({ icao24: 'a', latitude: 19.0, longitude: 72.0, heading: 270, velocity: 200 }),
      makeAc({ icao24: 'b', latitude: 19.0, longitude: 72.1, heading: 90, velocity: 200 }),
    );
    expect(div.trend).toBe('DIVERGING');
    expect(div.closingRateKt).toBeLessThan(-700);

    // Missing velocity/heading -> INSUFFICIENT_DATA
    const missing = estimateProximityTrend(
      makeAc({ velocity: null }),
      makeAc({ icao24: 'b', longitude: 72.05 }),
    );
    expect(missing.trend).toBe('INSUFFICIENT_DATA');
    expect(missing.closingRateKt).toBeNull();
  });

  it('excludes asynchronous, stale, cached, on-ground, invalid, and demo observations', () => {
    const nowSec = 1700000100;
    const base = [
      makeAc({ icao24: 'aa1001', latitude: 19.0, longitude: 72.8, lastContact: nowSec - 10 }),
      makeAc({ icao24: 'bb2002', latitude: 19.0, longitude: 72.85, lastContact: nowSec - 60 }), // 50s skew > 30s max
      makeAc({ icao24: 'demo01', isDemo: true, latitude: 19.0, longitude: 72.81, lastContact: nowSec - 10 }),
      makeAc({ icao24: 'gnd001', onGround: true, latitude: 19.0, longitude: 72.81, lastContact: nowSec - 10 }),
      makeAc({ icao24: 'stale1', latitude: 19.0, longitude: 72.81, lastContact: nowSec - 300 }),
      makeAc({ icao24: 'bad001', latitude: null, longitude: 72.81, lastContact: nowSec - 10 }),
    ];

    const res = evaluateAirspaceProximity(base, {
      source: 'live',
      upstreamStatus: 'ok',
      nowSec,
      config: { maxTimeSkewSec: 30, maxObservationAgeSec: 120 },
    });
    expect(res.experimental).toBe(true);
    expect(res.evaluatedAircraft).toBe(2);
    expect(res.skippedAsynchronousPairs).toBe(1);
    expect(res.pairs).toEqual([]);

    // Cached source must always return empty pairs
    const cached = evaluateAirspaceProximity(base, {
      source: 'cached',
      upstreamStatus: 'ok',
      nowSec,
    });
    expect(cached.pairs).toEqual([]);
  });

  it('persists qualifying pairs, deduplicates active events, resolves separated pairs, and supports ack', () => {
    const nowSec = 1700000100;
    const closePair = [
      makeAc({ icao24: 'aa1001', callsign: 'AIC101', latitude: 19.0, longitude: 72.8, heading: 90, velocity: 220, lastContact: nowSec - 5 }),
      makeAc({ icao24: 'bb2002', callsign: 'IGO202', latitude: 19.0, longitude: 72.84, heading: 270, velocity: 220, lastContact: nowSec - 5 }),
    ];

    const sum1 = evaluateAirspaceProximity(closePair, { source: 'live', upstreamStatus: 'ok', nowSec });
    expect(sum1.pairs).toHaveLength(1);
    expect(sum1.pairs[0]?.severity).toBe('CRITICAL');
    expect(sum1.pairs[0]?.dataQuality).toBe('HIGH');

    const p1 = persistConflictEvents(sum1, { nowMs: nowSec * 1000 });
    expect(p1.created).toBe(1);
    expect(p1.alertsCreated).toBe(1);

    // Repeating same active pair updates without creating duplicate events or duplicate alerts
    const p2 = persistConflictEvents(sum1, { nowMs: (nowSec + 10) * 1000 });
    expect(p2.created).toBe(0);
    expect(p2.updated).toBe(1);
    expect(p2.alertsCreated).toBe(0);
    expect(queryAlerts().total).toBe(1);

    // Acknowledge conflict event idempotently
    const evId = queryConflictEvents().data[0]!.id;
    const acked = acknowledgeConflictEvent(evId, (nowSec + 20) * 1000);
    expect(acked?.acknowledged).toBe(true);

    // Aircraft separate beyond threshold -> event transitions to RESOLVED
    const farPair = [
      makeAc({ icao24: 'aa1001', latitude: 19.0, longitude: 72.0, lastContact: nowSec + 30 }),
      makeAc({ icao24: 'bb2002', latitude: 19.0, longitude: 74.0, lastContact: nowSec + 30 }),
    ];
    const sumFar = evaluateAirspaceProximity(farPair, {
      source: 'live',
      upstreamStatus: 'ok',
      nowSec: nowSec + 30,
    });
    const p3 = persistConflictEvents(sumFar, { nowMs: (nowSec + 30) * 1000 });
    expect(p3.resolved).toBe(1);
    expect(queryConflictEvents({ status: 'RESOLVED' }).total).toBe(1);
  });

  it('does not resolve an active conflict when one aircraft is missing, stale, or asynchronous', () => {
    const nowSec = 1700000100;
    const closePair = [
      makeAc({ icao24: 'aa1001', latitude: 19.0, longitude: 72.8, lastContact: nowSec - 5 }),
      makeAc({ icao24: 'bb2002', latitude: 19.0, longitude: 72.84, lastContact: nowSec - 5 }),
    ];
    persistConflictEvents(
      evaluateAirspaceProximity(closePair, { source: 'live', upstreamStatus: 'ok', nowSec }),
      { nowMs: nowSec * 1000 },
    );
    expect(queryConflictEvents({ status: 'ACTIVE' }).total).toBe(1);

    // 1. One aircraft missing, unrelated aircraft present
    const missingRes = persistConflictEvents(
      evaluateAirspaceProximity(
        [
          makeAc({ icao24: 'aa1001', latitude: 19.0, longitude: 72.8, lastContact: nowSec + 10 }),
          makeAc({ icao24: 'cc3003', latitude: 19.5, longitude: 73.5, lastContact: nowSec + 10 }),
        ],
        { source: 'live', upstreamStatus: 'ok', nowSec: nowSec + 10 },
      ),
      { nowMs: (nowSec + 10) * 1000 },
    );
    expect(missingRes.resolved).toBe(0);
    expect(queryConflictEvents({ status: 'ACTIVE' }).total).toBe(1);

    // 2. One aircraft stale (>120s old)
    const staleRes = persistConflictEvents(
      evaluateAirspaceProximity(
        [
          makeAc({ icao24: 'aa1001', latitude: 19.0, longitude: 72.8, lastContact: nowSec + 15 }),
          makeAc({ icao24: 'bb2002', latitude: 19.0, longitude: 74.0, lastContact: nowSec - 200 }),
        ],
        { source: 'live', upstreamStatus: 'ok', nowSec: nowSec + 15 },
      ),
      { nowMs: (nowSec + 15) * 1000 },
    );
    expect(staleRes.resolved).toBe(0);
    expect(queryConflictEvents({ status: 'ACTIVE' }).total).toBe(1);

    // 3. Both fresh, but asynchronous (>30s skew)
    const asyncRes = persistConflictEvents(
      evaluateAirspaceProximity(
        [
          makeAc({ icao24: 'aa1001', latitude: 19.0, longitude: 72.8, lastContact: nowSec + 20 }),
          makeAc({ icao24: 'bb2002', latitude: 19.0, longitude: 74.0, lastContact: nowSec - 40 }),
        ],
        { source: 'live', upstreamStatus: 'ok', nowSec: nowSec + 20 },
      ),
      { nowMs: (nowSec + 20) * 1000 },
    );
    expect(asyncRes.resolved).toBe(0);
    expect(queryConflictEvents({ status: 'ACTIVE' }).total).toBe(1);
  });

  it('serves GET /api/conflicts and PATCH /api/conflicts/:id/acknowledge with validation', async () => {
    const app: FastifyInstance = buildServer();
    await app.ready();
    try {
      const nowSec = 1700000100;
      const sum = evaluateAirspaceProximity(
        [
          makeAc({ icao24: 'aa1001', latitude: 19.0, longitude: 72.8, lastContact: nowSec - 5 }),
          makeAc({ icao24: 'bb2002', latitude: 19.0, longitude: 72.85, lastContact: nowSec - 5 }),
        ],
        { source: 'live', upstreamStatus: 'ok', nowSec },
      );
      persistConflictEvents(sum, { nowMs: nowSec * 1000 });

      const listRes = await app.inject({ method: 'GET', url: '/api/conflicts?status=ACTIVE' });
      expect(listRes.statusCode).toBe(200);
      const body = JSON.parse(listRes.body);
      expect(body.experimental).toBe(true);
      expect(body.disclaimer).toContain('non-operational');
      expect(body.pagination.total).toBe(1);

      const id = body.data[0].id;
      const ackRes = await app.inject({ method: 'PATCH', url: `/api/conflicts/${id}/acknowledge` });
      expect(ackRes.statusCode).toBe(200);
      expect(JSON.parse(ackRes.body).data.acknowledged).toBe(true);

      expect((await app.inject({ method: 'GET', url: '/api/conflicts?status=INVALID' })).statusCode).toBe(400);
      expect((await app.inject({ method: 'PATCH', url: '/api/conflicts/abc/acknowledge' })).statusCode).toBe(400);
      expect((await app.inject({ method: 'PATCH', url: '/api/conflicts/99999/acknowledge' })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
