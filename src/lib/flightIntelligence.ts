import { AircraftHistoryPoint } from '@/types/aircraft';
import { metresToFeet, msToKnots, msToFpm } from './units';

/** Earth mean radius in kilometers (IUGG recommended value) */
export const EARTH_RADIUS_KM = 6371.0088;

/** Exact conversion: 1 Nautical Mile = 1.852 km */
export const KM_TO_NM = 1 / 1.852;

/**
 * Maximum gap allowed between consecutive observations in seconds (default 5 minutes).
 * If the time between two consecutive points exceeds this gap, distance is not interpolated.
 */
export const DEFAULT_MAX_SEGMENT_GAP_SEC = 300;

/** Vertical rate threshold in feet per minute to classify climbing or descending */
export const CLIMB_DESCENT_THRESHOLD_FPM = 300;

/** Minimum time span in seconds required to estimate vertical rate from altitude change */
export const MIN_ESTIMATION_TIMESPAN_SEC = 30;

export type FlightBehavior =
  | 'Climbing'
  | 'Descending'
  | 'Level flight'
  | 'On ground'
  | 'Insufficient data';

export interface DistanceCalculationResult {
  distanceNm: number | null;
  validSegments: number;
  excludedGapSegments: number;
  invalidCoordinatePoints: number;
}

export interface FlightIntelligence {
  /** Elapsed seconds between earliest and latest usable observations */
  trackedDurationSec: number | null;
  /** Approximate distance traveled across valid segments without large gaps, in nautical miles */
  approxTrackedDistanceNm: number | null;
  /** Minimum observed altitude in feet */
  minAltitudeFt: number | null;
  /** Maximum observed altitude in feet */
  maxAltitudeFt: number | null;
  /** Altitude change from first valid altitude to last valid altitude in feet */
  altitudeChangeFt: number | null;
  /** Average observed ground speed in knots */
  avgSpeedKnots: number | null;
  /** Maximum observed ground speed in knots */
  maxSpeedKnots: number | null;
  /** Total usable observations in this window */
  usableObservationsCount: number;
  /** Number of segments used for distance */
  validSegmentsCount: number;
  /** Number of segment gaps excluded (> maxSegmentGapSec) */
  excludedGapsCount: number;
  /** Primary altitude source observed ('BARO' | 'GEO' | 'MIXED' | null) */
  altitudeSource: 'BARO' | 'GEO' | 'MIXED' | null;
  /** Current behavior classification */
  behavior: FlightBehavior;
  /** Basis for classification */
  behaviorBasis: string;
}

/**
 * Calculates the great-circle distance between two coordinates using the Haversine formula.
 * Returns distance in Nautical Miles (NM).
 *
 * Numerically stable for antipodal and near-zero distances.
 * Returns NaN if any coordinate is null, non-finite, or out of standard range.
 */
export function haversineDistanceNm(
  lat1: number | null | undefined,
  lon1: number | null | undefined,
  lat2: number | null | undefined,
  lon2: number | null | undefined,
): number {
  if (
    typeof lat1 !== 'number' || typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' || typeof lon2 !== 'number' ||
    !Number.isFinite(lat1) || !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) || !Number.isFinite(lon2) ||
    lat1 < -90 || lat1 > 90 || lat2 < -90 || lat2 > 90 ||
    lon1 < -180 || lon1 > 180 || lon2 < -180 || lon2 > 180
  ) {
    return NaN;
  }

  // Exact identical coordinates
  if (lat1 === lat2 && lon1 === lon2) {
    return 0;
  }

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);

  const sinDLat2 = Math.sin(dLat / 2);
  const sinDLon2 = Math.sin(dLon / 2);
  const a = sinDLat2 * sinDLat2 + Math.cos(rLat1) * Math.cos(rLat2) * sinDLon2 * sinDLon2;
  const c = 2 * Math.atan2(Math.sqrt(Math.min(1, Math.max(0, a))), Math.sqrt(Math.max(0, 1 - a)));

  const distanceKm = EARTH_RADIUS_KM * c;
  return distanceKm * KM_TO_NM;
}

/**
 * Calculates total tracked distance in nautical miles across valid consecutive points.
 * Segments with a gap greater than maxSegmentGapSec are excluded.
 */
