import { describe, it, expect } from 'vitest';
import { normalizeAircraft } from '@/lib/normalize';
import { AircraftState } from '@/types/aircraft';

function makeState(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    icao24: 'aa1001',
    callsign: 'AIC101',
    originCountry: 'India',
    longitude: 72.8777,
    latitude: 19.076,
    barometricAltitude: 10000, // m
    geometricAltitude: 10100,  // m
    onGround: false,
    velocity: 200.5,    // m/s
    heading: 45.7,      // degrees
    verticalRate: 2.5,  // m/s
    lastContact: 1700000000,
    isDemo: false,
    ...overrides,
  };
}

describe('normalizeAircraft', () => {
  it('converts ICAO24 to uppercase', () => {
    const result = normalizeAircraft(makeState({ icao24: 'aa1001' }));
    expect(result.icao24).toBe('AA1001');
  });

  it('converts barometric altitude from metres to feet and sets altitudeType to BARO', () => {
    const result = normalizeAircraft(makeState({ barometricAltitude: 10000 }));
    // 10000 m × 3.28084 = 32808 ft (rounded)
    expect(result.altitudeFt).toBe(32808);
    expect(result.altitudeType).toBe('BARO');
  });

  it('falls back to geometric altitude when barometricAltitude is null and sets altitudeType to GEO', () => {
    const result = normalizeAircraft(makeState({ barometricAltitude: null, geometricAltitude: 10100 }));
    // 10100 m × 3.28084 = 33136 ft (rounded)
    expect(result.altitudeFt).toBe(33136);
    expect(result.altitudeType).toBe('GEO');
  });

  it('returns null altitudeFt and null altitudeType when both barometric and geometric altitudes are null', () => {
    const result = normalizeAircraft(makeState({ barometricAltitude: null, geometricAltitude: null }));
    expect(result.altitudeFt).toBeNull();
    expect(result.altitudeType).toBeNull();
  });

  it('converts velocity from m/s to knots', () => {
    const result = normalizeAircraft(makeState({ velocity: 200.5 }));
    // 200.5 × 1.94384 ≈ 390 kt (rounded)
    expect(result.speedKnots).toBe(390);
  });

  it('returns null speedKnots when velocity is null', () => {
    const result = normalizeAircraft(makeState({ velocity: null }));
    expect(result.speedKnots).toBeNull();
  });

  it('rounds heading to nearest integer degree', () => {
    const result = normalizeAircraft(makeState({ heading: 45.7 }));
    expect(result.headingDeg).toBe(46);
  });

  it('returns null headingDeg when heading is null', () => {
    const result = normalizeAircraft(makeState({ heading: null }));
    expect(result.headingDeg).toBeNull();
  });

  it('converts verticalRate from m/s to fpm', () => {
    const result = normalizeAircraft(makeState({ verticalRate: 2.5 }));
    // 2.5 × 196.85 = 492 fpm (rounded)
    expect(result.verticalRateFpm).toBe(492);
  });

  it('falls back to ICAO24 (uppercase) when callsign is null', () => {
    const result = normalizeAircraft(makeState({ callsign: null }));
    expect(result.callsign).toBe('AA1001');
  });

  it('falls back to ICAO24 (uppercase) when callsign is empty string', () => {
    const result = normalizeAircraft(makeState({ callsign: '' }));
    expect(result.callsign).toBe('AA1001');
  });

  it('falls back to "Unknown" when originCountry is null', () => {
    const result = normalizeAircraft(makeState({ originCountry: null }));
    expect(result.originCountry).toBe('Unknown');
  });

  it('propagates isDemo: true from a demo record', () => {
    const result = normalizeAircraft(makeState({ isDemo: true }));
    expect(result.isDemo).toBe(true);
  });

  it('propagates isDemo: false from a live record', () => {
    const result = normalizeAircraft(makeState({ isDemo: false }));
    expect(result.isDemo).toBe(false);
  });

  it('demo data is never incorrectly labelled as live', () => {
    const result = normalizeAircraft(makeState({ isDemo: true }));
    // Core invariant: a DEMO record must never have isDemo=false after normalization
    expect(result.isDemo).not.toBe(false);
  });

  it('passes through latitude and longitude unchanged', () => {
    const result = normalizeAircraft(makeState({ latitude: 19.076, longitude: 72.8777 }));
    expect(result.latitude).toBe(19.076);
    expect(result.longitude).toBe(72.8777);
  });

  it('passes through onGround flag when observation is consistent', () => {
    const ground = normalizeAircraft(
      makeState({ onGround: true, barometricAltitude: null, geometricAltitude: null, velocity: 0 }),
    );
    const air = normalizeAircraft(makeState({ onGround: false }));
    expect(ground.onGround).toBe(true);
    expect(air.onGround).toBe(false);
  });

  it('corrects a ground flag that contradicts a cruising observation', () => {
    // 10668 m ≈ 35,000 ft at ~450 kt cannot be on the ground
    const result = normalizeAircraft(
      makeState({ onGround: true, barometricAltitude: 10668, velocity: 231.5 }),
    );
    expect(result.onGround).toBe(false);
  });

  it('corrects an airborne flag for a parked observation', () => {
    const result = normalizeAircraft(
      makeState({ onGround: false, barometricAltitude: 12, velocity: 0 }),
    );
    expect(result.onGround).toBe(true);
  });

  it('never reclassifies takeoff/landing rolls or slow low flight', () => {
    // Landing roll: flagged ground, low altitude, still fast
    expect(
      normalizeAircraft(makeState({ onGround: true, barometricAltitude: 30, velocity: 70 })).onGround,
    ).toBe(true);
    // Slow low-altitude flight: flagged airborne, 1,500 ft at 60 kt
    expect(
      normalizeAircraft(makeState({ onGround: false, barometricAltitude: 457, velocity: 31 })).onGround,
    ).toBe(false);
    // Null altitude/speed: trust the reported flag either way
    expect(
      normalizeAircraft(
        makeState({ onGround: true, barometricAltitude: null, geometricAltitude: null, velocity: null }),
      ).onGround,
    ).toBe(true);
    expect(
      normalizeAircraft(
        makeState({ onGround: false, barometricAltitude: null, geometricAltitude: null, velocity: null }),
      ).onGround,
    ).toBe(false);
  });

  it('passes lastContact through unchanged', () => {
    const result = normalizeAircraft(makeState({ lastContact: 1700000000 }));
    expect(result.lastContact).toBe(1700000000);
  });
});
