import {
  getDatabase,
  type AlertSeverity,
  type AlertType,
  type HistoricalPosition,
} from './db.js';
import {
  detectFlightPatterns,
  type PatternAnalysisResult,
} from './patternIntelligence.js';
import type { IncidentRecord, IncidentStatus } from './incidents.js';

export interface ReplayAircraftSummary {
  icao24: string;
  callsign: string | null;
  positionCount: number;
  firstTimestamp: number;
  lastTimestamp: number;
}

export interface ObservationGap {
  afterIndex: number;
  fromTimestamp: number;
  toTimestamp: number;
  durationSec: number;
}

export type ReplayEventKind = 'ALERT' | 'PATTERN' | 'INCIDENT';

export interface ReplayTimelineEvent {
  id: string;
  kind: ReplayEventKind;
  type: string;
  severity: AlertSeverity;
  timestamp: number; // Unix seconds (aligned with HistoricalPosition.timestamp)
  title: string;
  detail: string;
  zoneName?: string | null;
  incidentId?: number | null;
}

export interface ReplayQueryOptions {
  windowSeconds?: number;
  limit?: number;
  offset?: number;
  gapThresholdSec?: number;
}

export interface ReplayResult {
  icao24: string;
  callsign: string | null;
  windowSeconds: number;
  gapThresholdSec: number;
  positions: HistoricalPosition[];
  gaps: ObservationGap[];
  events: ReplayTimelineEvent[];
  incidents: IncidentRecord[];
  patternAnalysis: PatternAnalysisResult;
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
  };
}

/**
 * Lists distinct aircraft with recorded historical positions in SQLite.
 * Read-only; never fabricates aircraft records.
 */
export function listReplayAircraft(limit = 100): ReplayAircraftSummary[] {
  const db = getDatabase();
  const capped = Math.min(Math.max(1, limit), 500);

  const rows = db
    .prepare(
      `SELECT
         icao24,
         MAX(callsign) AS callsign,
         COUNT(*) AS position_count,
         MIN(last_contact) AS first_ts,
         MAX(last_contact) AS last_ts
       FROM aircraft_positions
       GROUP BY icao24
       ORDER BY last_ts DESC
       LIMIT ?`,
    )
    .all(capped) as Array<{
    icao24: string;
    callsign: string | null;
    position_count: number;
    first_ts: number;
    last_ts: number;
  }>;

  return rows.map((r) => ({
    icao24: r.icao24,
    callsign: r.callsign,
    positionCount: r.position_count,
    firstTimestamp: r.first_ts,
    lastTimestamp: r.last_ts,
  }));
}

/**
 * Returns chronological historical observations, explicit observation gaps,
 * correlated alerts/patterns/incidents timeline, and pattern analysis for an aircraft.
 *
 * Strictly read-only: never interpolates or fabricates positions across gaps.
 */
