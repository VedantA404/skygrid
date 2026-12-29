import type { AircraftState } from './types.js';
import {
  getDatabase,
  getEnabledAlertRules,
  getEnabledMonitoringZones,
  type AlertRuleRecord,
  type AlertSeverity,
  type AlertType,
  type MonitoringZoneRecord,
  type ThresholdAlertType,
} from './db.js';

export interface ProcessObservationsOptions {
  /** Only 'live' fresh upstream data may drive state transitions or alerts. */
  source: 'live' | 'cached';
  /** Only 'ok' upstream health may drive state transitions or alerts. */
  upstreamStatus?: 'ok' | 'stale' | 'rate_limited' | 'error';
  /** Explicit flag to skip stale/disconnected fallback batches. */
  isStale?: boolean;
  /** Processing timestamp in Unix ms (defaults to Date.now()). */
  now?: number;
}

export interface ProcessObservationsResult {
  skipped: boolean;
  evaluatedPairs: number;
  initialStatesCreated: number;
  duplicatesSkipped: number;
  alertsCreated: number;
  thresholdEvaluations: number;
  thresholdAlertsCreated: number;
  thresholdDuplicatesSkipped: number;
}

interface RawOccupancyRow {
  is_inside: number;
  last_contact: number;
}

interface RawThresholdStateRow {
  in_violation: number;
  last_contact: number;
}

/**
 * Aviation unit conversion factors matching src/lib/units.ts.
 * Kept local so the backend compiles independently under rootDir=./src.
 */
const METRES_TO_FEET = 3.28084;
const MS_TO_KNOTS = 1.94384;
const MS_TO_FPM = 196.85;

function metresToFeet(m: number): number {
  return Math.round(m * METRES_TO_FEET);
}

function msToKnots(ms: number): number {
  return Math.round(ms * MS_TO_KNOTS);
}

function msToFpm(ms: number): number {
  return Math.round(ms * MS_TO_FPM);
}

/**
 * Mirrors src/lib/zoneStorage.ts `isPointInZone` inclusive WGS-84 bounds check.
 * Kept here so the backend package compiles independently under rootDir=./src
 * without importing a 'use client' frontend module.
 */
export function isPointInZone(
  lat: number,
  lon: number,
  zone: Pick<MonitoringZoneRecord, 'south' | 'west' | 'north' | 'east'>,
): boolean {
  return lat >= zone.south && lat <= zone.north && lon >= zone.west && lon <= zone.east;
}

