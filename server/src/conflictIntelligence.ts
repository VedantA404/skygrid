import type { AircraftState } from './types.js';
import { getDatabase, type AlertSeverity } from './db.js';

export type ConvergenceTrend = 'CONVERGING' | 'DIVERGING' | 'PARALLEL' | 'INSUFFICIENT_DATA';
export type ConflictDataQuality = 'HIGH' | 'MEDIUM' | 'LOW';
export type ConflictStatus = 'ACTIVE' | 'RESOLVED';

export interface GeoBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface ConflictDetectionConfig {
  /** Max horizontal separation in nautical miles to correlate a pair (experimental default: 10 NM) */
  horizontalThresholdNm: number;
  /** Max vertical separation in feet when altitude is available (experimental default: 2000 ft) */
  verticalThresholdFt: number;
  /** Max timestamp difference between paired aircraft observations in seconds */
  maxTimeSkewSec: number;
  /** Max age of an observation relative to analysis epoch in seconds */
  maxObservationAgeSec: number;
  /** Optional geographic bounding box to restrict correlation area */
  bounds?: GeoBounds;
  /** Cooldown for deduplicating repeated alerts for the same pair */
  alertCooldownMs: number;
}

export const DEFAULT_CONFLICT_CONFIG: ConflictDetectionConfig = {
  horizontalThresholdNm: 10,
  verticalThresholdFt: 2000,
  maxTimeSkewSec: 30,
  maxObservationAgeSec: 120,
  alertCooldownMs: 15 * 60 * 1000,
};

export interface EvaluatedConflictPair {
  aircraftAIcao24: string;
  aircraftACallsign: string | null;
  aircraftBIcao24: string;
  aircraftBCallsign: string | null;
  horizontalSepNm: number;
  verticalSepFt: number | null;
  timeSkewSec: number;
  trend: ConvergenceTrend;
  closingRateKt: number | null;
  severity: AlertSeverity;
  confidence: number;
  dataQuality: ConflictDataQuality;
  message: string;
  midpointLat: number;
  midpointLon: number;
  aircraftALat: number;
  aircraftALon: number;
  aircraftBLat: number;
  aircraftBLon: number;
  detectedAt: number;
}

export interface ConflictEventRecord extends EvaluatedConflictPair {
  id: number;
  status: ConflictStatus;
  lastSeenAt: number;
  acknowledged: boolean;
  acknowledgedAt: number | null;
}

export interface ConflictAnalysisSummary {
  experimental: true;
  disclaimer: string;
  evaluatedAircraft: number;
  excludedAircraft: number;
  skippedAsynchronousPairs: number;
  /** Canonical "icaoA|icaoB" keys where BOTH aircraft were fresh, eligible, and time-aligned */
  evaluatedPairKeys: string[];
  pairs: EvaluatedConflictPair[];
}

export interface ConflictQueryOptions {
  status?: ConflictStatus | undefined;
  severity?: AlertSeverity | undefined;
  acknowledged?: boolean | undefined;
  icao24?: string | undefined;
  limit?: number;
  offset?: number;
}

