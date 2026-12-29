import {
  getDatabase,
  getAircraftHistory,
  type AlertRecord,
  type AlertSeverity,
  type AlertType,
  type AlertUnit,
  type HistoricalPosition,
} from './db.js';

export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'DISMISSED';

export const INCIDENT_STATUSES: readonly IncidentStatus[] = [
  'OPEN',
  'INVESTIGATING',
  'RESOLVED',
  'DISMISSED',
] as const;

export const DEFAULT_INCIDENT_WINDOW_MS = 30 * 60 * 1000;

export interface IncidentRecord {
  id: number;
  aircraftIcao24: string;
  callsign: string | null;
  zoneId: string | null;
  zoneName: string | null;
  title: string;
  severity: AlertSeverity;
  status: IncidentStatus;
  alertCount: number;
  firstAlertAt: number;
  lastAlertAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface IncidentDetail extends IncidentRecord {
  alerts: AlertRecord[];
  history: HistoricalPosition[];
}

export interface IncidentQueryOptions {
  search?: string | undefined;
  status?: IncidentStatus | undefined;
  severity?: AlertSeverity | undefined;
  limit?: number;
  offset?: number;
}

export interface IncidentListResult {
  data: IncidentRecord[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  counts: {
    open: number;
    investigating: number;
    resolved: number;
    dismissed: number;
  };
}

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  INFO: 1,
  WARNING: 2,
  CRITICAL: 3,
};

function higherSeverity(a: AlertSeverity, b: AlertSeverity): AlertSeverity {
  return SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a;
}

interface RawIncidentRow {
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
}

interface RawAlertRow {
  id: number;
  aircraft_icao24: string;
  callsign: string | null;
  zone_id: string | null;
  zone_name: string | null;
  rule_id: string | null;
  type: AlertType;
  severity: AlertSeverity;
  message: string;
  latitude: number;
  longitude: number;
  observed_value: number | null;
  threshold_value: number | null;
  unit: AlertUnit | null;
  occurred_at: number;
  acknowledged: number;
  acknowledged_at: number | null;
}

function mapIncidentRow(row: RawIncidentRow): IncidentRecord {
  return {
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
  };
}

function mapAlertRow(row: RawAlertRow): AlertRecord {
  return {
    id: row.id,
    aircraftIcao24: row.aircraft_icao24,
    callsign: row.callsign,
    zoneId: row.zone_id,
    zoneName: row.zone_name,
    ruleId: row.rule_id,
    type: row.type,
    severity: row.severity,
    message: row.message,
    latitude: row.latitude,
    longitude: row.longitude,
    observedValue: row.observed_value,
    thresholdValue: row.threshold_value,
    unit: row.unit,
    occurredAt: row.occurred_at,
    acknowledged: Boolean(row.acknowledged),
    acknowledgedAt: row.acknowledged_at,
  };
}

function buildIncidentTitle(
  icao24: string,
  callsign: string | null,
  zoneName: string | null,
  firstType: AlertType,
): string {
  const icaoLabel = icao24.toUpperCase();
  const aircraftLabel = callsign ? `${callsign} (${icaoLabel})` : icaoLabel;
  if (zoneName) {
    return `${aircraftLabel} activity in ${zoneName}`;
  }
  return `${aircraftLabel} — ${firstType.replace(/_/g, ' ')}`;
}

/**
 * Transactionally groups any alerts not yet linked to an incident by
 * (aircraft_icao24, zone_id, timeWindow) into active (OPEN/INVESTIGATING) incidents.
 *
 * Guarantees:
 * - Preserves all existing `alerts` and acknowledgement history untouched.
 * - Never duplicates an alert across incidents (`incident_alerts.alert_id UNIQUE`).
 * - Never re-attaches new alerts to RESOLVED or DISMISSED incidents.
 * - Escalates severity when a higher-severity alert joins an existing incident.
 */
export function syncAlertsToIncidents(
  windowMs: number = DEFAULT_INCIDENT_WINDOW_MS,
  now: number = Date.now(),
): { grouped: number; created: number; attached: number } {
  const db = getDatabase();

  const unlinkedAlerts = db
    .prepare(
      `SELECT a.id, a.aircraft_icao24, a.callsign, a.zone_id, a.zone_name,
              a.rule_id, a.type, a.severity, a.message, a.latitude, a.longitude,
              a.observed_value, a.threshold_value, a.unit, a.occurred_at,
              a.acknowledged, a.acknowledged_at
       FROM alerts a
       LEFT JOIN incident_alerts ia ON ia.alert_id = a.id
       WHERE ia.alert_id IS NULL
       ORDER BY a.occurred_at ASC, a.id ASC`,
    )
    .all() as RawAlertRow[];

  if (unlinkedAlerts.length === 0) {
    return { grouped: 0, created: 0, attached: 0 };
  }

  const findActiveStmt = db.prepare(
    `SELECT *
     FROM incidents
     WHERE aircraft_icao24 = ?
       AND (
         (? IS NULL AND zone_id IS NULL)
         OR zone_id = ?
       )
       AND status IN ('OPEN', 'INVESTIGATING')
       AND ABS(last_alert_at - ?) <= ?
     ORDER BY last_alert_at DESC, id DESC
     LIMIT 1`,
  );

  const insertIncidentStmt = db.prepare(
    `INSERT INTO incidents (
       aircraft_icao24, callsign, zone_id, zone_name, title, severity, status,
       alert_count, first_alert_at, last_alert_at, created_at, updated_at
     ) VALUES (
       @aircraft_icao24, @callsign, @zone_id, @zone_name, @title, @severity, 'OPEN',
       1, @occurred_at, @occurred_at, @now, @now
     )`,
  );

  const updateIncidentStmt = db.prepare(
    `UPDATE incidents
     SET callsign = COALESCE(@callsign, callsign),
         zone_name = COALESCE(@zone_name, zone_name),
         severity = @severity,
         alert_count = alert_count + 1,
         first_alert_at = MIN(first_alert_at, @occurred_at),
         last_alert_at = MAX(last_alert_at, @occurred_at),
         updated_at = @now
     WHERE id = @id`,
  );

  const linkStmt = db.prepare(
    `INSERT OR IGNORE INTO incident_alerts (incident_id, alert_id) VALUES (?, ?)`,
  );

  const tx = db.transaction(() => {
    let created = 0;
    let attached = 0;

    for (const alert of unlinkedAlerts) {
      const icao = alert.aircraft_icao24.trim().toLowerCase();
      const existing = findActiveStmt.get(
        icao,
        alert.zone_id,
        alert.zone_id,
        alert.occurred_at,
        windowMs,
      ) as RawIncidentRow | undefined;

      if (existing) {
        const linkRes = linkStmt.run(existing.id, alert.id);
        if (linkRes.changes > 0) {
          updateIncidentStmt.run({
            id: existing.id,
            callsign: alert.callsign,
            zone_name: alert.zone_name,
            severity: higherSeverity(existing.severity, alert.severity),
            occurred_at: alert.occurred_at,
            now,
          });
          attached += 1;
        }
      } else {
        const title = buildIncidentTitle(icao, alert.callsign, alert.zone_name, alert.type);
        const res = insertIncidentStmt.run({
          aircraft_icao24: icao,
          callsign: alert.callsign,
          zone_id: alert.zone_id,
          zone_name: alert.zone_name,
          title,
          severity: alert.severity,
          occurred_at: alert.occurred_at,
          now,
        });
        const incidentId = Number(res.lastInsertRowid);
        linkStmt.run(incidentId, alert.id);
        created += 1;
      }
    }

    return { grouped: created + attached, created, attached };
  });

  return tx();
}

export function queryIncidents(options: IncidentQueryOptions = {}): IncidentListResult {
  // Always ensure newly persisted alerts are grouped before listing
  syncAlertsToIncidents();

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
  if (options.search && options.search.trim() !== '') {
    const pattern = `%${options.search.trim().toLowerCase()}%`;
    conditions.push(
      '(LOWER(aircraft_icao24) LIKE ? OR LOWER(COALESCE(callsign, \'\')) LIKE ? OR LOWER(title) LIKE ? OR LOWER(COALESCE(zone_name, \'\')) LIKE ?)',
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM incidents ${whereClause}`)
    .get(...params) as { total: number } | undefined;
  const total = totalRow?.total ?? 0;

  const rows = db
    .prepare(
      `SELECT *
       FROM incidents
       ${whereClause}
       ORDER BY
         CASE severity
           WHEN 'CRITICAL' THEN 3
           WHEN 'WARNING' THEN 2
           ELSE 1
         END DESC,
         last_alert_at DESC,
         id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as RawIncidentRow[];

  const statusRows = db
    .prepare(`SELECT status, COUNT(*) AS cnt FROM incidents GROUP BY status`)
    .all() as Array<{ status: IncidentStatus; cnt: number }>;

  const counts = { open: 0, investigating: 0, resolved: 0, dismissed: 0 };
  for (const r of statusRows) {
    if (r.status === 'OPEN') counts.open = r.cnt;
    else if (r.status === 'INVESTIGATING') counts.investigating = r.cnt;
    else if (r.status === 'RESOLVED') counts.resolved = r.cnt;
    else if (r.status === 'DISMISSED') counts.dismissed = r.cnt;
  }

  return {
    data: rows.map(mapIncidentRow),
    total,
    limit,
    offset,
    hasMore: offset + rows.length < total,
    counts,
  };
}

export function getIncidentDetail(id: number): IncidentDetail | null {
  syncAlertsToIncidents();
  const db = getDatabase();

  const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as
    | RawIncidentRow
    | undefined;
  if (!row) return null;

  const alertRows = db
    .prepare(
      `SELECT a.id, a.aircraft_icao24, a.callsign, a.zone_id, a.zone_name,
              a.rule_id, a.type, a.severity, a.message, a.latitude, a.longitude,
              a.observed_value, a.threshold_value, a.unit, a.occurred_at,
              a.acknowledged, a.acknowledged_at
       FROM incident_alerts ia
       JOIN alerts a ON a.id = ia.alert_id
       WHERE ia.incident_id = ?
       ORDER BY a.occurred_at ASC, a.id ASC`,
    )
    .all(id) as RawAlertRow[];

  const incident = mapIncidentRow(row);
  // Fetch flight history relevant to this aircraft (up to 24h)
  const history = getAircraftHistory(incident.aircraftIcao24, {
    windowSeconds: 0,
    limit: 200,
  });

  return {
    ...incident,
    alerts: alertRows.map(mapAlertRow),
    history,
  };
}

export function updateIncidentStatus(
  id: number,
  status: IncidentStatus,
  now: number = Date.now(),
): IncidentRecord | null {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as
    | RawIncidentRow
    | undefined;
  if (!existing) return null;

  db.prepare('UPDATE incidents SET status = ?, updated_at = ? WHERE id = ?').run(
    status,
    now,
    id,
  );

  const updated = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as RawIncidentRow;
  return mapIncidentRow(updated);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatIncidentsCsv(incidents: IncidentRecord[]): string {
  const header = [
    'id',
    'title',
    'aircraftIcao24',
    'callsign',
    'zoneName',
    'severity',
    'status',
    'alertCount',
    'firstAlertAt',
    'lastAlertAt',
  ].join(',');

  const lines = incidents.map((inc) =>
    [
      inc.id,
      inc.title,
      inc.aircraftIcao24,
      inc.callsign ?? '',
      inc.zoneName ?? '',
      inc.severity,
      inc.status,
      inc.alertCount,
      new Date(inc.firstAlertAt).toISOString(),
      new Date(inc.lastAlertAt).toISOString(),
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header, ...lines].join('\n');
}
