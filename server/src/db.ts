import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import type { AircraftState } from './types.js';

// ────────────────────────────────────────────────────────────
// Analytics types
// ────────────────────────────────────────────────────────────

export interface HeatmapPoint {
  lat: number;
  lon: number;
}

export interface BandCount {
  label: string;
  count: number;
}

export interface TimeBucket {
  /** Unix seconds – start of the bucket */
  t: number;
  count: number;
}

export interface AnalyticsResult {
  windowSeconds: number;
  distinctAircraft: number;
  totalObservations: number;
  heatmapPoints: HeatmapPoint[];
  altitudeBands: BandCount[];
  speedBands: BandCount[];
  timeBuckets: TimeBucket[];
}

export interface HistoricalPosition {
  timestamp: number;
  recordedAt: number;
  latitude: number;
  longitude: number;
  altitude: number | null;
  barometricAltitude: number | null;
  geometricAltitude: number | null;
  altitudeType: 'BARO' | 'GEO' | null;
  heading: number | null;
  velocity: number | null;
  verticalRate: number | null;
  onGround: boolean;
  callsign: string | null;
  originCountry: string | null;
}

export interface HistoryQueryOptions {
  windowSeconds?: number;
  limit?: number;
}

// ────────────────────────────────────────────────────────────
// Monitoring zones & persistent alert types
// ────────────────────────────────────────────────────────────

export type ZoneAlertType = 'ZONE_ENTRY' | 'ZONE_EXIT';
export type ThresholdAlertType =
  | 'HIGH_ALTITUDE'
  | 'LOW_ALTITUDE'
  | 'HIGH_GROUND_SPEED'
  | 'HIGH_CLIMB_RATE'
  | 'HIGH_DESCENT_RATE';
export type PatternAlertType =
  | 'LOITERING'
  | 'UNUSUAL_ALTITUDE_CHANGE'
  | 'IRREGULAR_SPEED'
  | 'ROUTE_DEVIATION'
  | 'SUSTAINED_CLIMB_DESCENT';
export type ConflictAlertType = 'PROXIMITY_CONFLICT';
export type AlertType = ZoneAlertType | ThresholdAlertType | PatternAlertType | ConflictAlertType;
export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type AlertUnit = 'ft' | 'kt' | 'fpm';

export const THRESHOLD_ALERT_TYPES: readonly ThresholdAlertType[] = [
  'HIGH_ALTITUDE',
  'LOW_ALTITUDE',
  'HIGH_GROUND_SPEED',
  'HIGH_CLIMB_RATE',
  'HIGH_DESCENT_RATE',
] as const;

export const PATTERN_ALERT_TYPES: readonly PatternAlertType[] = [
  'LOITERING',
  'UNUSUAL_ALTITUDE_CHANGE',
  'IRREGULAR_SPEED',
  'ROUTE_DEVIATION',
  'SUSTAINED_CLIMB_DESCENT',
] as const;

export const ALL_ALERT_TYPES: readonly AlertType[] = [
  'ZONE_ENTRY',
  'ZONE_EXIT',
  ...THRESHOLD_ALERT_TYPES,
  ...PATTERN_ALERT_TYPES,
  'PROXIMITY_CONFLICT',
] as const;

export const RULE_ALLOWED_UNITS: Record<ThresholdAlertType, AlertUnit> = {
  HIGH_ALTITUDE: 'ft',
  LOW_ALTITUDE: 'ft',
  HIGH_GROUND_SPEED: 'kt',
  HIGH_CLIMB_RATE: 'fpm',
  HIGH_DESCENT_RATE: 'fpm',
};

export interface AlertRuleRecord {
  id: string;
  type: ThresholdAlertType;
  name: string;
  enabled: boolean;
  threshold: number;
  unit: AlertUnit;
  severity: AlertSeverity;
  updatedAt: number;
}

export interface AlertRuleCreateInput {
  id: string;
  type: ThresholdAlertType;
  name: string;
  enabled: boolean;
  threshold: number;
  unit: AlertUnit;
  severity: AlertSeverity;
}

export interface AlertRulePatch {
  name?: string;
  enabled?: boolean;
  threshold?: number;
  unit?: AlertUnit;
  severity?: AlertSeverity;
}

/**
 * Sensible user-configurable monitoring threshold defaults (NOT aviation regulations).
 * Seeded disabled so existing deployments do not emit unexpected alerts until enabled.
 */
export const DEFAULT_ALERT_RULES: ReadonlyArray<AlertRuleCreateInput> = [
  {
    id: 'rule-high-altitude',
    type: 'HIGH_ALTITUDE',
    name: 'High Altitude',
    enabled: false,
    threshold: 40000,
    unit: 'ft',
    severity: 'WARNING',
  },
  {
    id: 'rule-low-altitude',
    type: 'LOW_ALTITUDE',
    name: 'Low Altitude (Airborne)',
    enabled: false,
    threshold: 2000,
    unit: 'ft',
    severity: 'WARNING',
  },
  {
    id: 'rule-high-ground-speed',
    type: 'HIGH_GROUND_SPEED',
    name: 'High Ground Speed',
    enabled: false,
    threshold: 550,
    unit: 'kt',
    severity: 'WARNING',
  },
  {
    id: 'rule-high-climb-rate',
    type: 'HIGH_CLIMB_RATE',
    name: 'High Climb Rate',
    enabled: false,
    threshold: 3500,
    unit: 'fpm',
    severity: 'WARNING',
  },
  {
    id: 'rule-high-descent-rate',
    type: 'HIGH_DESCENT_RATE',
    name: 'High Descent Rate',
    enabled: false,
    threshold: 3500,
    unit: 'fpm',
    severity: 'WARNING',
  },
] as const;