export interface ConflictListResult {
  data: ConflictEventRecord[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  activeCount: number;
  unacknowledgedCount: number;
}

const EARTH_RADIUS_KM = 6371.0088;
const KM_TO_NM = 1 / 1.852;
const METRES_TO_FEET = 3.28084;
const MS_TO_KNOTS = 1.94384;

function isValidCoord(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

function isInBounds(lat: number, lon: number, bounds?: GeoBounds): boolean {
  if (!bounds) return true;
  return lat >= bounds.south && lat <= bounds.north && lon >= bounds.west && lon <= bounds.east;
}

export function haversineDistanceNm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const r1 = toRad(lat1);
  const r2 = toRad(lat2);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(Math.min(1, Math.max(0, a))), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(EARTH_RADIUS_KM * c * KM_TO_NM * 100) / 100;
}

function getAltitudeFt(ac: AircraftState): number | null {
  if (typeof ac.barometricAltitude === 'number' && Number.isFinite(ac.barometricAltitude)) {
    return Math.round(ac.barometricAltitude * METRES_TO_FEET);
  }
  if (typeof ac.geometricAltitude === 'number' && Number.isFinite(ac.geometricAltitude)) {
    return Math.round(ac.geometricAltitude * METRES_TO_FEET);
  }
  return null;
}

/**
 * Computes instantaneous closing rate (knots) from two aircraft velocity vectors
 * on a local tangent plane. Positive means converging, negative means diverging.
 * Returns null if either aircraft is missing finite speed or heading.
 */
export function estimateProximityTrend(
  a: AircraftState,
  b: AircraftState,
): { trend: ConvergenceTrend; closingRateKt: number | null } {
  if (
    typeof a.velocity !== 'number' ||
    !Number.isFinite(a.velocity) ||
    a.velocity < 0 ||
    typeof b.velocity !== 'number' ||
    !Number.isFinite(b.velocity) ||
    b.velocity < 0 ||
    typeof a.heading !== 'number' ||
    !Number.isFinite(a.heading) ||
    typeof b.heading !== 'number' ||
    !Number.isFinite(b.heading) ||
    !isValidCoord(a.latitude, a.longitude) ||
    !isValidCoord(b.latitude, b.longitude)
  ) {
    return { trend: 'INSUFFICIENT_DATA', closingRateKt: null };
  }

  const midLatRad = (((a.latitude as number) + (b.latitude as number)) / 2) * (Math.PI / 180);
  const dx = ((b.longitude as number) - (a.longitude as number)) * Math.cos(midLatRad) * 60; // NM east
  const dy = ((b.latitude as number) - (a.latitude as number)) * 60; // NM north
  const dist = Math.hypot(dx, dy);

  if (dist < 0.01) {
    return { trend: 'PARALLEL', closingRateKt: 0 };
  }

  const ux = dx / dist;
  const uy = dy / dist;

  // Aviation heading: 0° = North (+y), 90° = East (+x)
  const aSpeedKt = a.velocity * MS_TO_KNOTS;
  const bSpeedKt = b.velocity * MS_TO_KNOTS;
  const aRad = (a.heading * Math.PI) / 180;
  const bRad = (b.heading * Math.PI) / 180;

  const vax = aSpeedKt * Math.sin(aRad);
  const vay = aSpeedKt * Math.cos(aRad);
  const vbx = bSpeedKt * Math.sin(bRad);
  const vby = bSpeedKt * Math.cos(bRad);

  // Relative velocity of A minus B projected along unit vector from A to B
  const closingRateKt = Math.round(((vax - vbx) * ux + (vay - vby) * uy) * 10) / 10;

  if (closingRateKt > 15) return { trend: 'CONVERGING', closingRateKt };
  if (closingRateKt < -15) return { trend: 'DIVERGING', closingRateKt };
  return { trend: 'PARALLEL', closingRateKt };
}

function canonicalPair(a: AircraftState, b: AircraftState): [AircraftState, AircraftState] {
  const ia = a.icao24.trim().toLowerCase();
  const ib = b.icao24.trim().toLowerCase();
  return ia <= ib ? [a, b] : [b, a];
}

function labelAircraft(icao24: string, callsign: string | null): string {
  const icao = icao24.trim().toUpperCase();
  return callsign && callsign.trim() !== '' ? `${callsign.trim()} (${icao})` : icao;
}

/**
 * Evaluates all valid airborne, non-demo, fresh aircraft pairs for proximity
 * and convergence trend. Strictly experimental and non-operational.
 */
export function evaluateAirspaceProximity(
  records: AircraftState[],
  options: {
    config?: Partial<ConflictDetectionConfig>;
    nowSec?: number;
    source?: 'live' | 'cached';
    upstreamStatus?: 'ok' | 'stale' | 'rate_limited' | 'error';
  } = {},
): ConflictAnalysisSummary {
  const cfg: ConflictDetectionConfig = { ...DEFAULT_CONFLICT_CONFIG, ...options.config };
  const disclaimer =
    'Experimental, non-operational proximity analysis derived from ADS-B observations. Not a certified aviation safety or collision-avoidance system.';

  if (
    (options.source !== undefined && options.source !== 'live') ||
    (options.upstreamStatus !== undefined && options.upstreamStatus !== 'ok')
  ) {
    return {
      experimental: true,
      disclaimer,
      evaluatedAircraft: 0,
      excludedAircraft: records.length,
      skippedAsynchronousPairs: 0,
      evaluatedPairKeys: [],
      pairs: [],
    };
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const eligible: AircraftState[] = [];
  let excludedAircraft = 0;

  for (const ac of records) {
    if (
      ac.isDemo ||
      ac.onGround ||
      typeof ac.icao24 !== 'string' ||
      ac.icao24.trim() === '' ||
      !isValidCoord(ac.latitude, ac.longitude) ||
      !isInBounds(ac.latitude as number, ac.longitude as number, cfg.bounds) ||
      typeof ac.lastContact !== 'number' ||
      !Number.isFinite(ac.lastContact) ||
      nowSec - ac.lastContact > cfg.maxObservationAgeSec
    ) {
      excludedAircraft += 1;
      continue;
    }
    eligible.push(ac);
  }

  const pairs: EvaluatedConflictPair[] = [];
  const evaluatedPairKeys: string[] = [];
  let skippedAsynchronousPairs = 0;

  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const [a, b] = canonicalPair(eligible[i]!, eligible[j]!);
      if (a.icao24.trim().toLowerCase() === b.icao24.trim().toLowerCase()) continue;

      const timeSkewSec = Math.abs(a.lastContact - b.lastContact);
      if (timeSkewSec > cfg.maxTimeSkewSec) {
        skippedAsynchronousPairs += 1;
        continue;
      }

      evaluatedPairKeys.push(`${a.icao24.trim().toLowerCase()}|${b.icao24.trim().toLowerCase()}`);

      const horizontalSepNm = haversineDistanceNm(
        a.latitude as number,
        a.longitude as number,
        b.latitude as number,
        b.longitude as number,
      );

      if (horizontalSepNm > cfg.horizontalThresholdNm) continue;

      const altA = getAltitudeFt(a);
      const altB = getAltitudeFt(b);
      const verticalSepFt = altA !== null && altB !== null ? Math.abs(altA - altB) : null;

      if (verticalSepFt !== null && verticalSepFt > cfg.verticalThresholdFt) {
        continue;
      }

      const { trend, closingRateKt } = estimateProximityTrend(a, b);

      // Data quality based on altitude availability, velocity availability, and timestamp alignment
      const hasBothAlt = verticalSepFt !== null;
      const hasTrend = trend !== 'INSUFFICIENT_DATA';
      let dataQuality: ConflictDataQuality = 'LOW';
      if (hasBothAlt && hasTrend && timeSkewSec <= 10) dataQuality = 'HIGH';
      else if (hasBothAlt && timeSkewSec <= 20) dataQuality = 'MEDIUM';

      // Experimental severity classification
      let severity: AlertSeverity = 'INFO';
      if (
        horizontalSepNm <= cfg.horizontalThresholdNm * 0.4 &&
        (verticalSepFt === null || verticalSepFt <= 1000) &&
        trend === 'CONVERGING'
      ) {
        severity = 'CRITICAL';
      } else if (
        horizontalSepNm <= cfg.horizontalThresholdNm * 0.65 ||
        trend === 'CONVERGING'
      ) {
        severity = 'WARNING';
      }

      const qualityWeight = dataQuality === 'HIGH' ? 0.92 : dataQuality === 'MEDIUM' ? 0.72 : 0.5;
      const skewPenalty = Math.min(0.2, (timeSkewSec / cfg.maxTimeSkewSec) * 0.2);
      const confidence = Math.round(Math.max(0.25, qualityWeight - skewPenalty) * 100) / 100;

      const labelA = labelAircraft(a.icao24, a.callsign);
      const labelB = labelAircraft(b.icao24, b.callsign);
      const vertText = verticalSepFt !== null ? `${verticalSepFt.toLocaleString('en-US')} ft` : 'unknown vert.';
      const trendText =
        trend === 'CONVERGING' && closingRateKt !== null
          ? `converging (~${closingRateKt} kt)`
          : trend.toLowerCase().replace('_', ' ');

      pairs.push({
        aircraftAIcao24: a.icao24.trim().toLowerCase(),
        aircraftACallsign: a.callsign ? a.callsign.trim() : null,
        aircraftBIcao24: b.icao24.trim().toLowerCase(),
        aircraftBCallsign: b.callsign ? b.callsign.trim() : null,
        horizontalSepNm,
        verticalSepFt,
        timeSkewSec: Math.round(timeSkewSec * 10) / 10,
        trend,
        closingRateKt,
        severity,
        confidence,
        dataQuality,
        message: `[EXPERIMENTAL] ${labelA} & ${labelB}: ${horizontalSepNm} NM horiz, ${vertText} (${trendText}, Δt=${Math.round(timeSkewSec)}s)`,
        midpointLat: ((a.latitude as number) + (b.latitude as number)) / 2,
        midpointLon: ((a.longitude as number) + (b.longitude as number)) / 2,
        aircraftALat: a.latitude as number,
        aircraftALon: a.longitude as number,
        aircraftBLat: b.latitude as number,
        aircraftBLon: b.longitude as number,
        detectedAt: Math.max(a.lastContact, b.lastContact) * 1000,
      });
    }
  }