export function calculateTrackedDistance(
  points: AircraftHistoryPoint[],
  maxSegmentGapSec: number = DEFAULT_MAX_SEGMENT_GAP_SEC,
): DistanceCalculationResult {
  if (!points || points.length < 2) {
    return {
      distanceNm: null,
      validSegments: 0,
      excludedGapSegments: 0,
      invalidCoordinatePoints: 0,
    };
  }

  let totalDistanceNm = 0;
  let validSegments = 0;
  let excludedGapSegments = 0;
  let invalidCoordinatePoints = 0;

  let prevValidPoint: AircraftHistoryPoint | null = null;

  for (const pt of points) {
    const isCoordValid =
      typeof pt.latitude === 'number' &&
      typeof pt.longitude === 'number' &&
      Number.isFinite(pt.latitude) &&
      Number.isFinite(pt.longitude) &&
      pt.latitude >= -90 && pt.latitude <= 90 &&
      pt.longitude >= -180 && pt.longitude <= 180;

    if (!isCoordValid) {
      invalidCoordinatePoints++;
      // A gap is created by an invalid coordinate; do not bridge across it
      prevValidPoint = null;
      continue;
    }

    if (prevValidPoint !== null) {
      const dt = pt.timestamp - prevValidPoint.timestamp;

      if (dt > maxSegmentGapSec) {
        // Gap is too wide to assume continuous trajectory
        excludedGapSegments++;
      } else if (dt >= 0) {
        const segDist = haversineDistanceNm(
          prevValidPoint.latitude,
          prevValidPoint.longitude,
          pt.latitude,
          pt.longitude,
        );

        if (Number.isFinite(segDist)) {
          totalDistanceNm += segDist;
          validSegments++;
        }
      }
    }

    prevValidPoint = pt;
  }

  return {
    distanceNm: validSegments > 0 ? Math.round(totalDistanceNm * 10) / 10 : null,
    validSegments,
    excludedGapSegments,
    invalidCoordinatePoints,
  };
}

/**
 * Classifies the recent observed flight behavior of the aircraft.
 *
 * Rules:
 * 1. If currently or latest reported on ground -> 'On ground'
 * 2. If valid vertical rates exist on recent observations, uses smoothed vertical rate vs 300 fpm threshold.
 * 3. Otherwise, estimates rate from altitude change over elapsed time if >= 30s.
 * 4. Otherwise -> 'Insufficient data'
 */
export function classifyFlightBehavior(
  points: AircraftHistoryPoint[],
  currentOnGround?: boolean,
): { behavior: FlightBehavior; basis: string } {
  if (!points || points.length === 0) {
    if (currentOnGround === true) {
      return { behavior: 'On ground', basis: 'Reported on ground' };
    }
    return { behavior: 'Insufficient data', basis: 'No observations available' };
  }

  const latestPoint = points[points.length - 1]!;

  // 1. Explicitly on ground
  if (currentOnGround === true || latestPoint.onGround === true) {
    return { behavior: 'On ground', basis: 'Reported on ground' };
  }

  if (points.length < 2) {
    return { behavior: 'Insufficient data', basis: 'Insufficient observations (single point)' };
  }

  // 2. Check recent observed vertical rates (up to last 4 observations within 10 minutes)
  const recentPoints = points.slice(-4);
  const validVrFpm: number[] = [];

  for (const p of recentPoints) {
    if (typeof p.verticalRate === 'number' && Number.isFinite(p.verticalRate)) {
      validVrFpm.push(msToFpm(p.verticalRate));
    }
  }

  if (validVrFpm.length > 0) {
    // Smoothed average of recent vertical rates
    const avgVrFpm = Math.round(validVrFpm.reduce((s, v) => s + v, 0) / validVrFpm.length);

    if (avgVrFpm > CLIMB_DESCENT_THRESHOLD_FPM) {
      return {
        behavior: 'Climbing',
        basis: `Based on observed vertical rate (+${avgVrFpm.toLocaleString()} fpm)`,
      };
    }
    if (avgVrFpm < -CLIMB_DESCENT_THRESHOLD_FPM) {
      return {
        behavior: 'Descending',
        basis: `Based on observed vertical rate (${avgVrFpm.toLocaleString()} fpm)`,
      };
    }
    return {
      behavior: 'Level flight',
      basis: `Based on observed vertical rate (${avgVrFpm >= 0 ? '+' : ''}${avgVrFpm} fpm)`,
    };
  }

  // 3. Fallback: Estimate from altitude change over time
  // Find the earliest valid point within the last 5-10 minutes with >= 30s time delta
  const latestAlt = latestPoint.altitude;
  if (typeof latestAlt !== 'number' || !Number.isFinite(latestAlt)) {
    return { behavior: 'Insufficient data', basis: 'No altitude readings available' };
  }

  for (let i = points.length - 2; i >= 0; i--) {
    const candidate = points[i]!;
    if (typeof candidate.altitude === 'number' && Number.isFinite(candidate.altitude)) {
      const dtSec = latestPoint.timestamp - candidate.timestamp;
      if (dtSec >= MIN_ESTIMATION_TIMESPAN_SEC) {
        const dAltM = latestAlt - candidate.altitude;
        const dAltFt = metresToFeet(dAltM);
        const estimatedFpm = Math.round(dAltFt / (dtSec / 60));

        if (estimatedFpm > CLIMB_DESCENT_THRESHOLD_FPM) {
          return {
            behavior: 'Climbing',
            basis: `Estimated from altitude history (+${estimatedFpm.toLocaleString()} fpm over ${Math.round(dtSec)}s)`,
          };
        }
        if (estimatedFpm < -CLIMB_DESCENT_THRESHOLD_FPM) {
          return {
            behavior: 'Descending',
            basis: `Estimated from altitude history (${estimatedFpm.toLocaleString()} fpm over ${Math.round(dtSec)}s)`,
          };
        }
        return {
          behavior: 'Level flight',
          basis: `Estimated from altitude history (${estimatedFpm >= 0 ? '+' : ''}${estimatedFpm} fpm)`,
        };
      }
    }
  }

  return {
    behavior: 'Insufficient data',
    basis: 'Time interval too short for reliable rate estimation (< 30s)',
  };
}