export interface MonitoringZoneRecord {
  id: string;
  name: string;
  south: number;
  west: number;
  north: number;
  east: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface MonitoringZoneInput {
  id: string;
  name: string;
  south: number;
  west: number;
  north: number;
  east: number;
  enabled: boolean;
  createdAt: number;
}

export interface MonitoringZonePatch {
  name?: string;
  south?: number;
  west?: number;
  north?: number;
  east?: number;
  enabled?: boolean;
}

export interface AlertRecord {
  id: number;
  aircraftIcao24: string;
  callsign: string | null;
  zoneId: string | null;
  zoneName: string | null;
  ruleId: string | null;
  type: AlertType;
  severity: AlertSeverity;
  message: string;
  latitude: number;
  longitude: number;
  observedValue: number | null;
  thresholdValue: number | null;
  unit: AlertUnit | null;
  occurredAt: number;
  acknowledged: boolean;
  acknowledgedAt: number | null;
}

export interface AlertQueryOptions {
  limit?: number;
  offset?: number;
  acknowledged?: boolean | undefined;
  type?: AlertType | undefined;
  severity?: AlertSeverity | undefined;
}

export interface AlertListResult {
  data: AlertRecord[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  unacknowledgedCount: number;
}

export interface ZoneOccupancyStateRecord {
  aircraftIcao24: string;
  zoneId: string;
  isInside: boolean;
  lastContact: number;
  latitude: number;
  longitude: number;
  updatedAt: number;
}

let dbInstance: Database.Database | null = null;

/**
 * Initializes and returns the SQLite database instance.
 * Idempotent: returns existing instance if already open.
 */
export function initDatabase(dbPath?: string): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }

