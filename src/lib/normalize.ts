import { AircraftState, AircraftDisplay } from '@/types/aircraft';
import { metresToFeet, msToKnots, msToFpm } from './units';

/**
 * Resolve the on-ground flag, guarding against contradictory observations.
 *
 * The OpenSky on_ground flag (state vector index 8) is authoritative in
 * the normal case and is passed through unchanged. It is only overridden
 * when the rest of the observation flatly contradicts it:
 * - flagged ground but cruising (high altitude AND fast) -> airborne
 * - flagged airborne but parked (near-zero altitude AND near-zero speed)
 * Thresholds are deliberately conservative so takeoff/landing rolls and
 * slow low-altitude flight are never reclassified.
 */
export function deriveOnGround(
  reportedOnGround: boolean,
  altitudeFt: number | null,
  speedKnots: number | null,
): boolean {
  if (reportedOnGround) {
    if (altitudeFt !== null && altitudeFt > 5000 && speedKnots !== null && speedKnots > 100) {
      return false;
    }
    return true;
  }
  if (
    altitudeFt !== null &&
    altitudeFt < 200 &&
    speedKnots !== null &&
    speedKnots < 10
  ) {
    return true;
  }
  return false;
}

/**
 * Normalize a raw AircraftState into a display-ready AircraftDisplay.
 * Converts SI units to aviation-standard units and fills in fallback labels.
 */
export function normalizeAircraft(raw: AircraftState): AircraftDisplay {
  let altitudeFt: number | null = null;
  let altitudeType: 'BARO' | 'GEO' | null = null;

  if (raw.barometricAltitude !== null) {
    altitudeFt = metresToFeet(raw.barometricAltitude);
    altitudeType = 'BARO';
  } else if (raw.geometricAltitude !== null) {
    altitudeFt = metresToFeet(raw.geometricAltitude);
    altitudeType = 'GEO';
  }

  const speedKnots = raw.velocity !== null ? msToKnots(raw.velocity) : null;

  return {
    icao24: raw.icao24.toUpperCase(),
    callsign: raw.callsign?.trim() || raw.icao24.toUpperCase(),
    originCountry: raw.originCountry || 'Unknown',
    altitudeFt,
    altitudeType,
    speedKnots,
    headingDeg: raw.heading !== null ? Math.round(raw.heading) : null,
    verticalRateFpm: raw.verticalRate !== null ? msToFpm(raw.verticalRate) : null,
    onGround: deriveOnGround(raw.onGround, altitudeFt, speedKnots),
    latitude: raw.latitude,
    longitude: raw.longitude,
    lastContact: raw.lastContact,
    isDemo: raw.isDemo,
  };
}