/**
 * Computes comprehensive flight intelligence metrics from raw historical observations.
 */
export function computeFlightIntelligence(
  historyPoints: AircraftHistoryPoint[],
  currentOnGround?: boolean,
  maxSegmentGapSec: number = DEFAULT_MAX_SEGMENT_GAP_SEC,
): FlightIntelligence {
  if (!historyPoints || historyPoints.length === 0) {
    return {
      trackedDurationSec: null,
      approxTrackedDistanceNm: null,
      minAltitudeFt: null,
      maxAltitudeFt: null,
      altitudeChangeFt: null,
      avgSpeedKnots: null,
      maxSpeedKnots: null,
      usableObservationsCount: 0,
      validSegmentsCount: 0,
      excludedGapsCount: 0,
      altitudeSource: null,
      behavior: currentOnGround ? 'On ground' : 'Insufficient data',
      behaviorBasis: currentOnGround ? 'Reported on ground' : 'No observations recorded',
    };
  }

  // Sort chronologically and deduplicate identical timestamps
  const sortedPoints = [...historyPoints].sort((a, b) => a.timestamp - b.timestamp);
  const deduplicated: AircraftHistoryPoint[] = [];
  const seenTimestamps = new Set<number>();

  for (const pt of sortedPoints) {
    if (!seenTimestamps.has(pt.timestamp)) {
      seenTimestamps.add(pt.timestamp);
      deduplicated.push(pt);
    }
  }

  // 1. Tracked duration
  const firstPt = deduplicated[0]!;
  const lastPt = deduplicated[deduplicated.length - 1]!;
  const trackedDurationSec = Math.max(0, lastPt.timestamp - firstPt.timestamp);

  // 2. Tracked distance
  const distanceResult = calculateTrackedDistance(deduplicated, maxSegmentGapSec);

  // 3. Altitudes
  const validAltitudesFt: number[] = [];
  let firstValidAltFt: number | null = null;
  let lastValidAltFt: number | null = null;
  let baroCount = 0;
  let geoCount = 0;

  for (const pt of deduplicated) {
    if (typeof pt.altitude === 'number' && Number.isFinite(pt.altitude)) {
      const altFt = metresToFeet(pt.altitude);
      validAltitudesFt.push(altFt);

      if (firstValidAltFt === null) {
        firstValidAltFt = altFt;
      }
      lastValidAltFt = altFt;

      if (pt.altitudeType === 'BARO') baroCount++;
      else if (pt.altitudeType === 'GEO') geoCount++;
    }
  }

  const minAltitudeFt = validAltitudesFt.length > 0 ? Math.min(...validAltitudesFt) : null;
  const maxAltitudeFt = validAltitudesFt.length > 0 ? Math.max(...validAltitudesFt) : null;
  const altitudeChangeFt =
    firstValidAltFt !== null && lastValidAltFt !== null
      ? lastValidAltFt - firstValidAltFt
      : null;

  let altitudeSource: 'BARO' | 'GEO' | 'MIXED' | null = null;
  if (baroCount > 0 && geoCount > 0) altitudeSource = 'MIXED';
  else if (baroCount > 0) altitudeSource = 'BARO';
  else if (geoCount > 0) altitudeSource = 'GEO';

  // 4. Ground speeds
  const validSpeedsKnots: number[] = [];
  for (const pt of deduplicated) {
    if (typeof pt.velocity === 'number' && Number.isFinite(pt.velocity) && pt.velocity >= 0) {
      validSpeedsKnots.push(msToKnots(pt.velocity));
    }
  }

  const avgSpeedKnots =
    validSpeedsKnots.length > 0
      ? Math.round(validSpeedsKnots.reduce((s, v) => s + v, 0) / validSpeedsKnots.length)
      : null;

  const maxSpeedKnots =
    validSpeedsKnots.length > 0 ? Math.max(...validSpeedsKnots) : null;

  // 5. Behavior classification
  const classification = classifyFlightBehavior(deduplicated, currentOnGround);

  return {
    trackedDurationSec: deduplicated.length >= 2 ? trackedDurationSec : null,
    approxTrackedDistanceNm: distanceResult.distanceNm,
    minAltitudeFt,
    maxAltitudeFt,
    altitudeChangeFt,
    avgSpeedKnots,
    maxSpeedKnots,
    usableObservationsCount: deduplicated.length,
    validSegmentsCount: distanceResult.validSegments,
    excludedGapsCount: distanceResult.excludedGapSegments,
    altitudeSource,
    behavior: classification.behavior,
    behaviorBasis: classification.basis,
  };
}

/**
 * Format tracked duration in seconds into a clean human-readable string.
 */
export function formatTrackedDuration(sec: number | null): string {
  if (sec === null || sec < 0) return '—';
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remainingSec = sec % 60;
  if (mins < 60) {
    return remainingSec > 0 ? `${mins}m ${remainingSec}s` : `${mins} min`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}