  const resolvedPath = dbPath || process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'skygrid.db');

  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new Database(resolvedPath);

  // Use WAL mode for performance & concurrent reads
  if (resolvedPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('foreign_keys = ON');

  // Schema creation
  db.exec(`
    CREATE TABLE IF NOT EXISTS aircraft_positions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      icao24 TEXT NOT NULL,
      callsign TEXT,
      origin_country TEXT,
      longitude REAL NOT NULL,
      latitude REAL NOT NULL,
      barometric_altitude REAL,
      geometric_altitude REAL,
      on_ground INTEGER NOT NULL,
      velocity REAL,
      heading REAL,
      vertical_rate REAL,
      last_contact INTEGER NOT NULL,
      recorded_at INTEGER NOT NULL,
      UNIQUE(icao24, last_contact)
    );

    CREATE INDEX IF NOT EXISTS idx_positions_icao_recorded ON aircraft_positions(icao24, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_positions_recorded ON aircraft_positions(recorded_at);
    CREATE INDEX IF NOT EXISTS idx_positions_callsign ON aircraft_positions(callsign);

    CREATE TABLE IF NOT EXISTS monitoring_zones (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      south REAL NOT NULL,
      west REAL NOT NULL,
      north REAL NOT NULL,
      east REAL NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_zones_enabled ON monitoring_zones(enabled);

    CREATE TABLE IF NOT EXISTS zone_occupancy_state (
      aircraft_icao24 TEXT NOT NULL,
      zone_id TEXT NOT NULL,
      is_inside INTEGER NOT NULL CHECK(is_inside IN (0, 1)),
      last_contact INTEGER NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (aircraft_icao24, zone_id),
      FOREIGN KEY (zone_id) REFERENCES monitoring_zones(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_occupancy_zone ON zone_occupancy_state(zone_id);

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aircraft_icao24 TEXT NOT NULL,
      callsign TEXT,
      zone_id TEXT,
      zone_name TEXT,
      rule_id TEXT,
      type TEXT NOT NULL CHECK(type IN (
        'ZONE_ENTRY', 'ZONE_EXIT',
        'HIGH_ALTITUDE', 'LOW_ALTITUDE', 'HIGH_GROUND_SPEED',
        'HIGH_CLIMB_RATE', 'HIGH_DESCENT_RATE',
        'LOITERING', 'UNUSUAL_ALTITUDE_CHANGE', 'IRREGULAR_SPEED',
        'ROUTE_DEVIATION', 'SUSTAINED_CLIMB_DESCENT',
        'PROXIMITY_CONFLICT'
      )),
      severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
      message TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      observed_value REAL,
      threshold_value REAL,
      unit TEXT,
      occurred_at INTEGER NOT NULL,
      acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged IN (0, 1)),
      acknowledged_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS alert_rules (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL UNIQUE CHECK(type IN (
        'HIGH_ALTITUDE', 'LOW_ALTITUDE', 'HIGH_GROUND_SPEED',
        'HIGH_CLIMB_RATE', 'HIGH_DESCENT_RATE'
      )),
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0, 1)),
      threshold REAL NOT NULL,
      unit TEXT NOT NULL CHECK(unit IN ('ft', 'kt', 'fpm')),
      severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS threshold_rule_state (
      aircraft_icao24 TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      in_violation INTEGER NOT NULL CHECK(in_violation IN (0, 1)),
      last_contact INTEGER NOT NULL,
      last_value REAL NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (aircraft_icao24, rule_id),
      FOREIGN KEY (rule_id) REFERENCES alert_rules(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_threshold_state_rule ON threshold_rule_state(rule_id);

    CREATE TABLE IF NOT EXISTS incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aircraft_icao24 TEXT NOT NULL,
      callsign TEXT,
      zone_id TEXT,
      zone_name TEXT,
      title TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED')),
      alert_count INTEGER NOT NULL DEFAULT 1,
      first_alert_at INTEGER NOT NULL,
      last_alert_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status, last_alert_at DESC);
    CREATE INDEX IF NOT EXISTS idx_incidents_severity ON incidents(severity, last_alert_at DESC);
    CREATE INDEX IF NOT EXISTS idx_incidents_aircraft ON incidents(aircraft_icao24);
    CREATE INDEX IF NOT EXISTS idx_incidents_zone ON incidents(zone_id);

    CREATE TABLE IF NOT EXISTS incident_alerts (
      incident_id INTEGER NOT NULL,
      alert_id INTEGER NOT NULL UNIQUE,
      PRIMARY KEY (incident_id, alert_id),
      FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
      FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_incident_alerts_incident ON incident_alerts(incident_id);

    CREATE TABLE IF NOT EXISTS conflict_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aircraft_a_icao24 TEXT NOT NULL,
      aircraft_a_callsign TEXT,
      aircraft_b_icao24 TEXT NOT NULL,
      aircraft_b_callsign TEXT,
      horizontal_sep_nm REAL NOT NULL,
      vertical_sep_ft REAL,
      time_skew_sec REAL NOT NULL,
      trend TEXT NOT NULL CHECK(trend IN ('CONVERGING', 'DIVERGING', 'PARALLEL', 'INSUFFICIENT_DATA')),
      closing_rate_kt REAL,
      severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
      confidence REAL NOT NULL,
      data_quality TEXT NOT NULL CHECK(data_quality IN ('HIGH', 'MEDIUM', 'LOW')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'RESOLVED')),
      message TEXT NOT NULL,
      midpoint_lat REAL NOT NULL,
      midpoint_lon REAL NOT NULL,
      aircraft_a_lat REAL NOT NULL,
      aircraft_a_lon REAL NOT NULL,
      aircraft_b_lat REAL NOT NULL,
      aircraft_b_lon REAL NOT NULL,
      detected_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged IN (0, 1)),
      acknowledged_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_conflict_events_status ON conflict_events(status, last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conflict_events_pair ON conflict_events(aircraft_a_icao24, aircraft_b_icao24);
    CREATE INDEX IF NOT EXISTS idx_conflict_events_severity ON conflict_events(severity, last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conflict_events_detected ON conflict_events(detected_at DESC);

    CREATE TABLE IF NOT EXISTS investigation_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_ref TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'IN_PROGRESS', 'UNDER_REVIEW', 'CLOSED', 'ARCHIVED')),
      priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      closed_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_inv_cases_status ON investigation_cases(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_inv_cases_priority ON investigation_cases(priority, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_inv_cases_ref ON investigation_cases(case_ref);

    CREATE TABLE IF NOT EXISTS investigation_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      evidence_type TEXT NOT NULL CHECK(evidence_type IN (
        'AIRCRAFT_IDENTITY',
        'AIRCRAFT_TRACK',
        'FLIGHT_INTELLIGENCE',
        'PATTERN_DETECTION',
        'MONITORING_ZONE',
        'ALERT',
        'INCIDENT',
        'CONFLICT_EVENT',
        'AIRSPACE_ANALYTICS'
      )),
      source_kind TEXT NOT NULL CHECK(source_kind IN (
        'RECORDED_OBSERVATION',
        'DERIVED_METRIC',
        'EXPERIMENTAL_CORRELATION',
        'ANALYST_INPUT'
      )),
      source_ref TEXT NOT NULL,
      aircraft_icao24 TEXT,
      observed_at INTEGER,
      observed_end_at INTEGER,
      description TEXT NOT NULL DEFAULT '',
      provenance TEXT NOT NULL,
      data_quality TEXT,
      snapshot_json TEXT,
      added_at INTEGER NOT NULL,
      UNIQUE(case_id, evidence_type, source_ref),
      FOREIGN KEY (case_id) REFERENCES investigation_cases(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_inv_evidence_case ON investigation_evidence(case_id, added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_inv_evidence_icao ON investigation_evidence(aircraft_icao24);

    CREATE TABLE IF NOT EXISTS investigation_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0, 1)),
      revision_count INTEGER NOT NULL DEFAULT 1,
      revisions_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (case_id) REFERENCES investigation_cases(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_inv_notes_case ON investigation_notes(case_id, pinned DESC, updated_at DESC);

    CREATE TABLE IF NOT EXISTS investigation_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      metadata_json TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (case_id) REFERENCES investigation_cases(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_inv_activity_case ON investigation_activity(case_id, created_at DESC, id DESC);
  `);

  // Safe, transactional migration for older `alerts` tables whose CHECK
  // constraint lacks newer alert types (pattern/conflict) or nullable columns.
  migrateAlertsTableIfNeeded(db);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_alerts_occurred_at ON alerts(occurred_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_acknowledged ON alerts(acknowledged, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_type ON alerts(type);
    CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity);
    CREATE INDEX IF NOT EXISTS idx_alerts_aircraft ON alerts(aircraft_icao24);
    CREATE INDEX IF NOT EXISTS idx_alerts_zone ON alerts(zone_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_rule ON alerts(rule_id);
  `);

  // Seed default user-configurable monitoring rules idempotently (never overwrites user edits)
  seedDefaultAlertRules(db);

  dbInstance = db;
  return dbInstance;
}

function migrateAlertsTableIfNeeded(db: Database.Database): void {
  const tableMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'alerts'")
    .get() as { sql: string } | undefined;

  if (!tableMeta) return;

  const columns = db.prepare('PRAGMA table_info(alerts)').all() as Array<{ name: string }>;
  const colNames = new Set(columns.map((c) => c.name));
  const hasNewColumns =
    colNames.has('rule_id') &&
    colNames.has('observed_value') &&
    colNames.has('threshold_value') &&
    colNames.has('unit');
  // Every canonical alert type must be allowed by the CHECK constraint.
  // (A previous version of this migration recreated the table with only the
  // first 7 types, so pattern/conflict inserts kept failing the constraint
  // and this migration re-ran on every startup without ever fixing it.)
  const hasExpandedTypeCheck = ALL_ALERT_TYPES.every((t) =>
    tableMeta.sql.includes(`'${t}'`),
  );

  if (hasNewColumns && hasExpandedTypeCheck) {
    return;
  }

  // incident_alerts references alerts(id) ON DELETE CASCADE, so foreign
  // keys must be off during the table rebuild or DROP TABLE alerts would
  // cascade-delete incident links. The pragma is a no-op inside a
  // transaction, so toggle it around the transaction and verify after.
  db.pragma('foreign_keys = OFF');
  try {
    migrateAlertsTable(db, colNames);
    const violations = db.pragma('foreign_key_check') as unknown[];
    if (violations.length > 0) {
      throw new Error(
        `alerts migration left ${violations.length} foreign key violation(s)`,
      );
    }
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

function migrateAlertsTable(
  db: Database.Database,
  colNames: Set<string>,
): void {
  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE alerts_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        aircraft_icao24 TEXT NOT NULL,
        callsign TEXT,
        zone_id TEXT,
        zone_name TEXT,
        rule_id TEXT,
        type TEXT NOT NULL CHECK(type IN (
          'ZONE_ENTRY', 'ZONE_EXIT',
          'HIGH_ALTITUDE', 'LOW_ALTITUDE', 'HIGH_GROUND_SPEED',
          'HIGH_CLIMB_RATE', 'HIGH_DESCENT_RATE',
          'LOITERING', 'UNUSUAL_ALTITUDE_CHANGE', 'IRREGULAR_SPEED',
          'ROUTE_DEVIATION', 'SUSTAINED_CLIMB_DESCENT',
          'PROXIMITY_CONFLICT'
        )),
        severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')),
        message TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        observed_value REAL,
        threshold_value REAL,
        unit TEXT,
        occurred_at INTEGER NOT NULL,
        acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged IN (0, 1)),
        acknowledged_at INTEGER
      );

      INSERT INTO alerts_new (
        id, aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
        message, latitude, longitude, observed_value, threshold_value, unit,
        occurred_at, acknowledged, acknowledged_at
      )
      SELECT
        id, aircraft_icao24, callsign, zone_id, zone_name,
        ${colNames.has('rule_id') ? 'rule_id' : 'NULL'},
        type, severity, message, latitude, longitude,
        ${colNames.has('observed_value') ? 'observed_value' : 'NULL'},
        ${colNames.has('threshold_value') ? 'threshold_value' : 'NULL'},
        ${colNames.has('unit') ? 'unit' : 'NULL'},
        occurred_at, acknowledged, acknowledged_at
      FROM alerts;

      DROP TABLE alerts;
      ALTER TABLE alerts_new RENAME TO alerts;
    `);
  });

  migrate();
}