  pairs.sort((x, y) => x.horizontalSepNm - y.horizontalSepNm);

  return {
    experimental: true,
    disclaimer,
    evaluatedAircraft: eligible.length,
    excludedAircraft,
    skippedAsynchronousPairs,
    evaluatedPairKeys,
    pairs,
  };
}

/**
 * Persists detected conflict pairs transactionally, deduplicating active pairs,
 * resolving pairs that are no longer within threshold, and emitting a single
 * PROXIMITY_CONFLICT alert per newly detected event.
 */
export function persistConflictEvents(
  summary: ConflictAnalysisSummary,
  options: { nowMs?: number; alertCooldownMs?: number } = {},
): { created: number; updated: number; resolved: number; alertsCreated: number } {
  const db = getDatabase();
  const nowMs = options.nowMs ?? Date.now();
  const cooldownMs = options.alertCooldownMs ?? DEFAULT_CONFLICT_CONFIG.alertCooldownMs;

  const findActiveStmt = db.prepare(
    `SELECT id, severity, acknowledged, acknowledged_at
     FROM conflict_events
     WHERE aircraft_a_icao24 = ? AND aircraft_b_icao24 = ? AND status = 'ACTIVE'
     LIMIT 1`,
  );

  const insertEventStmt = db.prepare(
    `INSERT INTO conflict_events (
       aircraft_a_icao24, aircraft_a_callsign, aircraft_b_icao24, aircraft_b_callsign,
       horizontal_sep_nm, vertical_sep_ft, time_skew_sec, trend, closing_rate_kt,
       severity, confidence, data_quality, status, message,
       midpoint_lat, midpoint_lon, aircraft_a_lat, aircraft_a_lon, aircraft_b_lat, aircraft_b_lon,
       detected_at, last_seen_at, acknowledged, acknowledged_at
     ) VALUES (
       @aircraft_a_icao24, @aircraft_a_callsign, @aircraft_b_icao24, @aircraft_b_callsign,
       @horizontal_sep_nm, @vertical_sep_ft, @time_skew_sec, @trend, @closing_rate_kt,
       @severity, @confidence, @data_quality, 'ACTIVE', @message,
       @midpoint_lat, @midpoint_lon, @aircraft_a_lat, @aircraft_a_lon, @aircraft_b_lat, @aircraft_b_lon,
       @detected_at, @last_seen_at, 0, NULL
     )`,
  );

  const updateEventStmt = db.prepare(
    `UPDATE conflict_events
     SET aircraft_a_callsign = COALESCE(@aircraft_a_callsign, aircraft_a_callsign),
         aircraft_b_callsign = COALESCE(@aircraft_b_callsign, aircraft_b_callsign),
         horizontal_sep_nm = @horizontal_sep_nm,
         vertical_sep_ft = @vertical_sep_ft,
         time_skew_sec = @time_skew_sec,
         trend = @trend,
         closing_rate_kt = @closing_rate_kt,
         severity = @severity,
         confidence = @confidence,
         data_quality = @data_quality,
         message = @message,
         midpoint_lat = @midpoint_lat,
         midpoint_lon = @midpoint_lon,
         aircraft_a_lat = @aircraft_a_lat,
         aircraft_a_lon = @aircraft_a_lon,
         aircraft_b_lat = @aircraft_b_lat,
         aircraft_b_lon = @aircraft_b_lon,
         last_seen_at = @last_seen_at
     WHERE id = @id`,
  );

  const listActiveStmt = db.prepare(
    `SELECT id, aircraft_a_icao24, aircraft_b_icao24 FROM conflict_events WHERE status = 'ACTIVE'`,
  );

  const resolveStmt = db.prepare(
    `UPDATE conflict_events SET status = 'RESOLVED' WHERE id = ?`,
  );

  const recentAlertCheckStmt = db.prepare(
    `SELECT id FROM alerts
     WHERE aircraft_icao24 = ? AND type = 'PROXIMITY_CONFLICT' AND occurred_at >= ?
     LIMIT 1`,
  );

  const insertAlertStmt = db.prepare(
    `INSERT INTO alerts (
       aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
       message, latitude, longitude, observed_value, threshold_value, unit,
       occurred_at, acknowledged, acknowledged_at
     ) VALUES (?, ?, NULL, NULL, NULL, 'PROXIMITY_CONFLICT', ?, ?, ?, ?, NULL, NULL, NULL, ?, 0, NULL)`,
  );

  const tx = db.transaction(() => {
    let created = 0;
    let updated = 0;
    let resolved = 0;
    let alertsCreated = 0;
    const activePairKeys = new Set<string>();

    for (const p of summary.pairs) {
      const key = `${p.aircraftAIcao24}|${p.aircraftBIcao24}`;
      activePairKeys.add(key);

      const existing = findActiveStmt.get(p.aircraftAIcao24, p.aircraftBIcao24) as
        | { id: number }
        | undefined;

      if (existing) {
        updateEventStmt.run({
          id: existing.id,
          aircraft_a_callsign: p.aircraftACallsign,
          aircraft_b_callsign: p.aircraftBCallsign,
          horizontal_sep_nm: p.horizontalSepNm,
          vertical_sep_ft: p.verticalSepFt,
          time_skew_sec: p.timeSkewSec,
          trend: p.trend,
          closing_rate_kt: p.closingRateKt,
          severity: p.severity,
          confidence: p.confidence,
          data_quality: p.dataQuality,
          message: p.message,
          midpoint_lat: p.midpointLat,
          midpoint_lon: p.midpointLon,
          aircraft_a_lat: p.aircraftALat,
          aircraft_a_lon: p.aircraftALon,
          aircraft_b_lat: p.aircraftBLat,
          aircraft_b_lon: p.aircraftBLon,
          last_seen_at: nowMs,
        });
        updated += 1;
      } else {
        insertEventStmt.run({
          aircraft_a_icao24: p.aircraftAIcao24,
          aircraft_a_callsign: p.aircraftACallsign,
          aircraft_b_icao24: p.aircraftBIcao24,
          aircraft_b_callsign: p.aircraftBCallsign,
          horizontal_sep_nm: p.horizontalSepNm,
          vertical_sep_ft: p.verticalSepFt,
          time_skew_sec: p.timeSkewSec,
          trend: p.trend,
          closing_rate_kt: p.closingRateKt,
          severity: p.severity,
          confidence: p.confidence,
          data_quality: p.dataQuality,
          message: p.message,
          midpoint_lat: p.midpointLat,
          midpoint_lon: p.midpointLon,
          aircraft_a_lat: p.aircraftALat,
          aircraft_a_lon: p.aircraftALon,
          aircraft_b_lat: p.aircraftBLat,
          aircraft_b_lon: p.aircraftBLon,
          detected_at: p.detectedAt,
          last_seen_at: nowMs,
        });
        created += 1;

        const hasRecent = recentAlertCheckStmt.get(
          p.aircraftAIcao24,
          p.detectedAt - cooldownMs,
        );
        if (!hasRecent) {
          insertAlertStmt.run(
            p.aircraftAIcao24,
            p.aircraftACallsign,
            p.severity,
            p.message,
            p.midpointLat,
            p.midpointLon,
            p.detectedAt,
          );
          alertsCreated += 1;
        }
      }
    }

    // Only resolve previously active pairs when BOTH aircraft were freshly observed,
    // eligible, and timestamp-aligned in this batch — missing, stale, or asynchronous
    // observations must never falsely resolve an active conflict.
    const evaluatedKeySet = new Set(summary.evaluatedPairKeys);
    if (evaluatedKeySet.size > 0) {
      const currentActives = listActiveStmt.all() as Array<{
        id: number;
        aircraft_a_icao24: string;
        aircraft_b_icao24: string;
      }>;
      for (const row of currentActives) {
        const key = `${row.aircraft_a_icao24}|${row.aircraft_b_icao24}`;
        if (evaluatedKeySet.has(key) && !activePairKeys.has(key)) {
          resolveStmt.run(row.id);
          resolved += 1;
        }
      }
    }

    return { created, updated, resolved, alertsCreated };
  });

  return tx();
}

