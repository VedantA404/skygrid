import { describe, it, expect } from 'vitest';
import { computeMetrics, DashboardMetrics } from '@/lib/metrics';
import { AircraftDisplay } from '@/types/aircraft';

function makeAircraft(overrides: Partial<AircraftDisplay> = {}): AircraftDisplay {
  return {
    icao24: 'TEST01',
    callsign: 'TEST01',
    originCountry: 'Test',
    altitudeFt: 35000,
    altitudeType: 'BARO',
    speedKnots: 450,
    headingDeg: 90,
    verticalRateFpm: 0,
    onGround: false,
    latitude: 19.076,
    longitude: 72.877,
    lastContact: Math.floor(Date.now() / 1000),
    isDemo: false,
    ...overrides,
  };
}

describe('computeMetrics', () => {
  it('returns all zeros for an empty array', () => {
    const metrics = computeMetrics([]);
    expect(metrics.totalTracked).toBe(0);
    expect(metrics.airborne).toBe(0);
    expect(metrics.onGround).toBe(0);
    expect(metrics.highAltitude).toBe(0);
    expect(metrics.averageAltitudeFt).toBeNull();
    expect(metrics.averageSpeedKnots).toBeNull();
  });

  it('counts all aircraft on ground correctly', () => {
    const fleet = [
      makeAircraft({ onGround: true, altitudeFt: null, speedKnots: 0 }),
      makeAircraft({ onGround: true, altitudeFt: null, speedKnots: 0 }),
    ];
    const metrics = computeMetrics(fleet);
    expect(metrics.totalTracked).toBe(2);
    expect(metrics.airborne).toBe(0);
    expect(metrics.onGround).toBe(2);
    expect(metrics.highAltitude).toBe(0);
    expect(metrics.averageAltitudeFt).toBeNull();
    expect(metrics.averageSpeedKnots).toBeNull();
  });

  it('counts highAltitude only for airborne aircraft above 30,000 ft', () => {
    const fleet = [
      makeAircraft({ altitudeFt: 32000, onGround: false }), // high
      makeAircraft({ altitudeFt: 25000, onGround: false }), // not high
      makeAircraft({ altitudeFt: null, onGround: false }),  // no alt
      makeAircraft({ altitudeFt: 35000, onGround: true }),  // on ground — excluded
    ];
    const metrics = computeMetrics(fleet);
    expect(metrics.highAltitude).toBe(1);
  });

  it('calculates average altitude only from airborne aircraft with known altitude', () => {
    const fleet = [
      makeAircraft({ altitudeFt: 30000, onGround: false }),
      makeAircraft({ altitudeFt: 40000, onGround: false }),
      makeAircraft({ altitudeFt: null, onGround: false }), // excluded from average
      makeAircraft({ altitudeFt: 20000, onGround: true }), // on ground — excluded
    ];
    const metrics = computeMetrics(fleet);
    // average of 30000 and 40000
    expect(metrics.averageAltitudeFt).toBe(35000);
  });

  it('calculates average speed only from airborne aircraft with known speed', () => {
    const fleet = [
      makeAircraft({ speedKnots: 400, onGround: false }),
      makeAircraft({ speedKnots: 500, onGround: false }),
      makeAircraft({ speedKnots: null, onGround: false }), // excluded
      makeAircraft({ speedKnots: 200, onGround: true }),   // on ground — excluded
    ];
    const metrics = computeMetrics(fleet);
    expect(metrics.averageSpeedKnots).toBe(450);
  });

  it('returns null averages when all airborne aircraft have null values', () => {
    const fleet = [
      makeAircraft({ altitudeFt: null, speedKnots: null, onGround: false }),
    ];
    const metrics = computeMetrics(fleet);
    expect(metrics.averageAltitudeFt).toBeNull();
    expect(metrics.averageSpeedKnots).toBeNull();
  });

  it('mixes demo and live aircraft without affecting calculations', () => {
    const fleet = [
      makeAircraft({ isDemo: true, altitudeFt: 30000 }),
      makeAircraft({ isDemo: false, altitudeFt: 30000 }),
    ];
    const metrics = computeMetrics(fleet);
    expect(metrics.totalTracked).toBe(2);
    expect(metrics.averageAltitudeFt).toBe(30000);
  });
});