function seedDefaultAlertRules(db: Database.Database): void {
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO alert_rules (id, type, name, enabled, threshold, unit, severity, updated_at)
    VALUES (@id, @type, @name, @enabled, @threshold, @unit, @severity, @updated_at)
  `);

  const tx = db.transaction(() => {
    for (const rule of DEFAULT_ALERT_RULES) {
      stmt.run({
        id: rule.id,
        type: rule.type,
        name: rule.name,
        enabled: rule.enabled ? 1 : 0,
        threshold: rule.threshold,
        unit: rule.unit,
        severity: rule.severity,
        updated_at: now,
      });
    }
  });

  tx();
}

/**
 * Returns active database instance, initializing if needed.
 */
export function getDatabase(): Database.Database {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

/**
 * Closes the active database connection (useful for testing and graceful shutdown).
 */
export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

/**
 * Inserts a batch of aircraft state records into SQLite.
 *
 * Deduplication & Safety rules:
 * 1. Skips simulated records (isDemo === true).
 * 2. Skips records without valid longitude and latitude coordinates.
 * 3. Normalizes icao24 to lowercase.
 * 4. Uses UNIQUE(icao24, last_contact) with INSERT OR IGNORE so identical
 *    observations (e.g. from cache or stationary updates) are never duplicated.
 *
 * Returns the count of newly inserted rows.
 */
export function insertAircraftPositions(
  records: AircraftState[],
  recordedAt: number = Date.now(),
): number {
  const db = getDatabase();

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO aircraft_positions (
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
    ) VALUES (
      @icao24,
      @callsign,
      @origin_country,
      @longitude,
      @latitude,
      @barometric_altitude,
      @geometric_altitude,
      @on_ground,
      @velocity,
      @heading,
      @vertical_rate,
      @last_contact,
      @recorded_at
    )
  `);

  const validRecords = records.filter(
    (r) => !r.isDemo && r.longitude !== null && r.latitude !== null,
  );

  if (validRecords.length === 0) {
    return 0;
  }

  const insertMany = db.transaction((items: AircraftState[]) => {
    let inserted = 0;
    for (const r of items) {
      const res = insertStmt.run({
        icao24: r.icao24.trim().toLowerCase(),
        callsign: r.callsign ?? null,
        origin_country: r.originCountry ?? null,
        longitude: r.longitude,
        latitude: r.latitude,
        barometric_altitude: r.barometricAltitude,
        geometric_altitude: r.geometricAltitude,
        on_ground: r.onGround ? 1 : 0,
        velocity: r.velocity,
        heading: r.heading,
        vertical_rate: r.verticalRate,
        last_contact: r.lastContact,
        recorded_at: recordedAt,
      });
      if (res.changes > 0) {
        inserted += res.changes;
      }
    }
    return inserted;
  });

  return insertMany(validRecords);
}

