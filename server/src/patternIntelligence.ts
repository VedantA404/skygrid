import type { HistoricalPosition } from './db.js';
import {
  getDatabase,
  type AlertSeverity,
  type PatternAlertType,
} from './db.js';

export type DataQuality = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
export type ConfidenceLabel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface PatternDetectionConfig {
  /** Maximum time gap (seconds) between consecutive points before breaking continuity */
  maxGapSec: number;
  /** Minimum valid airborne/usable observations required to run detection */
  minSamples: number;
  /** Loitering: minimum duration in seconds */
  loiteringMinDurationSec: number;
  /** Loitering: max ratio of net displacement to total path distance (0–1) */
  loiteringMaxDisplacementRatio: number;
  /** Loitering: minimum cumulative absolute heading change in degrees */
  loiteringMinHeadingChangeDeg: number;
  /** Loitering: maximum radius from centroid in nautical miles */
  loiteringMaxRadiusNm: number;
  /** Unusual altitude change: minimum swing in feet within the window */
  altitudeChangeThresholdFt: number;
  /** Unusual altitude change: evaluation window in seconds */
  altitudeChangeWindowSec: number;
  /** Irregular speed: minimum standard deviation in knots */
  speedStdDevThresholdKt: number;
  /** Irregular speed: minimum range (max - min) in knots */
  speedRangeThresholdKt: number;
  /** Route deviation: minimum lateral cross-track deviation in nautical miles */
  routeDeviationLateralNm: number;
  /** Route deviation: minimum heading delta from baseline track in degrees */
  routeDeviationHeadingDeg: number;
  /** Sustained climb/descent: absolute vertical rate threshold in fpm */
  sustainedVrThresholdFpm: number;
  /** Sustained climb/descent: minimum consecutive airborne samples */
  sustainedVrMinSamples: number;
}

/**
 * Default configurable monitoring criteria (NOT aviation regulations).
 */
export const DEFAULT_PATTERN_CONFIG: PatternDetectionConfig = {
  maxGapSec: 300,
  minSamples: 4,
  loiteringMinDurationSec: 300,
  loiteringMaxDisplacementRatio: 0.35,
  loiteringMinHeadingChangeDeg: 270,
  loiteringMaxRadiusNm: 15,
  altitudeChangeThresholdFt: 6000,
  altitudeChangeWindowSec: 300,
  speedStdDevThresholdKt: 65,
  speedRangeThresholdKt: 120,
  routeDeviationLateralNm: 5,
  routeDeviationHeadingDeg: 45,
  sustainedVrThresholdFpm: 2500,
  sustainedVrMinSamples: 3,
};

export interface DetectedPattern {
  type: PatternAlertType;
  severity: AlertSeverity;
  confidence: number;
  confidenceLabel: ConfidenceLabel;
  summary: string;
  explanation: string;
  evidence: Record<string, number | string>;
  latitude: number;
  longitude: number;
  detectedAt: number;
}

export interface PatternAnalysisResult {
  dataQuality: DataQuality;
  sampleCount: number;
  airborneSampleCount: number;
  validSegments: number;
  gapCount: number;
  spanSeconds: number;
  telemetryCoverage: {
    altitudePct: number;
    velocityPct: number;
    headingPct: number;
    verticalRatePct: number;
  };
  patterns: DetectedPattern[];
  disclaimer: string;
}

const EARTH_RADIUS_KM = 6371.0088;
const KM_TO_NM = 1 / 1.852;
const METRES_TO_FEET = 3.28084;
const MS_TO_KNOTS = 1.94384;
const MS_TO_FPM = 196.85;

function isValidCoord(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const r1 = toRad(lat1);
  const r2 = toRad(lat2);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(Math.min(1, Math.max(0, a))), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c * KM_TO_NM;
}

function smallestAngleDiffDeg(a: number, b: number): number {
  const raw = ((b - a + 540) % 360) - 180;
  return raw < -180 ? raw + 360 : raw;
}

function confidenceLabelFromScore(score: number): ConfidenceLabel {
  if (score >= 0.75) return 'HIGH';
  if (score >= 0.5) return 'MEDIUM';
  return 'LOW';
}