interface RawConflictRow {
  id: number;
  aircraft_a_icao24: string;
  aircraft_a_callsign: string | null;
  aircraft_b_icao24: string;
  aircraft_b_callsign: string | null;
  horizontal_sep_nm: number;
  vertical_sep_ft: number | null;
  time_skew_sec: number;
  trend: ConvergenceTrend;
  closing_rate_kt: number | null;
  severity: AlertSeverity;
  confidence: number;
  data_quality: ConflictDataQuality;
  status: ConflictStatus;
  message: string;
  midpoint_lat: number;
  midpoint_lon: number;
  aircraft_a_lat: number;
  aircraft_a_lon: number;
  aircraft_b_lat: number;
  aircraft_b_lon: number;
  detected_at: number;
  last_seen_at: number;
  acknowledged: number;
  acknowledged_at: number | null;
}

function mapConflictRow(row: RawConflictRow): ConflictEventRecord {
  return {
    id: row.id,
    aircraftAIcao24: row.aircraft_a_icao24,
    aircraftACallsign: row.aircraft_a_callsign,
    aircraftBIcao24: row.aircraft_b_icao24,
    aircraftBCallsign: row.aircraft_b_callsign,
    horizontalSepNm: row.horizontal_sep_nm,
    verticalSepFt: row.vertical_sep_ft,
    timeSkewSec: row.time_skew_sec,
    trend: row.trend,
    closingRateKt: row.closing_rate_kt,
    severity: row.severity,
    confidence: row.confidence,
    dataQuality: row.data_quality,
    status: row.status,
    message: row.message,
    midpointLat: row.midpoint_lat,
    midpointLon: row.midpoint_lon,
    aircraftALat: row.aircraft_a_lat,
    aircraftALon: row.aircraft_a_lon,
    aircraftBLat: row.aircraft_b_lat,
    aircraftBLon: row.aircraft_b_lon,
    detectedAt: row.detected_at,
    lastSeenAt: row.last_seen_at,
    acknowledged: Boolean(row.acknowledged),
    acknowledgedAt: row.acknowledged_at,
  };
}