/**
 * Retrieves historical positions for an aircraft within an optional time window.
 *
 * @param icao24 6-character hex code of the aircraft (case-insensitive)
 * @param options Query options:
 *   - windowSeconds: how far back from now to retrieve (default: 3600 = 1 hour, 0 = all)
 *   - limit: maximum points to return (default: 500, max: 2000)
 */
export function getAircraftHistory(
  icao24: string,
  options: HistoryQueryOptions = {},
): HistoricalPosition[] {
  const db = getDatabase();
  const normalizedIcao = icao24.trim().toLowerCase();

  const windowSeconds = options.windowSeconds ?? 3600;
  const limit = Math.min(Math.max(1, options.limit ?? 500), 2000);

  let query: string;
  let params: any[];

  if (windowSeconds > 0) {
    const minRecordedAt = Date.now() - windowSeconds * 1000;
    query = `
      SELECT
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
      WHERE (icao24 = ? OR LOWER(callsign) = ?) AND recorded_at >= ?
      ORDER BY last_contact ASC, recorded_at ASC
      LIMIT ?
    `;
    params = [normalizedIcao, normalizedIcao, minRecordedAt, limit];
  } else {
    query = `
      SELECT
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
      WHERE (icao24 = ? OR LOWER(callsign) = ?)
      ORDER BY last_contact ASC, recorded_at ASC
      LIMIT ?
    `;
    params = [normalizedIcao, normalizedIcao, limit];
  }

  const rows = db.prepare(query).all(...params) as any[];

  return rows.map((row) => {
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
}

/**
 * Prunes records older than maxAgeSeconds to prevent database bloat.
 * Defaults to 7 days (604,800 seconds).
 */
export function pruneOldPositions(maxAgeSeconds: number = 7 * 86400): number {
  const db = getDatabase();
  const cutoff = Date.now() - maxAgeSeconds * 1000;
  const res = db.prepare('DELETE FROM aircraft_positions WHERE recorded_at < ?').run(cutoff);
  return res.changes;
}

// ────────────────────────────────────────────────────────────
// Analytics aggregation
// ────────────────────────────────────────────────────────────

const ALTITUDE_BANDS: Array<{ label: string; min: number | null; max: number | null }> = [
  { label: 'Ground', min: null, max: 0 },
  { label: '0–3 000 ft', min: 0, max: 914.4 },
  { label: '3–10 000 ft', min: 914.4, max: 3048 },
  { label: '10–25 000 ft', min: 3048, max: 7620 },
  { label: '25–40 000 ft', min: 7620, max: 12192 },
  { label: '40 000+ ft', min: 12192, max: null },
];

const SPEED_BANDS: Array<{ label: string; min: number | null; max: number | null }> = [
  { label: '0–100 kts', min: 0, max: 51.44 },
  { label: '100–250 kts', min: 51.44, max: 128.6 },
  { label: '250–350 kts', min: 128.6, max: 180.0 },
  { label: '350–450 kts', min: 180.0, max: 231.5 },
  { label: '450+ kts', min: 231.5, max: null },
];

/**
 * Aggregates aircraft_positions data over a time window.
 *
 * @param windowSeconds How many seconds back from now to include (max 604800 = 7 days)
 */
export function getAnalytics(windowSeconds: number): AnalyticsResult {
  const db = getDatabase();

  // Cap at 7 days
  const cappedWindow = Math.min(windowSeconds, 7 * 86400);
  const since = Date.now() - cappedWindow * 1000;

  // ── Summary counts ────────────────────────────────────────
  const summary = db.prepare(`
    SELECT
      COUNT(DISTINCT icao24) AS distinct_aircraft,
      COUNT(*)               AS total_obs
    FROM aircraft_positions
    WHERE recorded_at >= ?
  `).get(since) as { distinct_aircraft: number; total_obs: number } | undefined;

  const distinctAircraft = summary?.distinct_aircraft ?? 0;
  const totalObservations = summary?.total_obs ?? 0;

  // ── Heatmap points (valid coordinates only) ───────────────
  // Cap at 5000 points, sample uniformly to avoid large payloads.
  const heatmapRows = db.prepare(`
    SELECT latitude AS lat, longitude AS lon
    FROM aircraft_positions
    WHERE recorded_at >= ?
      AND latitude  IS NOT NULL
      AND longitude IS NOT NULL
      AND latitude  BETWEEN -90  AND 90
      AND longitude BETWEEN -180 AND 180
    ORDER BY RANDOM()
    LIMIT 5000
  `).all(since) as HeatmapPoint[];

  // ── Altitude bands ─────────────────────────────────────────
  // Prefer barometric altitude; fall back to geometric.
  const altitudeRows = db.prepare(`
    SELECT
      COALESCE(barometric_altitude, geometric_altitude) AS alt
    FROM aircraft_positions
    WHERE recorded_at >= ?
  `).all(since) as Array<{ alt: number | null }>;

  const altitudeBands = ALTITUDE_BANDS.map((band) => {
    let count = 0;
    for (const row of altitudeRows) {
      const a = row.alt;
      if (a === null) continue;
      const aboveMin = band.min === null ? true : a >= band.min;
      const belowMax = band.max === null ? true : a < band.max;
      if (aboveMin && belowMax) count++;
    }
    return { label: band.label, count };
  });

  // ── Speed bands ────────────────────────────────────────────
  // velocity is in m/s; band thresholds are also in m/s.
  const speedRows = db.prepare(`
    SELECT velocity
    FROM aircraft_positions
    WHERE recorded_at >= ?
      AND velocity IS NOT NULL
  `).all(since) as Array<{ velocity: number }>;

  const speedBands = SPEED_BANDS.map((band) => {
    let count = 0;
    for (const row of speedRows) {
      const v = row.velocity;
      const aboveMin = band.min === null ? true : v >= band.min;
      const belowMax = band.max === null ? true : v < band.max;
      if (aboveMin && belowMax) count++;
    }
    return { label: band.label, count };
  });

  // ── Time buckets ───────────────────────────────────────────
  // Choose bucket size based on window to get ~20-50 meaningful buckets.
  let bucketSec: number;
  if (cappedWindow <= 900) bucketSec = 60;          // 15-minute window → 1-min buckets
  else if (cappedWindow <= 3600) bucketSec = 300;   // 1-hour window → 5-min buckets
  else if (cappedWindow <= 21600) bucketSec = 900;  // 6-hour window → 15-min buckets
  else if (cappedWindow <= 86400) bucketSec = 3600; // 1-day window → 1-hr buckets
  else bucketSec = 21600;                            // >1 day → 6-hr buckets

  const bucketRows = db.prepare(`
    SELECT
      (CAST(recorded_at / 1000 AS INTEGER) / ?) * ? AS bucket_t,
      COUNT(*) AS cnt
    FROM aircraft_positions
    WHERE recorded_at >= ?
    GROUP BY bucket_t
    ORDER BY bucket_t ASC
  `).all(bucketSec, bucketSec, since) as Array<{ bucket_t: number; cnt: number }>;

  const timeBuckets: TimeBucket[] = bucketRows.map((r) => ({
    t: r.bucket_t,
    count: r.cnt,
  }));

  return {
    windowSeconds: cappedWindow,
    distinctAircraft,
    totalObservations,
    heatmapPoints: heatmapRows,
    altitudeBands,
    speedBands,
    timeBuckets,
  };
}

// ────────────────────────────────────────────────────────────
// Monitoring zones CRUD & persistence
// ────────────────────────────────────────────────────────────

interface RawZoneRow {
  id: string;
  name: string;
  south: number;
  west: number;
  north: number;
  east: number;
  enabled: number;
  created_at: number;
  updated_at: number;
}

function mapZoneRow(row: RawZoneRow): MonitoringZoneRecord {
  return {
    id: row.id,
    name: row.name,
    south: row.south,
    west: row.west,
    north: row.north,
    east: row.east,
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getMonitoringZones(): MonitoringZoneRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, name, south, west, north, east, enabled, created_at, updated_at
       FROM monitoring_zones
       ORDER BY created_at ASC, id ASC`,
    )
    .all() as RawZoneRow[];
  return rows.map(mapZoneRow);
}

export function getEnabledMonitoringZones(): MonitoringZoneRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, name, south, west, north, east, enabled, created_at, updated_at
       FROM monitoring_zones
       WHERE enabled = 1
       ORDER BY created_at ASC, id ASC`,
    )
    .all() as RawZoneRow[];
  return rows.map(mapZoneRow);
}

export function getMonitoringZoneById(id: string): MonitoringZoneRecord | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, name, south, west, north, east, enabled, created_at, updated_at
       FROM monitoring_zones
       WHERE id = ?`,
    )
    .get(id) as RawZoneRow | undefined;
  return row ? mapZoneRow(row) : null;
}

export function createMonitoringZone(
  zone: MonitoringZoneInput,
  now: number = Date.now(),
): MonitoringZoneRecord {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO monitoring_zones (id, name, south, west, north, east, enabled, created_at, updated_at)
     VALUES (@id, @name, @south, @west, @north, @east, @enabled, @created_at, @updated_at)`,
  ).run({
    id: zone.id,
    name: zone.name.trim(),
    south: zone.south,
    west: zone.west,
    north: zone.north,
    east: zone.east,
    enabled: zone.enabled ? 1 : 0,
    created_at: zone.createdAt,
    updated_at: now,
  });

  return {
    id: zone.id,
    name: zone.name.trim(),
    south: zone.south,
    west: zone.west,
    north: zone.north,
    east: zone.east,
    enabled: zone.enabled,
    createdAt: zone.createdAt,
    updatedAt: now,
  };
}