export function getReplayData(
  icao24: string,
  options: ReplayQueryOptions = {},
): ReplayResult {
  const db = getDatabase();
  const normalizedIcao = icao24.trim().toLowerCase();
  const windowSeconds = options.windowSeconds ?? 3600;
  const limit = Math.min(Math.max(1, options.limit ?? 500), 2000);
  const offset = Math.max(0, options.offset ?? 0);
  const gapThresholdSec = Math.min(Math.max(30, options.gapThresholdSec ?? 300), 86400);

  const whereParts = ['(icao24 = ? OR LOWER(callsign) = ?)'];
  const params: Array<string | number> = [normalizedIcao, normalizedIcao];

  let minRecordedAtMs: number | null = null;
  if (windowSeconds > 0) {
    minRecordedAtMs = Date.now() - windowSeconds * 1000;
    whereParts.push('recorded_at >= ?');
    params.push(minRecordedAtMs);
  }

  const whereClause = whereParts.join(' AND ');

  const countRow = db
    .prepare(`SELECT COUNT(*) AS total FROM aircraft_positions WHERE ${whereClause}`)
    .get(...params) as { total: number } | undefined;
  const total = countRow?.total ?? 0;

  const rawRows = db
    .prepare(
      `SELECT
         icao24,
         callsign,
         origin_country,
         longitude,
         latitude,
         barometric_altitude,
         geometric_altitude,
         on_ground,
         velocity,
         heading,
         vertical_rate,
         last_contact,
         recorded_at
       FROM aircraft_positions
       WHERE ${whereClause}
       ORDER BY last_contact ASC, recorded_at ASC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Array<{
    icao24: string;
    callsign: string | null;
    origin_country: string | null;
    longitude: number;
    latitude: number;
    barometric_altitude: number | null;
    geometric_altitude: number | null;
    on_ground: number;
    velocity: number | null;
    heading: number | null;
    vertical_rate: number | null;
    last_contact: number;
    recorded_at: number;
  }>;

  const resolvedIcao = rawRows[0]?.icao24 ?? normalizedIcao;
  const latestCallsign =
    [...rawRows].reverse().find((r) => r.callsign && r.callsign.trim() !== '')?.callsign ?? null;

  const positions: HistoricalPosition[] = rawRows.map((row) => {
    let altitude: number | null = null;
    let altitudeType: 'BARO' | 'GEO' | null = null;
    if (row.barometric_altitude !== null) {
      altitude = row.barometric_altitude;
      altitudeType = 'BARO';
    } else if (row.geometric_altitude !== null) {
      altitude = row.geometric_altitude;
      altitudeType = 'GEO';
    }

    return {
      timestamp: row.last_contact,
      recordedAt: row.recorded_at,
      latitude: row.latitude,
      longitude: row.longitude,
      altitude,
      barometricAltitude: row.barometric_altitude,
      geometricAltitude: row.geometric_altitude,
      altitudeType,
      heading: row.heading,
      velocity: row.velocity,
      verticalRate: row.vertical_rate,
      onGround: Boolean(row.on_ground),
      callsign: row.callsign,
      originCountry: row.origin_country,
    };
  });

  // Identify explicit gaps without interpolating across them
  const gaps: ObservationGap[] = [];
  for (let i = 1; i < positions.length; i++) {
    const dt = positions[i]!.timestamp - positions[i - 1]!.timestamp;
    if (dt > gapThresholdSec) {
      gaps.push({
        afterIndex: i - 1,
        fromTimestamp: positions[i - 1]!.timestamp,
        toTimestamp: positions[i]!.timestamp,
        durationSec: dt,
      });
    }
  }

  // Pattern intelligence on the returned chronological track
  const patternAnalysis = detectFlightPatterns(positions);

  // Build unified event timeline (alerts + detected patterns + incidents)
  const events: ReplayTimelineEvent[] = [];

  const alertRows = db
    .prepare(
      `SELECT id, type, severity, message, zone_name, occurred_at
       FROM alerts
       WHERE aircraft_icao24 = ?
       ${minRecordedAtMs !== null ? 'AND occurred_at >= ?' : ''}
       ORDER BY occurred_at ASC, id ASC
       LIMIT 200`,
    )
    .all(...(minRecordedAtMs !== null ? [resolvedIcao, minRecordedAtMs] : [resolvedIcao])) as Array<{
    id: number;
    type: AlertType;
    severity: AlertSeverity;
    message: string;
    zone_name: string | null;
    occurred_at: number;
  }>;

  for (const a of alertRows) {
    events.push({
      id: `alert-${a.id}`,
      kind: 'ALERT',
      type: a.type,
      severity: a.severity,
      timestamp: Math.round(a.occurred_at / 1000),
      title: a.type.replace(/_/g, ' '),
      detail: a.message,
      zoneName: a.zone_name,
    });
  }

  for (const p of patternAnalysis.patterns) {
    events.push({
      id: `pattern-${p.type}-${p.detectedAt}`,
      kind: 'PATTERN',
      type: p.type,
      severity: p.severity,
      timestamp: Math.round(p.detectedAt / 1000),
      title: p.summary,
      detail: `${p.explanation} (${p.confidenceLabel} confidence, ${Math.round(p.confidence * 100)}%)`,
    });
  }

  const incidentRows = db
    .prepare(
      `SELECT *
       FROM incidents
       WHERE aircraft_icao24 = ?
       ${minRecordedAtMs !== null ? 'AND last_alert_at >= ?' : ''}
       ORDER BY last_alert_at ASC, id ASC
       LIMIT 50`,
    )
    .all(...(minRecordedAtMs !== null ? [resolvedIcao, minRecordedAtMs] : [resolvedIcao])) as Array<{
    id: number;
    aircraft_icao24: string;
    callsign: string | null;
    zone_id: string | null;
    zone_name: string | null;
    title: string;
    severity: AlertSeverity;
    status: IncidentStatus;
    alert_count: number;
    first_alert_at: number;
    last_alert_at: number;
    created_at: number;
    updated_at: number;
  }>;

  const incidents: IncidentRecord[] = incidentRows.map((row) => ({
    id: row.id,
    aircraftIcao24: row.aircraft_icao24,
    callsign: row.callsign,
    zoneId: row.zone_id,
    zoneName: row.zone_name,
    title: row.title,
    severity: row.severity,
    status: row.status,
    alertCount: row.alert_count,
    firstAlertAt: row.first_alert_at,
    lastAlertAt: row.last_alert_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  for (const inc of incidents) {
    events.push({
      id: `incident-${inc.id}`,
      kind: 'INCIDENT',
      type: inc.status,
      severity: inc.severity,
      timestamp: Math.round(inc.firstAlertAt / 1000),
      title: `Incident #${inc.id}: ${inc.title}`,
      detail: `${inc.alertCount} grouped alert${inc.alertCount === 1 ? '' : 's'} · Status: ${inc.status}`,
      zoneName: inc.zoneName,
      incidentId: inc.id,
    });
  }

  events.sort((a, b) => a.timestamp - b.timestamp);

  return {
    icao24: resolvedIcao,
    callsign: latestCallsign,
    windowSeconds,
    gapThresholdSec,
    positions,
    gaps,
    events,
    incidents,
    patternAnalysis,
    pagination: {
      limit,
      offset,
      total,
      hasMore: offset + positions.length < total,
    },
  };
}
