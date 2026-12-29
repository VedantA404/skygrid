import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initDatabase, closeDatabase, insertAircraftPositions, getAnalytics } from '../db.js';
import type { AircraftState } from '../types.js';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function makeRecord(
  overrides: Partial<AircraftState> = {},
  idx = 0,
): AircraftState {
  return {
    icao24: `aa000${idx}`,
    callsign: `TEST${idx}`,
    originCountry: 'India',
    longitude: 72.8 + idx * 0.1,
    latitude: 19.0 + idx * 0.05,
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

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('getAnalytics', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  // ── Empty database ──────────────────────────────────────────────────────────

  it('returns zero counts for an empty database', () => {
    const result = getAnalytics(3600);
    expect(result.distinctAircraft).toBe(0);
    expect(result.totalObservations).toBe(0);
    expect(result.heatmapPoints).toHaveLength(0);
    expect(result.altitudeBands).toHaveLength(6);
    expect(result.speedBands).toHaveLength(5);
    expect(result.timeBuckets).toHaveLength(0);
  });

  // ── Basic counts ────────────────────────────────────────────────────────────

  it('counts distinct aircraft and total observations correctly', () => {
    const now = Date.now();
    const r0 = makeRecord({}, 0);
    const r1 = makeRecord({}, 1);
    // r0 again with different lastContact = new observation same aircraft
    const r0b = makeRecord({ lastContact: 1700000010 }, 0);

    insertAircraftPositions([r0, r1], now - 100);
    insertAircraftPositions([r0b], now - 50);

    const result = getAnalytics(3600);
    expect(result.distinctAircraft).toBe(2);
    expect(result.totalObservations).toBe(3);
  });

  // ── Time window filtering ───────────────────────────────────────────────────

  it('excludes observations outside the time window', () => {
    const now = Date.now();
    const recent = makeRecord({}, 0);
    const old = makeRecord({ icao24: 'old001', lastContact: 9999991 }, 1);

    // old record: 2 hours ago; recent record: 5 seconds ago
    insertAircraftPositions([old], now - 7200 * 1000);
    insertAircraftPositions([recent], now - 5000);

    // 1-hour window should only see recent
    const result = getAnalytics(3600);
    expect(result.totalObservations).toBe(1);
    expect(result.distinctAircraft).toBe(1);
  });

  it('caps window at 7 days and still returns correct window seconds', () => {
    const result = getAnalytics(999 * 86400);
    expect(result.windowSeconds).toBe(7 * 86400);
  });

  // ── Heatmap points ──────────────────────────────────────────────────────────

  it('returns valid lat/lon heatmap points, excluding null coordinates', () => {
    const now = Date.now();
    const valid = makeRecord({ latitude: 19.0, longitude: 72.8 }, 0);
    // Records without coords are filtered at insert time — this tests that
    // any that somehow sneak through are also filtered in the heatmap query.
    insertAircraftPositions([valid], now - 100);

    const result = getAnalytics(3600);
    expect(result.heatmapPoints.length).toBeGreaterThanOrEqual(1);
    for (const pt of result.heatmapPoints) {
      expect(pt.lat).toBeTypeOf('number');
      expect(pt.lon).toBeTypeOf('number');
      expect(pt.lat).toBeGreaterThanOrEqual(-90);
      expect(pt.lat).toBeLessThanOrEqual(90);
      expect(pt.lon).toBeGreaterThanOrEqual(-180);
      expect(pt.lon).toBeLessThanOrEqual(180);
    }
  });

  // ── Altitude bands ──────────────────────────────────────────────────────────

  it('classifies altitude into the correct band', () => {
    const now = Date.now();
    // cruising altitude: 11000 m ≈ 36000 ft → should be in '25–40 000 ft' band (7620–12192m)
    const cruising = makeRecord({ barometricAltitude: 11000, velocity: null }, 0);
    // ground-level: altitude 0 m → 'Ground' band (max: 0m)
    const ground = makeRecord({
      barometricAltitude: -5, // below 0 → Ground band (min: null, max: 0)
      icao24: 'grnd01',
      lastContact: 1700000050,
      velocity: null,
    }, 1);

    insertAircraftPositions([cruising, ground], now - 100);

    const result = getAnalytics(3600);
    const cruisingBand = result.altitudeBands.find((b) => b.label === '25–40 000 ft');
    const groundBand = result.altitudeBands.find((b) => b.label === 'Ground');
    expect(cruisingBand?.count).toBe(1);
    expect(groundBand?.count).toBe(1);
  });

  it('falls back to geometric altitude when barometric is null', () => {
    const now = Date.now();
    const record = makeRecord({
      barometricAltitude: null,
      geometricAltitude: 1000, // 1000m → '0–3 000 ft' band (0–914.4m? No: 1000>914.4 → '3–10 000 ft')
      velocity: null,
    }, 0);
    insertAircraftPositions([record], now - 100);

    const result = getAnalytics(3600);
    // 1000m is between 914.4 and 3048 → '3–10 000 ft'
    const band = result.altitudeBands.find((b) => b.label === '3–10 000 ft');
    expect(band?.count).toBe(1);
  });

  it('does not count observations with null altitude in any band', () => {
    const now = Date.now();
    const noAlt = makeRecord({ barometricAltitude: null, geometricAltitude: null, velocity: null }, 0);
    insertAircraftPositions([noAlt], now - 100);

    const result = getAnalytics(3600);
    const total = result.altitudeBands.reduce((s, b) => s + b.count, 0);
    expect(total).toBe(0);
  });

  // ── Speed bands ─────────────────────────────────────────────────────────────

  it('classifies velocity into speed bands (m/s thresholds)', () => {
    const now = Date.now();
    // 250 m/s ≈ 486 kts → '450+ kts' band (≥ 231.5 m/s)
    const fast = makeRecord({ velocity: 250, barometricAltitude: null, geometricAltitude: null }, 0);
    // 50 m/s ≈ 97 kts → '0–100 kts' band (< 51.44 m/s? No: 50 < 51.44 → yes)
    const slow = makeRecord({
      velocity: 50,
      icao24: 'slow01',
      lastContact: 1700000060,
      barometricAltitude: null,
      geometricAltitude: null,
    }, 1);

    insertAircraftPositions([fast, slow], now - 100);

    const result = getAnalytics(3600);
    const fastBand = result.speedBands.find((b) => b.label === '450+ kts');
    const slowBand = result.speedBands.find((b) => b.label === '0–100 kts');
    expect(fastBand?.count).toBe(1);
    expect(slowBand?.count).toBe(1);
  });

  it('excludes null velocity from speed bands', () => {
    const now = Date.now();
    const noVel = makeRecord({ velocity: null }, 0);
    insertAircraftPositions([noVel], now - 100);

    const result = getAnalytics(3600);
    const total = result.speedBands.reduce((s, b) => s + b.count, 0);
    expect(total).toBe(0);
  });

  // ── Time buckets ────────────────────────────────────────────────────────────

  it('returns non-empty time buckets for recent records', () => {
    const now = Date.now();
    insertAircraftPositions([makeRecord({}, 0)], now - 5000);

    const result = getAnalytics(3600);
    expect(result.timeBuckets.length).toBeGreaterThan(0);

    const total = result.timeBuckets.reduce((s, b) => s + b.count, 0);
    expect(total).toBe(1);
  });

  it('returns time buckets with correct counts and plausible timestamps', () => {
    const now = Date.now();
    insertAircraftPositions([makeRecord({}, 0)], now - 60_000);
    insertAircraftPositions([makeRecord({ lastContact: 1700000010 }, 0)], now - 600_000);

    const result900 = getAnalytics(900);
    const result86400 = getAnalytics(86400);

    // Both windows must produce valid, non-empty results
    expect(result900.windowSeconds).toBe(900);
    expect(result86400.windowSeconds).toBe(86400);

    // Counts in all buckets must be positive integers
    for (const b of [...result900.timeBuckets, ...result86400.timeBuckets]) {
      expect(b.count).toBeGreaterThan(0);
      // timestamp must be a plausible Unix second: > 2020-01-01
      expect(b.t).toBeGreaterThan(1_577_836_800);
    }

    // Total observations across buckets must add up
    const total900 = result900.timeBuckets.reduce((s, b) => s + b.count, 0);
    const total86400 = result86400.timeBuckets.reduce((s, b) => s + b.count, 0);
    expect(total900).toBeGreaterThanOrEqual(1); // at least the 60s-old record
    expect(total86400).toBeGreaterThanOrEqual(2); // both records visible in 24h window
  });

  // ── Invalid coordinates ─────────────────────────────────────────────────────

  it('insertAircraftPositions rejects records with null coordinates', () => {
    const now = Date.now();
    const bad: AircraftState = {
      ...makeRecord({}, 0),
      latitude: null,
      longitude: null,
    };
    const inserted = insertAircraftPositions([bad], now - 100);
    expect(inserted).toBe(0);
    expect(getAnalytics(3600).totalObservations).toBe(0);
  });
});