/**
 * Idempotently imports zones (e.g. from legacy frontend localStorage) without
 * overwriting zones that already exist on the backend.
 * Returns the number of newly inserted zones and the full merged list.
 */
export function syncMonitoringZones(
  zones: MonitoringZoneInput[],
  now: number = Date.now(),
): { imported: number; zones: MonitoringZoneRecord[] } {
  const db = getDatabase();
  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO monitoring_zones (id, name, south, west, north, east, enabled, created_at, updated_at)
     VALUES (@id, @name, @south, @west, @north, @east, @enabled, @created_at, @updated_at)`,
  );

  const tx = db.transaction((items: MonitoringZoneInput[]) => {
    let imported = 0;
    for (const zone of items) {
      const res = insertStmt.run({
        id: zone.id,
        name: zone.name.trim(),
        south: zone.south,
        west: zone.west,
        north: zone.north,
        east: zone.east,
        enabled: zone.enabled ? 1 : 0,
        created_at: zone.createdAt,
        updated_at: now,
      });
      imported += res.changes;
    }
    return imported;
  });

  const imported = tx(zones);
  return { imported, zones: getMonitoringZones() };
}

/**
 * Updates an existing monitoring zone inside a transaction.
 * If geographic bounds change, clears occupancy state for that zone so the
 * next observation re-establishes baseline state instead of emitting false alerts.
 */
export function updateMonitoringZone(
  id: string,
  patch: MonitoringZonePatch,
  now: number = Date.now(),
): MonitoringZoneRecord | null {
  const db = getDatabase();

  const tx = db.transaction(() => {
    const existing = getMonitoringZoneById(id);
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextSouth = patch.south ?? existing.south;
    const nextWest = patch.west ?? existing.west;
    const nextNorth = patch.north ?? existing.north;
    const nextEast = patch.east ?? existing.east;
    const nextEnabled = patch.enabled ?? existing.enabled;

    const boundsChanged =
      nextSouth !== existing.south ||
      nextWest !== existing.west ||
      nextNorth !== existing.north ||
      nextEast !== existing.east;

    db.prepare(
      `UPDATE monitoring_zones
       SET name = @name,
           south = @south,
           west = @west,
           north = @north,
           east = @east,
           enabled = @enabled,
           updated_at = @updated_at
       WHERE id = @id`,
    ).run({
      id,
      name: nextName,
      south: nextSouth,
      west: nextWest,
      north: nextNorth,
      east: nextEast,
      enabled: nextEnabled ? 1 : 0,
      updated_at: now,
    });

    if (boundsChanged) {
      db.prepare('DELETE FROM zone_occupancy_state WHERE zone_id = ?').run(id);
    }

    return {
      id,
      name: nextName,
      south: nextSouth,
      west: nextWest,
      north: nextNorth,
      east: nextEast,
      enabled: nextEnabled,
      createdAt: existing.createdAt,
      updatedAt: now,
    };
  });

  return tx();
}

/**
 * Deletes a monitoring zone. Occupancy state cascades automatically while
 * historical alerts referencing this zone are preserved.
 */
export function deleteMonitoringZone(id: string): boolean {
  const db = getDatabase();
  const res = db.prepare('DELETE FROM monitoring_zones WHERE id = ?').run(id);
  return res.changes > 0;
}

// ────────────────────────────────────────────────────────────
// Configurable alert rules CRUD
// ────────────────────────────────────────────────────────────

interface RawAlertRuleRow {
  id: string;
  type: ThresholdAlertType;
  name: string;
  enabled: number;
  threshold: number;
  unit: AlertUnit;
  severity: AlertSeverity;
  updated_at: number;
}

function mapAlertRuleRow(row: RawAlertRuleRow): AlertRuleRecord {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    enabled: Boolean(row.enabled),
    threshold: row.threshold,
    unit: row.unit,
    severity: row.severity,
    updatedAt: row.updated_at,
  };
}

export function getAlertRules(): AlertRuleRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, type, name, enabled, threshold, unit, severity, updated_at
       FROM alert_rules
       ORDER BY rowid ASC`,
    )
    .all() as RawAlertRuleRow[];
  return rows.map(mapAlertRuleRow);
}