export function isValidCoordinate(lat: number | null, lon: number | null): lat is number {
  if (typeof lat !== 'number' || typeof lon !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90) return false;
  if (lon < -180 || lon > 180) return false;
  return true;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function buildZoneAlertDetails(
  type: 'ZONE_ENTRY' | 'ZONE_EXIT',
  icao24: string,
  callsign: string | null,
  zoneName: string,
): { severity: AlertSeverity; message: string } {
  const icaoLabel = icao24.toUpperCase();
  const aircraftLabel = callsign ? `${callsign} (${icaoLabel})` : icaoLabel;

  if (type === 'ZONE_ENTRY') {
    return {
      severity: 'WARNING',
      message: `${aircraftLabel} entered zone "${zoneName}"`,
    };
  }

  return {
    severity: 'INFO',
    message: `${aircraftLabel} exited zone "${zoneName}"`,
  };
}

function getAircraftAltitudeFt(record: AircraftState): number | null {
  if (isFiniteNumber(record.barometricAltitude)) {
    return metresToFeet(record.barometricAltitude);
  }
  if (isFiniteNumber(record.geometricAltitude)) {
    return metresToFeet(record.geometricAltitude);
  }
  return null;
}

interface ThresholdEvaluation {
  observedValue: number;
  isViolation: boolean;
}

/**
 * Evaluates a single aircraft state against a threshold rule.
 * Returns null if required telemetry is missing or invalid (never fabricates values).
 * Exact boundary equality (`observed === threshold`) is NOT a violation.
 */
export function evaluateThresholdRule(
  record: AircraftState,
  rule: Pick<AlertRuleRecord, 'type' | 'threshold'>,
): ThresholdEvaluation | null {
  switch (rule.type) {
    case 'HIGH_ALTITUDE': {
      const altFt = getAircraftAltitudeFt(record);
      if (altFt === null) return null;
      return {
        observedValue: altFt,
        isViolation: altFt > rule.threshold,
      };
    }
    case 'LOW_ALTITUDE': {
      // Do not trigger low-altitude alerts for aircraft on the ground
      if (record.onGround) return null;
      const altFt = getAircraftAltitudeFt(record);
      if (altFt === null) return null;
      return {
        observedValue: altFt,
        isViolation: altFt < rule.threshold,
      };
    }
    case 'HIGH_GROUND_SPEED': {
      if (!isFiniteNumber(record.velocity) || record.velocity < 0) return null;
      const speedKt = msToKnots(record.velocity);
      return {
        observedValue: speedKt,
        isViolation: speedKt > rule.threshold,
      };
    }
    case 'HIGH_CLIMB_RATE': {
      if (!isFiniteNumber(record.verticalRate)) return null;
      const vrFpm = msToFpm(record.verticalRate);
      return {
        observedValue: vrFpm,
        isViolation: vrFpm > rule.threshold,
      };
    }
    case 'HIGH_DESCENT_RATE': {
      if (!isFiniteNumber(record.verticalRate)) return null;
      const vrFpm = msToFpm(record.verticalRate);
      // Report descent rate magnitude as a positive number (e.g. 4200 fpm)
      const descentMagnitude = vrFpm < 0 ? Math.abs(vrFpm) : 0;
      return {
        observedValue: descentMagnitude,
        isViolation: vrFpm < -rule.threshold,
      };
    }
  }
}

function buildThresholdAlertMessage(
  type: ThresholdAlertType,
  icao24: string,
  callsign: string | null,
  observedValue: number,
  threshold: number,
  unit: string,
): string {
  const icaoLabel = icao24.toUpperCase();
  const aircraftLabel = callsign ? `${callsign} (${icaoLabel})` : icaoLabel;
  const obsFmt = observedValue.toLocaleString('en-US');
  const thrFmt = threshold.toLocaleString('en-US');

  switch (type) {
    case 'HIGH_ALTITUDE':
      return `${aircraftLabel} altitude ${obsFmt} ${unit} exceeded threshold ${thrFmt} ${unit}`;
    case 'LOW_ALTITUDE':
      return `${aircraftLabel} altitude ${obsFmt} ${unit} dropped below threshold ${thrFmt} ${unit}`;
    case 'HIGH_GROUND_SPEED':
      return `${aircraftLabel} ground speed ${obsFmt} ${unit} exceeded threshold ${thrFmt} ${unit}`;
    case 'HIGH_CLIMB_RATE':
      return `${aircraftLabel} climb rate ${obsFmt} ${unit} exceeded threshold ${thrFmt} ${unit}`;
    case 'HIGH_DESCENT_RATE':
      return `${aircraftLabel} descent rate ${obsFmt} ${unit} exceeded threshold ${thrFmt} ${unit}`;
  }
}

/**
 * Evaluates a batch of aircraft observations against enabled monitoring zones
 * AND enabled configurable threshold rules inside a single SQLite transaction.
 *
 * Guarantees:
 * - Ignores non-live, stale, rate-limited, or error fallback observations.
 * - Excludes demo aircraft (`isDemo === true`).
 * - Excludes invalid or out-of-range coordinates.
 * - Zones: never emits an alert on first observation; never invents exits when missing.
 * - Thresholds: emits on crossing into violation (`0 -> 1` or first observation already
 *   in violation); suppresses duplicates while remaining in violation; re-arms when
 *   returning to normal (`1 -> 0`).
 * - Deduplicates repeated or out-of-order observations using `last_contact`.
 * - Persists state transitions and alert inserts atomically for restart recovery.
 */
export function processAircraftObservations(
  records: AircraftState[],
  options: ProcessObservationsOptions,
): ProcessObservationsResult {
  const now = options.now ?? Date.now();

  if (
    options.source !== 'live' ||
    (options.upstreamStatus !== undefined && options.upstreamStatus !== 'ok') ||
    options.isStale === true
  ) {
    return {
      skipped: true,
      evaluatedPairs: 0,
      initialStatesCreated: 0,
      duplicatesSkipped: 0,
      alertsCreated: 0,
      thresholdEvaluations: 0,
      thresholdAlertsCreated: 0,
      thresholdDuplicatesSkipped: 0,
    };
  }

  const zones = getEnabledMonitoringZones();
  const rules = getEnabledAlertRules();

  if ((zones.length === 0 && rules.length === 0) || records.length === 0) {
    return {
      skipped: false,
      evaluatedPairs: 0,
      initialStatesCreated: 0,
      duplicatesSkipped: 0,
      alertsCreated: 0,
      thresholdEvaluations: 0,
      thresholdAlertsCreated: 0,
      thresholdDuplicatesSkipped: 0,
    };
  }

  // Filter out demo, invalid identifier, invalid coordinate, or invalid timestamp records
  const validRecords = records
    .filter((r) => {
      if (r.isDemo) return false;
      if (typeof r.icao24 !== 'string' || r.icao24.trim() === '') return false;
      if (!isValidCoordinate(r.latitude, r.longitude)) return false;
      if (typeof r.lastContact !== 'number' || !Number.isFinite(r.lastContact) || r.lastContact < 0) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.lastContact - b.lastContact);

  if (validRecords.length === 0) {
    return {
      skipped: false,
      evaluatedPairs: 0,
      initialStatesCreated: 0,
      duplicatesSkipped: 0,
      alertsCreated: 0,
      thresholdEvaluations: 0,
      thresholdAlertsCreated: 0,
      thresholdDuplicatesSkipped: 0,
    };
  }

  const db = getDatabase();

  const selectZoneStateStmt = db.prepare(
    `SELECT is_inside, last_contact
     FROM zone_occupancy_state
     WHERE aircraft_icao24 = ? AND zone_id = ?`,
  );

  const insertZoneStateStmt = db.prepare(
    `INSERT INTO zone_occupancy_state (
       aircraft_icao24, zone_id, is_inside, last_contact, latitude, longitude, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  const updateZoneStateStmt = db.prepare(
    `UPDATE zone_occupancy_state
     SET is_inside = ?, last_contact = ?, latitude = ?, longitude = ?, updated_at = ?
     WHERE aircraft_icao24 = ? AND zone_id = ?`,
  );

  const selectThresholdStateStmt = db.prepare(
    `SELECT in_violation, last_contact
     FROM threshold_rule_state
     WHERE aircraft_icao24 = ? AND rule_id = ?`,
  );

  const insertThresholdStateStmt = db.prepare(
    `INSERT INTO threshold_rule_state (
       aircraft_icao24, rule_id, in_violation, last_contact, last_value, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?)`,
  );

  const updateThresholdStateStmt = db.prepare(
    `UPDATE threshold_rule_state
     SET in_violation = ?, last_contact = ?, last_value = ?, updated_at = ?
     WHERE aircraft_icao24 = ? AND rule_id = ?`,
  );

  const insertAlertStmt = db.prepare(
    `INSERT INTO alerts (
       aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
       message, latitude, longitude, observed_value, threshold_value, unit,
       occurred_at, acknowledged, acknowledged_at
     ) VALUES (
       @aircraft_icao24, @callsign, @zone_id, @zone_name, @rule_id, @type, @severity,
       @message, @latitude, @longitude, @observed_value, @threshold_value, @unit,
       @occurred_at, 0, NULL
     )`,
  );

  const tx = db.transaction(
    (
      items: AircraftState[],
      activeZones: MonitoringZoneRecord[],
      activeRules: AlertRuleRecord[],
    ) => {
      let evaluatedPairs = 0;
      let initialStatesCreated = 0;
      let duplicatesSkipped = 0;
      let alertsCreated = 0;
      let thresholdEvaluations = 0;
      let thresholdAlertsCreated = 0;
      let thresholdDuplicatesSkipped = 0;

      for (const record of items) {
        const icao24 = record.icao24.trim().toLowerCase();
        const callsign =
          typeof record.callsign === 'string' && record.callsign.trim() !== ''
            ? record.callsign.trim()
            : null;
        const lat = record.latitude as number;
        const lon = record.longitude as number;
        const lastContact = record.lastContact;
        const occurredAt = lastContact > 0 ? Math.round(lastContact * 1000) : now;

        // 1. Monitoring zone entry/exit evaluation
        for (const zone of activeZones) {
          evaluatedPairs += 1;
          const isInsideNow = isPointInZone(lat, lon, zone);
          const isInsideInt = isInsideNow ? 1 : 0;

          const prev = selectZoneStateStmt.get(icao24, zone.id) as RawOccupancyRow | undefined;

          if (!prev) {
            insertZoneStateStmt.run(icao24, zone.id, isInsideInt, lastContact, lat, lon, now);
            initialStatesCreated += 1;
            continue;
          }

          if (lastContact <= prev.last_contact) {
            duplicatesSkipped += 1;
            continue;
          }

          updateZoneStateStmt.run(isInsideInt, lastContact, lat, lon, now, icao24, zone.id);

          if (prev.is_inside !== isInsideInt) {
            const alertType: AlertType = isInsideNow ? 'ZONE_ENTRY' : 'ZONE_EXIT';
            const { severity, message } = buildZoneAlertDetails(alertType, icao24, callsign, zone.name);

            insertAlertStmt.run({
              aircraft_icao24: icao24,
              callsign,
              zone_id: zone.id,
              zone_name: zone.name,
              rule_id: null,
              type: alertType,
              severity,
              message,
              latitude: lat,
              longitude: lon,
              observed_value: null,
              threshold_value: null,
              unit: null,
              occurred_at: occurredAt,
            });
            alertsCreated += 1;
          }
        }

        // 2. Configurable threshold rule evaluation
        for (const rule of activeRules) {
          const evaluation = evaluateThresholdRule(record, rule);
          if (!evaluation) continue;

          thresholdEvaluations += 1;
          const inViolationInt = evaluation.isViolation ? 1 : 0;
          const prev = selectThresholdStateStmt.get(icao24, rule.id) as RawThresholdStateRow | undefined;

          if (!prev) {
            insertThresholdStateStmt.run(
              icao24,
              rule.id,
              inViolationInt,
              lastContact,
              evaluation.observedValue,
              now,
            );

            if (evaluation.isViolation) {
              const message = buildThresholdAlertMessage(
                rule.type,
                icao24,
                callsign,
                evaluation.observedValue,
                rule.threshold,
                rule.unit,
              );

              insertAlertStmt.run({
                aircraft_icao24: icao24,
                callsign,
                zone_id: null,
                zone_name: null,
                rule_id: rule.id,
                type: rule.type,
                severity: rule.severity,
                message,
                latitude: lat,
                longitude: lon,
                observed_value: evaluation.observedValue,
                threshold_value: rule.threshold,
                unit: rule.unit,
                occurred_at: occurredAt,
              });
              thresholdAlertsCreated += 1;
            }
            continue;
          }

          if (lastContact <= prev.last_contact) {
            thresholdDuplicatesSkipped += 1;
            continue;
          }

          updateThresholdStateStmt.run(
            inViolationInt,
            lastContact,
            evaluation.observedValue,
            now,
            icao24,
            rule.id,
          );

          // Transition 0 -> 1: emit one alert. Transition 1 -> 0: silently re-arms.
          if (prev.in_violation === 0 && evaluation.isViolation) {
            const message = buildThresholdAlertMessage(
              rule.type,
              icao24,
              callsign,
              evaluation.observedValue,
              rule.threshold,
              rule.unit,
            );

            insertAlertStmt.run({
              aircraft_icao24: icao24,
              callsign,
              zone_id: null,
              zone_name: null,
              rule_id: rule.id,
              type: rule.type,
              severity: rule.severity,
              message,
              latitude: lat,
              longitude: lon,
              observed_value: evaluation.observedValue,
              threshold_value: rule.threshold,
              unit: rule.unit,
              occurred_at: occurredAt,
            });
            thresholdAlertsCreated += 1;
          }
        }
      }

      return {
        skipped: false,
        evaluatedPairs,
        initialStatesCreated,
        duplicatesSkipped,
        alertsCreated,
        thresholdEvaluations,
        thresholdAlertsCreated,
        thresholdDuplicatesSkipped,
      };
    },
  );

  return tx(validRecords, zones, rules);
}