function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const r1 = toRad(lat1);
  const r2 = toRad(lat2);
  const y = Math.sin(dLon) * Math.cos(r2);
  const x = Math.cos(r1) * Math.sin(r2) - Math.sin(r1) * Math.cos(r2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function crossTrackDistanceNm(
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number,
  ptLat: number,
  ptLon: number,
): number {
  const d13 = haversineNm(startLat, startLon, ptLat, ptLon);
  if (d13 === 0) return 0;
  const brng13 = (initialBearingDeg(startLat, startLon, ptLat, ptLon) * Math.PI) / 180;
  const brng12 = (initialBearingDeg(startLat, startLon, endLat, endLon) * Math.PI) / 180;
  const R = EARTH_RADIUS_KM * KM_TO_NM;
  const xt = Math.asin(Math.max(-1, Math.min(1, Math.sin(d13 / R) * Math.sin(brng13 - brng12)))) * R;
  return Math.abs(xt);
}

function getAltFt(p: HistoricalPosition): number | null {
  if (typeof p.altitude === 'number' && Number.isFinite(p.altitude)) {
    return Math.round(p.altitude * METRES_TO_FEET);
  }
  if (typeof p.barometricAltitude === 'number' && Number.isFinite(p.barometricAltitude)) {
    return Math.round(p.barometricAltitude * METRES_TO_FEET);
  }
  if (typeof p.geometricAltitude === 'number' && Number.isFinite(p.geometricAltitude)) {
    return Math.round(p.geometricAltitude * METRES_TO_FEET);
  }
  return null;
}

function splitContinuousTracks(
  points: HistoricalPosition[],
  maxGapSec: number,
): { tracks: HistoricalPosition[][]; gapCount: number; validSegments: number } {
  const tracks: HistoricalPosition[][] = [];
  let current: HistoricalPosition[] = [];
  let gapCount = 0;
  let validSegments = 0;

  for (const pt of points) {
    if (!isValidCoord(pt.latitude, pt.longitude)) {
      if (current.length > 0) {
        tracks.push(current);
        current = [];
      }
      continue;
    }

    if (current.length > 0) {
      const prev = current[current.length - 1]!;
      const dt = pt.timestamp - prev.timestamp;
      if (dt < 0) continue; // ignore out-of-order duplicate
      if (dt > maxGapSec) {
        gapCount += 1;
        tracks.push(current);
        current = [pt];
        continue;
      }
      if (dt > 0) {
        validSegments += 1;
      }
    }
    current.push(pt);
  }

  if (current.length > 0) {
    tracks.push(current);
  }

  return { tracks, gapCount, validSegments };
}

/**
 * Analyzes persisted historical aircraft positions for flight behavior patterns.
 * Never fabricates missing telemetry or bridges across observation gaps.
 */
export function detectFlightPatterns(
  rawPoints: HistoricalPosition[],
  partialConfig: Partial<PatternDetectionConfig> = {},
): PatternAnalysisResult {
  const cfg: PatternDetectionConfig = { ...DEFAULT_PATTERN_CONFIG, ...partialConfig };
  const disclaimer =
    'Heuristic monitoring patterns derived from persisted ADS-B observations — not regulatory determinations.';

  // Sort chronologically and deduplicate identical timestamps
  const sorted = [...rawPoints].sort((a, b) => a.timestamp - b.timestamp);
  const points: HistoricalPosition[] = [];
  const seen = new Set<number>();
  for (const p of sorted) {
    if (!Number.isFinite(p.timestamp) || seen.has(p.timestamp)) continue;
    if (!isValidCoord(p.latitude, p.longitude)) continue;
    seen.add(p.timestamp);
    points.push(p);
  }

  const sampleCount = points.length;
  const airbornePoints = points.filter((p) => !p.onGround);
  const airborneSampleCount = airbornePoints.length;

  const pct = (count: number) =>
    sampleCount > 0 ? Math.round((count / sampleCount) * 100) : 0;

  const telemetryCoverage = {
    altitudePct: pct(points.filter((p) => getAltFt(p) !== null).length),
    velocityPct: pct(
      points.filter((p) => typeof p.velocity === 'number' && Number.isFinite(p.velocity) && p.velocity >= 0).length,
    ),
    headingPct: pct(points.filter((p) => typeof p.heading === 'number' && Number.isFinite(p.heading)).length),
    verticalRatePct: pct(
      points.filter((p) => typeof p.verticalRate === 'number' && Number.isFinite(p.verticalRate)).length,
    ),
  };

  if (sampleCount < cfg.minSamples || airborneSampleCount < cfg.minSamples) {
    return {
      dataQuality: 'INSUFFICIENT',
      sampleCount,
      airborneSampleCount,
      validSegments: 0,
      gapCount: 0,
      spanSeconds:
        sampleCount >= 2 ? points[sampleCount - 1]!.timestamp - points[0]!.timestamp : 0,
      telemetryCoverage,
      patterns: [],
      disclaimer,
    };
  }

  const spanSeconds = points[sampleCount - 1]!.timestamp - points[0]!.timestamp;
  const { tracks, gapCount, validSegments } = splitContinuousTracks(airbornePoints, cfg.maxGapSec);

  // Assess data quality from sample count, gap ratio, and telemetry coverage
  const avgCoverage =
    (telemetryCoverage.altitudePct +
      telemetryCoverage.velocityPct +
      telemetryCoverage.headingPct +
      telemetryCoverage.verticalRatePct) /
    4;
  const gapRatio = validSegments + gapCount > 0 ? gapCount / (validSegments + gapCount) : 1;

  let dataQuality: DataQuality = 'LOW';
  if (sampleCount >= 8 && gapRatio <= 0.15 && avgCoverage >= 80) {
    dataQuality = 'HIGH';
  } else if (sampleCount >= 5 && gapRatio <= 0.35 && avgCoverage >= 55) {
    dataQuality = 'MEDIUM';
  }

  const qualityMultiplier = dataQuality === 'HIGH' ? 1 : dataQuality === 'MEDIUM' ? 0.85 : 0.7;
  const patterns: DetectedPattern[] = [];

  // ── 1. Loitering / prolonged circling ──────────────────────
  let bestLoiter: DetectedPattern | null = null;
  for (const track of tracks) {
    if (track.length < cfg.minSamples) continue;
    const duration = track[track.length - 1]!.timestamp - track[0]!.timestamp;
    if (duration < cfg.loiteringMinDurationSec) continue;

    let pathNm = 0;
    let totalTurnDeg = 0;
    let headingSamples = 0;
    let sumLat = 0;
    let sumLon = 0;

    for (let i = 0; i < track.length; i++) {
      sumLat += track[i]!.latitude;
      sumLon += track[i]!.longitude;
      if (i > 0) {
        const prev = track[i - 1]!;
        const curr = track[i]!;
        pathNm += haversineNm(prev.latitude, prev.longitude, curr.latitude, curr.longitude);
        if (
          typeof prev.heading === 'number' &&
          Number.isFinite(prev.heading) &&
          typeof curr.heading === 'number' &&
          Number.isFinite(curr.heading)
        ) {
          totalTurnDeg += Math.abs(smallestAngleDiffDeg(prev.heading, curr.heading));
          headingSamples += 1;
        }
      }
    }

    if (pathNm < 2 || headingSamples < 2) continue;

    const cLat = sumLat / track.length;
    const cLon = sumLon / track.length;
    const maxRadiusNm = Math.max(...track.map((p) => haversineNm(cLat, cLon, p.latitude, p.longitude)));
    const netNm = haversineNm(
      track[0]!.latitude,
      track[0]!.longitude,
      track[track.length - 1]!.latitude,
      track[track.length - 1]!.longitude,
    );
    const displacementRatio = netNm / pathNm;

    if (
      displacementRatio <= cfg.loiteringMaxDisplacementRatio &&
      totalTurnDeg >= cfg.loiteringMinHeadingChangeDeg &&
      maxRadiusNm <= cfg.loiteringMaxRadiusNm
    ) {
      const last = track[track.length - 1]!;
      const rawScore = Math.min(
        0.98,
        (0.55 + Math.min(0.25, (totalTurnDeg - cfg.loiteringMinHeadingChangeDeg) / 720) +
          Math.min(0.18, (cfg.loiteringMaxDisplacementRatio - displacementRatio) / 0.35)) *
          qualityMultiplier,
      );
      const confidence = Math.round(rawScore * 100) / 100;
      const candidate: DetectedPattern = {
        type: 'LOITERING',
        severity: 'WARNING',
        confidence,
        confidenceLabel: confidenceLabelFromScore(confidence),
        summary: 'Loitering / prolonged circling detected',
        explanation: `Turned ~${Math.round(totalTurnDeg)}° over ${Math.round(duration / 60)} min within a ${maxRadiusNm.toFixed(1)} NM radius (displacement ratio ${(displacementRatio * 100).toFixed(0)}%).`,
        evidence: {
          durationSec: duration,
          cumulativeTurnDeg: Math.round(totalTurnDeg),
          pathDistanceNm: Math.round(pathNm * 10) / 10,
          netDisplacementNm: Math.round(netNm * 10) / 10,
          maxRadiusNm: Math.round(maxRadiusNm * 10) / 10,
        },
        latitude: last.latitude,
        longitude: last.longitude,
        detectedAt: last.timestamp * 1000,
      };
      if (!bestLoiter || candidate.confidence > bestLoiter.confidence) {
        bestLoiter = candidate;
      }
    }
  }
  if (bestLoiter) patterns.push(bestLoiter);

  // ── 2. Unusual altitude changes ────────────────────────────
  let bestAltSwing = 0;
  let bestAltMeta: { swingFt: number; dtSec: number; minFt: number; maxFt: number; pt: HistoricalPosition } | null = null;
  for (const track of tracks) {
    const withAlt = track
      .map((p) => ({ p, altFt: getAltFt(p) }))
      .filter((x): x is { p: HistoricalPosition; altFt: number } => x.altFt !== null);
    if (withAlt.length < 3) continue;

    for (let i = 0; i < withAlt.length; i++) {
      let minFt = withAlt[i]!.altFt;
      let maxFt = withAlt[i]!.altFt;
      for (let j = i + 1; j < withAlt.length; j++) {
        const dt = withAlt[j]!.p.timestamp - withAlt[i]!.p.timestamp;
        if (dt > cfg.altitudeChangeWindowSec) break;
        if (withAlt[j]!.altFt < minFt) minFt = withAlt[j]!.altFt;
        if (withAlt[j]!.altFt > maxFt) maxFt = withAlt[j]!.altFt;
        const swing = maxFt - minFt;
        if (swing >= cfg.altitudeChangeThresholdFt && swing > bestAltSwing) {
          bestAltSwing = swing;
          bestAltMeta = { swingFt: swing, dtSec: dt, minFt, maxFt, pt: withAlt[j]!.p };
        }
      }
    }
  }
  if (bestAltMeta) {
    const rawScore = Math.min(
      0.98,
      (0.6 + Math.min(0.35, (bestAltMeta.swingFt - cfg.altitudeChangeThresholdFt) / 10000)) *
        qualityMultiplier,
    );
    const confidence = Math.round(rawScore * 100) / 100;
    patterns.push({
      type: 'UNUSUAL_ALTITUDE_CHANGE',
      severity: bestAltMeta.swingFt >= cfg.altitudeChangeThresholdFt * 1.5 ? 'CRITICAL' : 'WARNING',
      confidence,
      confidenceLabel: confidenceLabelFromScore(confidence),
      summary: 'Unusual altitude change detected',
      explanation: `Altitude varied by ${bestAltMeta.swingFt.toLocaleString('en-US')} ft (${bestAltMeta.minFt.toLocaleString('en-US')}–${bestAltMeta.maxFt.toLocaleString('en-US')} ft) within ${Math.max(1, Math.round(bestAltMeta.dtSec))}s.`,
      evidence: {
        swingFt: bestAltMeta.swingFt,
        minAltitudeFt: bestAltMeta.minFt,
        maxAltitudeFt: bestAltMeta.maxFt,
        windowSec: bestAltMeta.dtSec,
      },
      latitude: bestAltMeta.pt.latitude,
      longitude: bestAltMeta.pt.longitude,
      detectedAt: bestAltMeta.pt.timestamp * 1000,
    });
  }

  // ── 3. Irregular speed patterns ────────────────────────────
  let bestSpeedPattern: DetectedPattern | null = null;
  for (const track of tracks) {
    const speeds = track
      .filter((p) => typeof p.velocity === 'number' && Number.isFinite(p.velocity) && p.velocity >= 0)
      .map((p) => ({ p, kt: Math.round(p.velocity! * MS_TO_KNOTS) }));
    if (speeds.length < cfg.minSamples) continue;

    const mean = speeds.reduce((s, x) => s + x.kt, 0) / speeds.length;
    const variance = speeds.reduce((s, x) => s + (x.kt - mean) ** 2, 0) / speeds.length;
    const stdDev = Math.sqrt(variance);
    const minKt = Math.min(...speeds.map((x) => x.kt));
    const maxKt = Math.max(...speeds.map((x) => x.kt));
    const rangeKt = maxKt - minKt;

    if (stdDev >= cfg.speedStdDevThresholdKt && rangeKt >= cfg.speedRangeThresholdKt) {
      const last = speeds[speeds.length - 1]!.p;
      const rawScore = Math.min(
        0.96,
        (0.55 + Math.min(0.35, (stdDev - cfg.speedStdDevThresholdKt) / 80)) * qualityMultiplier,
      );
      const confidence = Math.round(rawScore * 100) / 100;
      const candidate: DetectedPattern = {
        type: 'IRREGULAR_SPEED',
        severity: 'WARNING',
        confidence,
        confidenceLabel: confidenceLabelFromScore(confidence),
        summary: 'Irregular ground speed pattern detected',
        explanation: `Airborne ground speed ranged from ${minKt} to ${maxKt} kt (σ = ${Math.round(stdDev)} kt across ${speeds.length} samples).`,
        evidence: {
          minSpeedKt: minKt,
          maxSpeedKt: maxKt,
          rangeKt,
          stdDevKt: Math.round(stdDev),
          samples: speeds.length,
        },
        latitude: last.latitude,
        longitude: last.longitude,
        detectedAt: last.timestamp * 1000,
      };
      if (!bestSpeedPattern || candidate.confidence > bestSpeedPattern.confidence) {
        bestSpeedPattern = candidate;
      }
    }
  }
  if (bestSpeedPattern) patterns.push(bestSpeedPattern);

  // ── 4. Potential route deviation ───────────────────────────
  let bestDeviation: DetectedPattern | null = null;
  for (const track of tracks) {
    if (track.length < 5) continue;
    const start = track[0]!;
    const end = track[track.length - 1]!;
    const baselineNm = haversineNm(start.latitude, start.longitude, end.latitude, end.longitude);
    if (baselineNm < 10) continue; // Ignore very short legs or circling tracks

    let maxXtNm = 0;
    let maxXtPoint: HistoricalPosition = start;
    for (let i = 1; i < track.length - 1; i++) {
      const pt = track[i]!;
      const xt = crossTrackDistanceNm(
        start.latitude,
        start.longitude,
        end.latitude,
        end.longitude,
        pt.latitude,
        pt.longitude,
      );
      if (xt > maxXtNm) {
        maxXtNm = xt;
        maxXtPoint = pt;
      }
    }

    const validHeadings = track
      .map((p) => p.heading)
      .filter((h): h is number => typeof h === 'number' && Number.isFinite(h));
    let maxHeadingDelta = 0;
    if (validHeadings.length >= 3) {
      const baseHdg = validHeadings[0]!;
      for (const h of validHeadings.slice(1)) {
        const diff = Math.abs(smallestAngleDiffDeg(baseHdg, h));
        if (diff > maxHeadingDelta) maxHeadingDelta = diff;
      }
    }

    if (maxXtNm >= cfg.routeDeviationLateralNm && maxHeadingDelta >= cfg.routeDeviationHeadingDeg) {
      const rawScore = Math.min(
        0.95,
        (0.5 + Math.min(0.4, (maxXtNm - cfg.routeDeviationLateralNm) / 15)) * qualityMultiplier,
      );
      const confidence = Math.round(rawScore * 100) / 100;
      const candidate: DetectedPattern = {
        type: 'ROUTE_DEVIATION',
        severity: 'INFO',
        confidence,
        confidenceLabel: confidenceLabelFromScore(confidence),
        summary: 'Potential route deviation detected',
        explanation: `Track deviated up to ${maxXtNm.toFixed(1)} NM laterally from the start-to-end great-circle path with up to ${Math.round(maxHeadingDelta)}° heading shift.`,
        evidence: {
          maxCrossTrackNm: Math.round(maxXtNm * 10) / 10,
          maxHeadingDeltaDeg: Math.round(maxHeadingDelta),
          baselineDistanceNm: Math.round(baselineNm * 10) / 10,
        },
        latitude: maxXtPoint.latitude,
        longitude: maxXtPoint.longitude,
        detectedAt: maxXtPoint.timestamp * 1000,
      };
      if (!bestDeviation || candidate.confidence > bestDeviation.confidence) {
        bestDeviation = candidate;
      }
    }
  }
  if (bestDeviation) patterns.push(bestDeviation);

  // ── 5. Sustained unusual climb / descent ───────────────────
  let bestSustained: DetectedPattern | null = null;
  for (const track of tracks) {
    let runDir: 'CLIMB' | 'DESCENT' | null = null;
    let runFpm: number[] = [];
    let lastRunPt: HistoricalPosition | null = null;

    const flush = () => {
      if (runDir && runFpm.length >= cfg.sustainedVrMinSamples && lastRunPt) {
        const avgFpm = Math.round(runFpm.reduce((s, v) => s + v, 0) / runFpm.length);
        const absAvg = Math.abs(avgFpm);
        const rawScore = Math.min(
          0.97,
          (0.6 + Math.min(0.35, (absAvg - cfg.sustainedVrThresholdFpm) / 3000)) * qualityMultiplier,
        );
        const confidence = Math.round(rawScore * 100) / 100;
        const candidate: DetectedPattern = {
          type: 'SUSTAINED_CLIMB_DESCENT',
          severity: absAvg >= cfg.sustainedVrThresholdFpm * 1.4 ? 'CRITICAL' : 'WARNING',
          confidence,
          confidenceLabel: confidenceLabelFromScore(confidence),
          summary:
            runDir === 'CLIMB'
              ? 'Sustained high climb rate detected'
              : 'Sustained high descent rate detected',
          explanation: `Maintained an average vertical rate of ${avgFpm > 0 ? '+' : ''}${avgFpm.toLocaleString('en-US')} fpm across ${runFpm.length} consecutive airborne observations.`,
          evidence: {
            direction: runDir,
            averageVerticalRateFpm: avgFpm,
            consecutiveSamples: runFpm.length,
          },
          latitude: lastRunPt.latitude,
          longitude: lastRunPt.longitude,
          detectedAt: lastRunPt.timestamp * 1000,
        };
        if (!bestSustained || candidate.confidence > bestSustained.confidence) {
          bestSustained = candidate;
        }
      }
      runDir = null;
      runFpm = [];
      lastRunPt = null;
    };

    for (const pt of track) {
      if (typeof pt.verticalRate !== 'number' || !Number.isFinite(pt.verticalRate)) {
        flush();
        continue;
      }
      const fpm = Math.round(pt.verticalRate * MS_TO_FPM);
      if (fpm >= cfg.sustainedVrThresholdFpm) {
        if (runDir !== 'CLIMB') flush();
        runDir = 'CLIMB';
        runFpm.push(fpm);
        lastRunPt = pt;
      } else if (fpm <= -cfg.sustainedVrThresholdFpm) {
        if (runDir !== 'DESCENT') flush();
        runDir = 'DESCENT';
        runFpm.push(fpm);
        lastRunPt = pt;
      } else {
        flush();
      }
    }
    flush();
  }
  if (bestSustained) patterns.push(bestSustained);

  return {
    dataQuality,
    sampleCount,
    airborneSampleCount,
    validSegments,
    gapCount,
    spanSeconds,
    telemetryCoverage,
    patterns,
    disclaimer,
  };
}

/**
 * Persists newly detected pattern alerts into the existing `alerts` table with
 * cooldown deduplication so repeated polls do not spam duplicate pattern alerts.
 */
export function recordPatternAlerts(
  icao24: string,
  callsign: string | null,
  patterns: DetectedPattern[],
  cooldownMs: number = 30 * 60 * 1000,
  now: number = Date.now(),
): number {
  if (patterns.length === 0) return 0;
  const db = getDatabase();
  const normalizedIcao = icao24.trim().toLowerCase();
  const icaoLabel = normalizedIcao.toUpperCase();
  const aircraftLabel = callsign ? `${callsign.trim()} (${icaoLabel})` : icaoLabel;

  const recentCheckStmt = db.prepare(
    `SELECT id FROM alerts
     WHERE aircraft_icao24 = ? AND type = ? AND occurred_at >= ?
     LIMIT 1`,
  );

  const insertStmt = db.prepare(
    `INSERT INTO alerts (
       aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
       message, latitude, longitude, observed_value, threshold_value, unit,
       occurred_at, acknowledged, acknowledged_at
     ) VALUES (
       @aircraft_icao24, @callsign, NULL, NULL, NULL, @type, @severity,
       @message, @latitude, @longitude, NULL, NULL, NULL,
       @occurred_at, 0, NULL
     )`,
  );

  const tx = db.transaction(() => {
    let inserted = 0;
    for (const p of patterns) {
      const occurredAt = p.detectedAt || now;
      const existing = recentCheckStmt.get(
        normalizedIcao,
        p.type,
        occurredAt - cooldownMs,
      );
      if (existing) continue;

      insertStmt.run({
        aircraft_icao24: normalizedIcao,
        callsign: callsign ? callsign.trim() : null,
        type: p.type,
        severity: p.severity,
        message: `${aircraftLabel}: ${p.summary} — ${p.explanation}`,
        latitude: p.latitude,
        longitude: p.longitude,
        occurred_at: occurredAt,
      });
      inserted += 1;
    }
    return inserted;
  });

  return tx();
}