export function getEnabledAlertRules(): AlertRuleRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT id, type, name, enabled, threshold, unit, severity, updated_at
       FROM alert_rules
       WHERE enabled = 1
       ORDER BY rowid ASC`,
    )
    .all() as RawAlertRuleRow[];
  return rows.map(mapAlertRuleRow);
}

export function getAlertRuleById(id: string): AlertRuleRecord | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, type, name, enabled, threshold, unit, severity, updated_at
       FROM alert_rules
       WHERE id = ?`,
    )
    .get(id) as RawAlertRuleRow | undefined;
  return row ? mapAlertRuleRow(row) : null;
}

export function getAlertRuleByType(type: ThresholdAlertType): AlertRuleRecord | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, type, name, enabled, threshold, unit, severity, updated_at
       FROM alert_rules
       WHERE type = ?`,
    )
    .get(type) as RawAlertRuleRow | undefined;
  return row ? mapAlertRuleRow(row) : null;
}

export function createAlertRule(
  input: AlertRuleCreateInput,
  now: number = Date.now(),
): AlertRuleRecord {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO alert_rules (id, type, name, enabled, threshold, unit, severity, updated_at)
     VALUES (@id, @type, @name, @enabled, @threshold, @unit, @severity, @updated_at)`,
  ).run({
    id: input.id,
    type: input.type,
    name: input.name.trim(),
    enabled: input.enabled ? 1 : 0,
    threshold: input.threshold,
    unit: input.unit,
    severity: input.severity,
    updated_at: now,
  });

  return {
    id: input.id,
    type: input.type,
    name: input.name.trim(),
    enabled: input.enabled,
    threshold: input.threshold,
    unit: input.unit,
    severity: input.severity,
    updatedAt: now,
  };
}