export function queryConflictEvents(options: ConflictQueryOptions = {}): ConflictListResult {
  const db = getDatabase();
  const limit = Math.min(Math.max(1, options.limit ?? 50), 200);
  const offset = Math.max(0, options.offset ?? 0);

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (options.status) {
    conditions.push('status = ?');
    params.push(options.status);
  }
  if (options.severity) {
    conditions.push('severity = ?');
    params.push(options.severity);
  }
  if (options.acknowledged !== undefined) {
    conditions.push('acknowledged = ?');
    params.push(options.acknowledged ? 1 : 0);
  }
  if (options.icao24 && options.icao24.trim() !== '') {
    const norm = options.icao24.trim().toLowerCase();
    conditions.push('(aircraft_a_icao24 = ? OR aircraft_b_icao24 = ?)');
    params.push(norm, norm);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM conflict_events ${whereClause}`)
    .get(...params) as { total: number } | undefined;
  const total = totalRow?.total ?? 0;

  const rows = db
    .prepare(
      `SELECT * FROM conflict_events
       ${whereClause}
       ORDER BY
         CASE status WHEN 'ACTIVE' THEN 1 ELSE 0 END DESC,
         CASE severity WHEN 'CRITICAL' THEN 3 WHEN 'WARNING' THEN 2 ELSE 1 END DESC,
         horizontal_sep_nm ASC,
         last_seen_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as RawConflictRow[];

  const activeCount = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM conflict_events WHERE status = 'ACTIVE'`).get() as {
      cnt: number;
    }
  ).cnt;
  const unacknowledgedCount = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM conflict_events WHERE acknowledged = 0`).get() as {
      cnt: number;
    }
  ).cnt;

  return {
    data: rows.map(mapConflictRow),
    total,
    limit,
    offset,
    hasMore: offset + rows.length < total,
    activeCount,
    unacknowledgedCount,
  };
}

export function acknowledgeConflictEvent(
  id: number,
  nowMs: number = Date.now(),
): ConflictEventRecord | null {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM conflict_events WHERE id = ?').get(id) as
    | RawConflictRow
    | undefined;
  if (!existing) return null;
  if (existing.acknowledged) return mapConflictRow(existing);

  db.prepare(
    `UPDATE conflict_events SET acknowledged = 1, acknowledged_at = ? WHERE id = ?`,
  ).run(nowMs, id);

  const updated = db.prepare('SELECT * FROM conflict_events WHERE id = ?').get(id) as RawConflictRow;
  return mapConflictRow(updated);
}