/**
 * Updates an alert rule inside a transaction.
 * Resets tracked violation state for that rule whenever its threshold changes
 * or when transitioning from disabled -> enabled so stale state cannot suppress
 * or misfire alerts under the new configuration.
 */
export function updateAlertRule(
  id: string,
  patch: AlertRulePatch,
  now: number = Date.now(),
): AlertRuleRecord | null {
  const db = getDatabase();
  const tx = db.transaction(() => {
    const existing = getAlertRuleById(id);
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextEnabled = patch.enabled ?? existing.enabled;
    const nextThreshold = patch.threshold ?? existing.threshold;
    const nextUnit = patch.unit ?? existing.unit;
    const nextSeverity = patch.severity ?? existing.severity;

    const shouldResetState =
      nextThreshold !== existing.threshold || (!existing.enabled && nextEnabled);

    db.prepare(
      `UPDATE alert_rules
       SET name = @name,
           enabled = @enabled,
           threshold = @threshold,
           unit = @unit,
           severity = @severity,
           updated_at = @updated_at
       WHERE id = @id`,
    ).run({
      id,
      name: nextName,
      enabled: nextEnabled ? 1 : 0,
      threshold: nextThreshold,
      unit: nextUnit,
      severity: nextSeverity,
      updated_at: now,
    });

    if (shouldResetState) {
      db.prepare('DELETE FROM threshold_rule_state WHERE rule_id = ?').run(id);
    }

    return {
      id,
      type: existing.type,
      name: nextName,
      enabled: nextEnabled,
      threshold: nextThreshold,
      unit: nextUnit,
      severity: nextSeverity,
      updatedAt: now,
    };
  });

  return tx();
}

// ────────────────────────────────────────────────────────────
// Alerts queries & acknowledgements
// ────────────────────────────────────────────────────────────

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

export function getUnacknowledgedAlertCount(): number {
  const db = getDatabase();
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM alerts WHERE acknowledged = 0')
    .get() as { cnt: number } | undefined;
  return row?.cnt ?? 0;
}

export function getAlertById(id: number): AlertRecord | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
              message, latitude, longitude, observed_value, threshold_value, unit,
              occurred_at, acknowledged, acknowledged_at
       FROM alerts
       WHERE id = ?`,
    )
    .get(id) as RawAlertRow | undefined;
  return row ? mapAlertRow(row) : null;
}

export function queryAlerts(options: AlertQueryOptions = {}): AlertListResult {
  const db = getDatabase();

  const limit = Math.min(Math.max(1, options.limit ?? 50), 200);
  const offset = Math.max(0, options.offset ?? 0);

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (options.acknowledged !== undefined) {
    conditions.push('acknowledged = ?');
    params.push(options.acknowledged ? 1 : 0);
  }
  if (options.type !== undefined) {
    conditions.push('type = ?');
    params.push(options.type);
  }
  if (options.severity !== undefined) {
    conditions.push('severity = ?');
    params.push(options.severity);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRow = db
    .prepare(`SELECT COUNT(*) AS total FROM alerts ${whereClause}`)
    .get(...params) as { total: number } | undefined;
  const total = countRow?.total ?? 0;

  const rows = db
    .prepare(
      `SELECT id, aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
              message, latitude, longitude, observed_value, threshold_value, unit,
              occurred_at, acknowledged, acknowledged_at
       FROM alerts
       ${whereClause}
       ORDER BY occurred_at DESC, id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as RawAlertRow[];

  const unacknowledgedCount = getUnacknowledgedAlertCount();

  return {
    data: rows.map(mapAlertRow),
    total,
    limit,
    offset,
    hasMore: offset + rows.length < total,
    unacknowledgedCount,
  };
}

/**
 * Idempotently acknowledges a single alert by ID.
 * Preserves the original acknowledged_at timestamp if already acknowledged.
 * Returns null if no alert with the given ID exists.
 */
export function acknowledgeAlertById(
  id: number,
  now: number = Date.now(),
): AlertRecord | null {
  const db = getDatabase();
  const tx = db.transaction(() => {
    const existing = getAlertById(id);
    if (!existing) return null;
    if (existing.acknowledged) return existing;

    db.prepare(
      `UPDATE alerts
       SET acknowledged = 1, acknowledged_at = ?
       WHERE id = ? AND acknowledged = 0`,
    ).run(now, id);

    return getAlertById(id);
  });

  return tx();
}

/**
 * Acknowledges all currently unacknowledged alerts.
 * Returns the number of alerts updated.
 */
export function acknowledgeAllAlerts(now: number = Date.now()): number {
  const db = getDatabase();
  const res = db
    .prepare(
      `UPDATE alerts
       SET acknowledged = 1, acknowledged_at = ?
       WHERE acknowledged = 0`,
    )
    .run(now);
  return res.changes;
}
