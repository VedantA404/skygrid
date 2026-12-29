import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';

import cors from '@fastify/cors';
import dotenv from 'dotenv';
import { fetchAircraftData } from './opensky.js';
import { detectFlightPatterns } from './patternIntelligence.js';
import {
  INCIDENT_STATUSES,
  formatIncidentsCsv,
  getIncidentDetail,
  queryIncidents,
  updateIncidentStatus,
  type IncidentStatus,
} from './incidents.js';
import { getReplayData, listReplayAircraft } from './replay.js';
import {
  acknowledgeConflictEvent,
  queryConflictEvents,
  type ConflictStatus,
} from './conflictIntelligence.js';
import {
  CASE_PRIORITIES,
  CASE_STATUSES,
  EVIDENCE_SOURCE_KINDS,
  EVIDENCE_TYPES,
  addCaseEvidence,
  addCaseNote,
  buildCaseTimeline,
  createInvestigationCase,
  getInvestigationCaseById,
  listCaseActivity,
  listCaseEvidence,
  listCaseNotes,
  queryInvestigationCases,
  updateInvestigationCase,
  updateCaseNote,
  type CasePriority,
  type CaseStatus,
  type EvidenceSourceKind,
  type EvidenceType,
  type UpdateCaseInput,
} from './investigations.js';
import {
  buildEvidenceCsv,
  buildInvestigationReportPayload,
  buildPrintableHtmlReport,
  buildTimelineCsv,
  generateInvestigationSummary,
} from './investigationReports.js';
import {
  getAircraftHistory,
  getAnalytics,
  queryAlerts,
  acknowledgeAlertById,
  acknowledgeAllAlerts,
  getUnacknowledgedAlertCount,
  getAlertRules,
  getAlertRuleById,
  getAlertRuleByType,
  createAlertRule,
  updateAlertRule,
  getMonitoringZones,
  getMonitoringZoneById,
  createMonitoringZone,
  syncMonitoringZones,
  updateMonitoringZone,
  deleteMonitoringZone,
  ALL_ALERT_TYPES,
  THRESHOLD_ALERT_TYPES,
  RULE_ALLOWED_UNITS,
  type AlertRulePatch,
  type AlertSeverity,
  type AlertType,
  type AlertUnit,
  type MonitoringZoneInput,
  type MonitoringZonePatch,
  type ThresholdAlertType,
} from './db.js';
import crypto from 'node:crypto';

dotenv.config();

export function buildServer(): FastifyInstance {
  const fastify = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  fastify.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  fastify.get('/api/health', async (_request, _reply) => {
    return { status: 'ok', timestamp: new Date().toISOString() };
  });

  fastify.get('/api/aircraft', async (_request, reply) => {
    try {
      const result = await fetchAircraftData();
      return {
        status: 'success',
        source: result.source,
        cacheAgeMs: result.cacheAgeMs,
        upstreamStatus: result.upstreamStatus,
        rateLimited: result.rateLimited ?? false,
        retryAfterMs: result.retryAfterMs ?? 0,
        fetchedAt: result.fetchedAt,
        upstreamTimestamp: result.upstreamTimestamp,
        count: result.data.length,
        data: result.data,
        timestamp: Date.now(),
      };
    } catch (error: any) {
      fastify.log.error(error);
      // Only reach here on a complete cache miss + upstream failure
      reply.status(503).send({
        status: 'error',
        code: 'UPSTREAM_UNAVAILABLE',
        message: error.message || 'Failed to fetch aircraft data',
        timestamp: Date.now(),
      });
    }
  });

  fastify.get('/api/aircraft/:icao24/history', async (request, reply) => {
    const { icao24 } = request.params as { icao24: string };
    if (!icao24 || typeof icao24 !== 'string' || icao24.trim() === '') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ICAO',
        message: 'A valid icao24 parameter is required',
        timestamp: Date.now(),
      });
    }

    const query = (request.query || {}) as { window?: string; limit?: string };
    let windowSeconds = 3600; // default 1 hour
    if (query.window !== undefined) {
      const parsedWindow = parseInt(query.window, 10);
      if (!isNaN(parsedWindow)) {
        windowSeconds = parsedWindow;
      }
    }

    let limit = 500;
    if (query.limit !== undefined) {
      const parsedLimit = parseInt(query.limit, 10);
      if (!isNaN(parsedLimit)) {
        limit = parsedLimit;
      }
    }

    try {
      const history = getAircraftHistory(icao24, { windowSeconds, limit });
      return {
        status: 'success',
        icao24: icao24.trim().toLowerCase(),
        count: history.length,
        windowSeconds,
        data: history,
        timestamp: Date.now(),
      };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: error.message || 'Failed to retrieve aircraft history',
        timestamp: Date.now(),
      });
    }
  });

  fastify.get('/api/aircraft/:icao24/patterns', async (request, reply) => {
    const { icao24 } = request.params as { icao24: string };
    if (!icao24 || typeof icao24 !== 'string' || icao24.trim() === '') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ICAO',
        message: 'A valid icao24 parameter is required',
        timestamp: Date.now(),
      });
    }

    const query = (request.query || {}) as { window?: string; limit?: string };
    let windowSeconds = 3600;
    if (query.window !== undefined) {
      const parsed = parseInt(query.window, 10);
      if (isNaN(parsed) || parsed < 0 || parsed > 7 * 86400) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_WINDOW',
          message: 'window must be an integer between 0 and 604800 seconds',
          timestamp: Date.now(),
        });
      }
      windowSeconds = parsed;
    }

    let limit = 500;
    if (query.limit !== undefined) {
      const parsed = parseInt(query.limit, 10);
      if (isNaN(parsed) || parsed < 1 || parsed > 2000) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_LIMIT',
          message: 'limit must be an integer between 1 and 2000',
          timestamp: Date.now(),
        });
      }
      limit = parsed;
    }

    try {
      const history = getAircraftHistory(icao24, { windowSeconds, limit });
      const analysis = detectFlightPatterns(history);
      return {
        status: 'success',
        icao24: icao24.trim().toLowerCase(),
        windowSeconds,
        ...analysis,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to analyze aircraft patterns',
        timestamp: Date.now(),
      });
    }
  });

  fastify.get('/api/analytics', async (request, reply) => {
    const query = (request.query || {}) as { window?: string };

    // Default window: 1 hour
    let windowSeconds = 3600;

    if (query.window !== undefined) {
      const parsed = parseInt(query.window, 10);
      if (isNaN(parsed) || parsed <= 0) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_WINDOW',
          message: 'window must be a positive integer in seconds (max 604800)',
          timestamp: Date.now(),
        });
      }
      windowSeconds = parsed;
    }

    try {
      const analytics = getAnalytics(windowSeconds);
      return {
        status: 'success',
        ...analytics,
        timestamp: Date.now(),
      };
    } catch (error: any) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: error.message || 'Failed to aggregate analytics',
        timestamp: Date.now(),
      });
    }
  });

  // ──────────────────────────────────────────────────────────
  // Alerts API
  // ──────────────────────────────────────────────────────────

  const VALID_ALERT_TYPES = new Set<AlertType>(ALL_ALERT_TYPES);
  const VALID_THRESHOLD_TYPES = new Set<ThresholdAlertType>(THRESHOLD_ALERT_TYPES);
  const VALID_ALERT_SEVERITIES = new Set<AlertSeverity>(['INFO', 'WARNING', 'CRITICAL']);
  const VALID_ALERT_UNITS = new Set<AlertUnit>(['ft', 'kt', 'fpm']);
  const STRICT_NON_NEG_INT = /^\d+$/;
  const STRICT_POS_INT = /^[1-9]\d*$/;

  fastify.get('/api/alerts', async (request, reply) => {
    const query = (request.query || {}) as {
      limit?: string;
      offset?: string;
      acknowledged?: string;
      type?: string;
      severity?: string;
    };

    let limit = 50;
    if (query.limit !== undefined) {
      if (!STRICT_POS_INT.test(query.limit)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_LIMIT',
          message: 'limit must be a positive integer (max 200)',
          timestamp: Date.now(),
        });
      }
      limit = Math.min(parseInt(query.limit, 10), 200);
    }

    let offset = 0;
    if (query.offset !== undefined) {
      if (!STRICT_NON_NEG_INT.test(query.offset)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_OFFSET',
          message: 'offset must be a non-negative integer',
          timestamp: Date.now(),
        });
      }
      offset = parseInt(query.offset, 10);
    }

    let acknowledged: boolean | undefined;
    if (query.acknowledged !== undefined) {
      if (query.acknowledged === 'true') {
        acknowledged = true;
      } else if (query.acknowledged === 'false') {
        acknowledged = false;
      } else {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_ACKNOWLEDGED',
          message: 'acknowledged must be "true" or "false"',
          timestamp: Date.now(),
        });
      }
    }

    let type: AlertType | undefined;
    if (query.type !== undefined) {
      if (!VALID_ALERT_TYPES.has(query.type as AlertType)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_TYPE',
          message: `type must be one of: ${ALL_ALERT_TYPES.join(', ')}`,
          timestamp: Date.now(),
        });
      }
      type = query.type as AlertType;
    }

    let severity: AlertSeverity | undefined;
    if (query.severity !== undefined) {
      if (!VALID_ALERT_SEVERITIES.has(query.severity as AlertSeverity)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_SEVERITY',
          message: 'severity must be "INFO", "WARNING", or "CRITICAL"',
          timestamp: Date.now(),
        });
      }
      severity = query.severity as AlertSeverity;
    }

    try {
      const result = queryAlerts({ limit, offset, acknowledged, type, severity });
      return {
        status: 'success',
        data: result.data,
        pagination: {
          limit: result.limit,
          offset: result.offset,
          total: result.total,
          hasMore: result.hasMore,
        },
        unacknowledgedCount: result.unacknowledgedCount,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve alerts',
        timestamp: Date.now(),
      });
    }
  });

  fastify.patch('/api/alerts/acknowledge-all', async (_request, reply) => {
    try {
      const updated = acknowledgeAllAlerts(Date.now());
      return {
        status: 'success',
        updated,
        unacknowledgedCount: getUnacknowledgedAlertCount(),
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to acknowledge alerts',
        timestamp: Date.now(),
      });
    }
  });

  fastify.patch('/api/alerts/:id/acknowledge', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id || !STRICT_POS_INT.test(id)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ALERT_ID',
        message: 'A valid positive integer alert id is required',
        timestamp: Date.now(),
      });
    }

    const alertId = parseInt(id, 10);
    if (!Number.isSafeInteger(alertId) || alertId <= 0) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ALERT_ID',
        message: 'A valid positive integer alert id is required',
        timestamp: Date.now(),
      });
    }

    try {
      const alert = acknowledgeAlertById(alertId, Date.now());
      if (!alert) {
        return reply.status(404).send({
          status: 'error',
          code: 'ALERT_NOT_FOUND',
          message: 'Alert not found',
          timestamp: Date.now(),
        });
      }

      return {
        status: 'success',
        data: alert,
        unacknowledgedCount: getUnacknowledgedAlertCount(),
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to acknowledge alert',
        timestamp: Date.now(),
      });
    }
  });

  // ──────────────────────────────────────────────────────────
  // Alert Rules API (configurable monitoring thresholds)
  // ──────────────────────────────────────────────────────────

  function validateRuleThreshold(type: ThresholdAlertType, threshold: unknown): string | null {
    if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
      return 'threshold must be a finite number';
    }
    if (threshold <= 0) {
      return 'threshold must be greater than 0';
    }
    const maxByType: Record<ThresholdAlertType, number> = {
      HIGH_ALTITUDE: 150000,
      LOW_ALTITUDE: 100000,
      HIGH_GROUND_SPEED: 3000,
      HIGH_CLIMB_RATE: 30000,
      HIGH_DESCENT_RATE: 30000,
    };
    if (threshold > maxByType[type]) {
      return `threshold for ${type} must be <= ${maxByType[type]}`;
    }
    return null;
  }

  fastify.get('/api/alert-rules', async (_request, reply) => {
    try {
      const rules = getAlertRules();
      return {
        status: 'success',
        count: rules.length,
        note: 'User-configurable monitoring thresholds — not aviation regulations.',
        data: rules,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve alert rules',
        timestamp: Date.now(),
      });
    }
  });

  fastify.post('/api/alert-rules', async (request, reply) => {
    const body = request.body as Record<string, unknown> | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_RULE',
        message: 'Rule payload must be an object',
        timestamp: Date.now(),
      });
    }

    const rawType = body.type;
    if (typeof rawType !== 'string' || !VALID_THRESHOLD_TYPES.has(rawType as ThresholdAlertType)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_RULE_TYPE',
        message: `type must be one of: ${THRESHOLD_ALERT_TYPES.join(', ')}`,
        timestamp: Date.now(),
      });
    }
    const ruleType = rawType as ThresholdAlertType;

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_RULE',
        message: 'Rule name is required (max 80 characters)',
        timestamp: Date.now(),
      });
    }

    const thresholdError = validateRuleThreshold(ruleType, body.threshold);
    if (thresholdError) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_THRESHOLD',
        message: thresholdError,
        timestamp: Date.now(),
      });
    }

    const expectedUnit = RULE_ALLOWED_UNITS[ruleType];
    const unit = body.unit === undefined ? expectedUnit : body.unit;
    if (typeof unit !== 'string' || !VALID_ALERT_UNITS.has(unit as AlertUnit) || unit !== expectedUnit) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_UNIT',
        message: `unit for ${ruleType} must be "${expectedUnit}"`,
        timestamp: Date.now(),
      });
    }

    const severity = body.severity === undefined ? 'WARNING' : body.severity;
    if (typeof severity !== 'string' || !VALID_ALERT_SEVERITIES.has(severity as AlertSeverity)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_SEVERITY',
        message: 'severity must be "INFO", "WARNING", or "CRITICAL"',
        timestamp: Date.now(),
      });
    }

    const enabled = body.enabled === undefined ? false : body.enabled;
    if (typeof enabled !== 'boolean') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_RULE',
        message: 'enabled must be a boolean',
        timestamp: Date.now(),
      });
    }

    const id =
      typeof body.id === 'string' && body.id.trim() !== '' && body.id.length <= 128
        ? body.id.trim()
        : `rule-${ruleType.toLowerCase().replace(/_/g, '-')}`;

    try {
      const existingByType = getAlertRuleByType(ruleType);
      if (existingByType) {
        return reply.status(409).send({
          status: 'error',
          code: 'RULE_EXISTS',
          message: `A rule for ${ruleType} already exists`,
          timestamp: Date.now(),
        });
      }
      const created = createAlertRule(
        {
          id,
          type: ruleType,
          name,
          enabled,
          threshold: body.threshold as number,
          unit: unit as AlertUnit,
          severity: severity as AlertSeverity,
        },
        Date.now(),
      );
      return reply.status(201).send({
        status: 'success',
        data: created,
        timestamp: Date.now(),
      });
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to create alert rule',
        timestamp: Date.now(),
      });
    }
  });

  fastify.patch('/api/alert-rules/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id || id.trim() === '') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_RULE_ID',
        message: 'A valid rule id is required',
        timestamp: Date.now(),
      });
    }

    const body = request.body as Record<string, unknown> | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_RULE',
        message: 'Update payload must be an object',
        timestamp: Date.now(),
      });
    }

    try {
      const existing = getAlertRuleById(id);
      if (!existing) {
        return reply.status(404).send({
          status: 'error',
          code: 'RULE_NOT_FOUND',
          message: 'Alert rule not found',
          timestamp: Date.now(),
        });
      }

      const patch: AlertRulePatch = {};

      if (body.name !== undefined) {
        if (typeof body.name !== 'string' || body.name.trim() === '' || body.name.trim().length > 80) {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_RULE',
            message: 'Rule name must be a non-empty string (max 80 characters)',
            timestamp: Date.now(),
          });
        }
        patch.name = body.name.trim();
      }

      if (body.enabled !== undefined) {
        if (typeof body.enabled !== 'boolean') {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_RULE',
            message: 'enabled must be a boolean',
            timestamp: Date.now(),
          });
        }
        patch.enabled = body.enabled;
      }

      if (body.threshold !== undefined) {
        const thresholdError = validateRuleThreshold(existing.type, body.threshold);
        if (thresholdError) {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_THRESHOLD',
            message: thresholdError,
            timestamp: Date.now(),
          });
        }
        patch.threshold = body.threshold as number;
      }

      if (body.unit !== undefined) {
        const expectedUnit = RULE_ALLOWED_UNITS[existing.type];
        if (
          typeof body.unit !== 'string' ||
          !VALID_ALERT_UNITS.has(body.unit as AlertUnit) ||
          body.unit !== expectedUnit
        ) {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_UNIT',
            message: `unit for ${existing.type} must be "${expectedUnit}"`,
            timestamp: Date.now(),
          });
        }
        patch.unit = body.unit as AlertUnit;
      }

      if (body.severity !== undefined) {
        if (
          typeof body.severity !== 'string' ||
          !VALID_ALERT_SEVERITIES.has(body.severity as AlertSeverity)
        ) {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_SEVERITY',
            message: 'severity must be "INFO", "WARNING", or "CRITICAL"',
            timestamp: Date.now(),
          });
        }
        patch.severity = body.severity as AlertSeverity;
      }

      const updated = updateAlertRule(id, patch, Date.now());
      return {
        status: 'success',
        data: updated,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to update alert rule',
        timestamp: Date.now(),
      });
    }
  });

  // ──────────────────────────────────────────────────────────
  // Monitoring Zones API (backend persistence & sync)
  // ──────────────────────────────────────────────────────────

  function validateZoneBounds(
    south: unknown,
    west: unknown,
    north: unknown,
    east: unknown,
  ): string | null {
    if (
      typeof south !== 'number' ||
      typeof west !== 'number' ||
      typeof north !== 'number' ||
      typeof east !== 'number' ||
      !Number.isFinite(south) ||
      !Number.isFinite(west) ||
      !Number.isFinite(north) ||
      !Number.isFinite(east)
    ) {
      return 'south, west, north, and east must be finite numbers';
    }
    if (south < -90 || north > 90) return 'Latitude must be between -90 and 90';
    if (west < -180 || east > 180) return 'Longitude must be between -180 and 180';
    if (south >= north) return 'south must be less than north';
    if (west >= east) return 'west must be less than east';
    return null;
  }

  function parseZoneInput(raw: unknown): { zone?: MonitoringZoneInput; error?: string } {
    if (typeof raw !== 'object' || raw === null) {
      return { error: 'Zone payload must be an object' };
    }
    const obj = raw as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name || name.length > 120) {
      return { error: 'Zone name is required (max 120 characters)' };
    }
    const boundsError = validateZoneBounds(obj.south, obj.west, obj.north, obj.east);
    if (boundsError) return { error: boundsError };

    const id =
      typeof obj.id === 'string' && obj.id.trim() !== '' && obj.id.length <= 128
        ? obj.id.trim()
        : crypto.randomUUID();
    const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
    const createdAt =
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) && obj.createdAt >= 0
        ? Math.round(obj.createdAt)
        : Date.now();

    return {
      zone: {
        id,
        name,
        south: obj.south as number,
        west: obj.west as number,
        north: obj.north as number,
        east: obj.east as number,
        enabled,
        createdAt,
      },
    };
  }

  fastify.get('/api/zones', async (_request, reply) => {
    try {
      const zones = getMonitoringZones();
      return {
        status: 'success',
        count: zones.length,
        data: zones,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve monitoring zones',
        timestamp: Date.now(),
      });
    }
  });

  fastify.post('/api/zones/sync', async (request, reply) => {
    const body = request.body as { zones?: unknown } | null | undefined;
    if (!body || !Array.isArray(body.zones)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ZONES_PAYLOAD',
        message: 'zones array is required',
        timestamp: Date.now(),
      });
    }

    const validZones: MonitoringZoneInput[] = [];
    for (const item of body.zones) {
      const parsed = parseZoneInput(item);
      if (parsed.error || !parsed.zone) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_ZONE',
          message: parsed.error || 'Invalid zone entry',
          timestamp: Date.now(),
        });
      }
      validZones.push(parsed.zone);
    }

    try {
      const result = syncMonitoringZones(validZones, Date.now());
      return {
        status: 'success',
        imported: result.imported,
        count: result.zones.length,
        data: result.zones,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to synchronize monitoring zones',
        timestamp: Date.now(),
      });
    }
  });

  fastify.post('/api/zones', async (request, reply) => {
    const parsed = parseZoneInput(request.body);
    if (parsed.error || !parsed.zone) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ZONE',
        message: parsed.error || 'Invalid zone payload',
        timestamp: Date.now(),
      });
    }

    try {
      const existing = getMonitoringZoneById(parsed.zone.id);
      if (existing) {
        return reply.status(409).send({
          status: 'error',
          code: 'ZONE_EXISTS',
          message: 'A zone with this id already exists',
          timestamp: Date.now(),
        });
      }
      const created = createMonitoringZone(parsed.zone, Date.now());
      return reply.status(201).send({
        status: 'success',
        data: created,
        timestamp: Date.now(),
      });
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to create monitoring zone',
        timestamp: Date.now(),
      });
    }
  });

  fastify.patch('/api/zones/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id || id.trim() === '') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ZONE_ID',
        message: 'A valid zone id is required',
        timestamp: Date.now(),
      });
    }

    const body = request.body as Record<string, unknown> | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ZONE',
        message: 'Update payload must be an object',
        timestamp: Date.now(),
      });
    }

    try {
      const existing = getMonitoringZoneById(id);
      if (!existing) {
        return reply.status(404).send({
          status: 'error',
          code: 'ZONE_NOT_FOUND',
          message: 'Zone not found',
          timestamp: Date.now(),
        });
      }

      const patch: MonitoringZonePatch = {};
      if (body.name !== undefined) {
        if (typeof body.name !== 'string' || body.name.trim() === '' || body.name.trim().length > 120) {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_ZONE',
            message: 'Zone name must be a non-empty string (max 120 characters)',
            timestamp: Date.now(),
          });
        }
        patch.name = body.name.trim();
      }
      if (body.enabled !== undefined) {
        if (typeof body.enabled !== 'boolean') {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_ZONE',
            message: 'enabled must be a boolean',
            timestamp: Date.now(),
          });
        }
        patch.enabled = body.enabled;
      }

      const hasBoundsUpdate =
        body.south !== undefined ||
        body.west !== undefined ||
        body.north !== undefined ||
        body.east !== undefined;

      if (hasBoundsUpdate) {
        const nextSouth = body.south !== undefined ? body.south : existing.south;
        const nextWest = body.west !== undefined ? body.west : existing.west;
        const nextNorth = body.north !== undefined ? body.north : existing.north;
        const nextEast = body.east !== undefined ? body.east : existing.east;
        const boundsError = validateZoneBounds(nextSouth, nextWest, nextNorth, nextEast);
        if (boundsError) {
          return reply.status(400).send({
            status: 'error',
            code: 'INVALID_ZONE',
            message: boundsError,
            timestamp: Date.now(),
          });
        }
        patch.south = nextSouth as number;
        patch.west = nextWest as number;
        patch.north = nextNorth as number;
        patch.east = nextEast as number;
      }

      const updated = updateMonitoringZone(id, patch, Date.now());
      return {
        status: 'success',
        data: updated,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to update monitoring zone',
        timestamp: Date.now(),
      });
    }
  });

  fastify.delete('/api/zones/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id || id.trim() === '') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ZONE_ID',
        message: 'A valid zone id is required',
        timestamp: Date.now(),
      });
    }

    try {
      const deleted = deleteMonitoringZone(id);
      if (!deleted) {
        return reply.status(404).send({
          status: 'error',
          code: 'ZONE_NOT_FOUND',
          message: 'Zone not found',
          timestamp: Date.now(),
        });
      }
      return {
        status: 'success',
        deleted: true,
        id,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to delete monitoring zone',
        timestamp: Date.now(),
      });
    }
  });

  // ──────────────────────────────────────────────────────────
  // Incidents API (Phase 6.4)
  // ──────────────────────────────────────────────────────────

  const VALID_INCIDENT_STATUSES = new Set<IncidentStatus>(INCIDENT_STATUSES);

  function parseIncidentQueryParams(query: {
    search?: string | undefined;
    status?: string | undefined;
    severity?: string | undefined;
    limit?: string | undefined;
    offset?: string | undefined;
  }) {
    let limit = 50;
    if (query.limit !== undefined) {
      if (!STRICT_POS_INT.test(query.limit)) {
        return { error: { code: 'INVALID_LIMIT', message: 'limit must be a positive integer (max 200)' } };
      }
      limit = Math.min(parseInt(query.limit, 10), 200);
    }

    let offset = 0;
    if (query.offset !== undefined) {
      if (!STRICT_NON_NEG_INT.test(query.offset)) {
        return { error: { code: 'INVALID_OFFSET', message: 'offset must be a non-negative integer' } };
      }
      offset = parseInt(query.offset, 10);
    }

    let status: IncidentStatus | undefined;
    if (query.status !== undefined) {
      if (!VALID_INCIDENT_STATUSES.has(query.status as IncidentStatus)) {
        return {
          error: {
            code: 'INVALID_STATUS',
            message: `status must be one of: ${INCIDENT_STATUSES.join(', ')}`,
          },
        };
      }
      status = query.status as IncidentStatus;
    }

    let severity: AlertSeverity | undefined;
    if (query.severity !== undefined) {
      if (!VALID_ALERT_SEVERITIES.has(query.severity as AlertSeverity)) {
        return {
          error: {
            code: 'INVALID_SEVERITY',
            message: 'severity must be "INFO", "WARNING", or "CRITICAL"',
          },
        };
      }
      severity = query.severity as AlertSeverity;
    }

    const search = typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined;
    return { params: { search, status, severity, limit, offset } };
  }

  fastify.get('/api/incidents', async (request, reply) => {
    const parsed = parseIncidentQueryParams((request.query || {}) as Record<string, string>);
    if (parsed.error || !parsed.params) {
      return reply.status(400).send({
        status: 'error',
        code: parsed.error?.code ?? 'INVALID_QUERY',
        message: parsed.error?.message ?? 'Invalid query parameters',
        timestamp: Date.now(),
      });
    }

    try {
      const result = queryIncidents(parsed.params);
      return {
        status: 'success',
        data: result.data,
        counts: result.counts,
        pagination: {
          limit: result.limit,
          offset: result.offset,
          total: result.total,
          hasMore: result.hasMore,
        },
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve incidents',
        timestamp: Date.now(),
      });
    }
  });

  fastify.get('/api/incidents/export', async (request, reply) => {
    const query = (request.query || {}) as Record<string, string>;
    const format = (query.format ?? 'json').toLowerCase();
    if (format !== 'json' && format !== 'csv') {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_FORMAT',
        message: 'format must be "json" or "csv"',
        timestamp: Date.now(),
      });
    }

    const parsed = parseIncidentQueryParams({
      search: query.search,
      status: query.status,
      severity: query.severity,
      limit: '200',
      offset: '0',
    });
    if (parsed.error || !parsed.params) {
      return reply.status(400).send({
        status: 'error',
        code: parsed.error?.code ?? 'INVALID_QUERY',
        message: parsed.error?.message ?? 'Invalid query parameters',
        timestamp: Date.now(),
      });
    }

    try {
      const result = queryIncidents(parsed.params);
      if (format === 'csv') {
        const csv = formatIncidentsCsv(result.data);
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', 'attachment; filename="skygrid-incidents.csv"')
          .send(csv);
      }

      return reply
        .header('Content-Disposition', 'attachment; filename="skygrid-incidents.json"')
        .send({
          status: 'success',
          exportedAt: new Date().toISOString(),
          count: result.data.length,
          data: result.data,
        });
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to export incidents',
        timestamp: Date.now(),
      });
    }
  });

  fastify.get('/api/incidents/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id || !STRICT_POS_INT.test(id)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_INCIDENT_ID',
        message: 'A valid positive integer incident id is required',
        timestamp: Date.now(),
      });
    }

    try {
      const detail = getIncidentDetail(parseInt(id, 10));
      if (!detail) {
        return reply.status(404).send({
          status: 'error',
          code: 'INCIDENT_NOT_FOUND',
          message: 'Incident not found',
          timestamp: Date.now(),
        });
      }
      return {
        status: 'success',
        data: detail,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve incident detail',
        timestamp: Date.now(),
      });
    }
  });

  fastify.patch('/api/incidents/:id/status', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id || !STRICT_POS_INT.test(id)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_INCIDENT_ID',
        message: 'A valid positive integer incident id is required',
        timestamp: Date.now(),
      });
    }

    const body = request.body as { status?: unknown } | null | undefined;
    if (
      !body ||
      typeof body.status !== 'string' ||
      !VALID_INCIDENT_STATUSES.has(body.status as IncidentStatus)
    ) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_STATUS',
        message: `status must be one of: ${INCIDENT_STATUSES.join(', ')}`,
        timestamp: Date.now(),
      });
    }

    try {
      const updated = updateIncidentStatus(
        parseInt(id, 10),
        body.status as IncidentStatus,
        Date.now(),
      );
      if (!updated) {
        return reply.status(404).send({
          status: 'error',
          code: 'INCIDENT_NOT_FOUND',
          message: 'Incident not found',
          timestamp: Date.now(),
        });
      }
      return {
        status: 'success',
        data: updated,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to update incident status',
        timestamp: Date.now(),
      });
    }
  });

  // ──────────────────────────────────────────────────────────
  // Flight Replay API (Phase 7 — read-only)
  // ──────────────────────────────────────────────────────────

  fastify.get('/api/replay/aircraft', async (request, reply) => {
    const query = (request.query || {}) as { limit?: string };
    let limit = 100;
    if (query.limit !== undefined) {
      if (!STRICT_POS_INT.test(query.limit)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_LIMIT',
          message: 'limit must be a positive integer (max 500)',
          timestamp: Date.now(),
        });
      }
      limit = Math.min(parseInt(query.limit, 10), 500);
    }

    try {
      const aircraft = listReplayAircraft(limit);
      return {
        status: 'success',
        count: aircraft.length,
        data: aircraft,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to list replay aircraft',
        timestamp: Date.now(),
      });
    }
  });

  fastify.get('/api/replay/:icao24', async (request, reply) => {
    const { icao24 } = request.params as { icao24: string };
    if (!icao24 || typeof icao24 !== 'string' || icao24.trim() === '' || !/^[a-zA-Z0-9]{1,12}$/.test(icao24.trim())) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_ICAO',
        message: 'A valid alphanumeric icao24 or callsign parameter is required',
        timestamp: Date.now(),
      });
    }

    const query = (request.query || {}) as {
      window?: string;
      limit?: string;
      offset?: string;
      gapThreshold?: string;
    };

    let windowSeconds = 3600;
    if (query.window !== undefined) {
      if (!STRICT_NON_NEG_INT.test(query.window)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_WINDOW',
          message: 'window must be a non-negative integer in seconds (0 = all history)',
          timestamp: Date.now(),
        });
      }
      const parsed = parseInt(query.window, 10);
      if (parsed > 7 * 86400) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_WINDOW',
          message: 'window must be <= 604800 seconds',
          timestamp: Date.now(),
        });
      }
      windowSeconds = parsed;
    }

    let limit = 500;
    if (query.limit !== undefined) {
      if (!STRICT_POS_INT.test(query.limit)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_LIMIT',
          message: 'limit must be a positive integer (max 2000)',
          timestamp: Date.now(),
        });
      }
      limit = Math.min(parseInt(query.limit, 10), 2000);
    }

    let offset = 0;
    if (query.offset !== undefined) {
      if (!STRICT_NON_NEG_INT.test(query.offset)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_OFFSET',
          message: 'offset must be a non-negative integer',
          timestamp: Date.now(),
        });
      }
      offset = parseInt(query.offset, 10);
    }

    let gapThresholdSec = 300;
    if (query.gapThreshold !== undefined) {
      if (!STRICT_POS_INT.test(query.gapThreshold)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_GAP_THRESHOLD',
          message: 'gapThreshold must be a positive integer in seconds',
          timestamp: Date.now(),
        });
      }
      gapThresholdSec = Math.min(Math.max(30, parseInt(query.gapThreshold, 10)), 86400);
    }

    try {
      const result = getReplayData(icao24, {
        windowSeconds,
        limit,
        offset,
        gapThresholdSec,
      });
      return {
        status: 'success',
        ...result,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve replay data',
        timestamp: Date.now(),
      });
    }
  });

  // ──────────────────────────────────────────────────────────
  // Experimental Airspace Conflict Intelligence API (Phase 8)
  // ──────────────────────────────────────────────────────────

  const VALID_CONFLICT_STATUSES = new Set<ConflictStatus>(['ACTIVE', 'RESOLVED']);

  fastify.get('/api/conflicts', async (request, reply) => {
    const query = (request.query || {}) as {
      status?: string;
      severity?: string;
      acknowledged?: string;
      icao24?: string;
      limit?: string;
      offset?: string;
    };

    let limit = 50;
    if (query.limit !== undefined) {
      if (!STRICT_POS_INT.test(query.limit)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_LIMIT',
          message: 'limit must be a positive integer (max 200)',
          timestamp: Date.now(),
        });
      }
      limit = Math.min(parseInt(query.limit, 10), 200);
    }

    let offset = 0;
    if (query.offset !== undefined) {
      if (!STRICT_NON_NEG_INT.test(query.offset)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_OFFSET',
          message: 'offset must be a non-negative integer',
          timestamp: Date.now(),
        });
      }
      offset = parseInt(query.offset, 10);
    }

    let status: ConflictStatus | undefined;
    if (query.status !== undefined) {
      if (!VALID_CONFLICT_STATUSES.has(query.status as ConflictStatus)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_STATUS',
          message: 'status must be "ACTIVE" or "RESOLVED"',
          timestamp: Date.now(),
        });
      }
      status = query.status as ConflictStatus;
    }

    let severity: AlertSeverity | undefined;
    if (query.severity !== undefined) {
      if (!VALID_ALERT_SEVERITIES.has(query.severity as AlertSeverity)) {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_SEVERITY',
          message: 'severity must be "INFO", "WARNING", or "CRITICAL"',
          timestamp: Date.now(),
        });
      }
      severity = query.severity as AlertSeverity;
    }

    let acknowledged: boolean | undefined;
    if (query.acknowledged !== undefined) {
      if (query.acknowledged === 'true') acknowledged = true;
      else if (query.acknowledged === 'false') acknowledged = false;
      else {
        return reply.status(400).send({
          status: 'error',
          code: 'INVALID_ACKNOWLEDGED',
          message: 'acknowledged must be "true" or "false"',
          timestamp: Date.now(),
        });
      }
    }

    try {
      const result = queryConflictEvents({
        status,
        severity,
        acknowledged,
        icao24: query.icao24,
        limit,
        offset,
      });
      return {
        status: 'success',
        experimental: true,
        disclaimer:
          'Experimental, non-operational proximity intelligence. Not a certified aviation safety or collision-avoidance system.',
        data: result.data,
        activeCount: result.activeCount,
        unacknowledgedCount: result.unacknowledgedCount,
        pagination: {
          limit: result.limit,
          offset: result.offset,
          total: result.total,
          hasMore: result.hasMore,
        },
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to retrieve conflict events',
        timestamp: Date.now(),
      });
    }
  });

  fastify.patch('/api/conflicts/:id/acknowledge', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id || !STRICT_POS_INT.test(id)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_CONFLICT_ID',
        message: 'A valid positive integer conflict event id is required',
        timestamp: Date.now(),
      });
    }

    try {
      const updated = acknowledgeConflictEvent(parseInt(id, 10), Date.now());
      if (!updated) {
        return reply.status(404).send({
          status: 'error',
          code: 'CONFLICT_NOT_FOUND',
          message: 'Conflict event not found',
          timestamp: Date.now(),
        });
      }
      return {
        status: 'success',
        data: updated,
        timestamp: Date.now(),
      };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({
        status: 'error',
        code: 'DATABASE_ERROR',
        message: 'Failed to acknowledge conflict event',
        timestamp: Date.now(),
      });
    }
  });

  // ──────────────────────────────────────────────────────────
  // Investigations & Intelligence Reports API (Phase 9)
  // ──────────────────────────────────────────────────────────

  const VALID_CASE_STATUSES = new Set<CaseStatus>(CASE_STATUSES);
  const VALID_CASE_PRIORITIES = new Set<CasePriority>(CASE_PRIORITIES);
  const VALID_EVIDENCE_TYPES = new Set<EvidenceType>(EVIDENCE_TYPES);
  const VALID_SOURCE_KINDS = new Set<EvidenceSourceKind>(EVIDENCE_SOURCE_KINDS);

  function parsePositiveId(raw: string): number | null {
    if (!raw || !STRICT_POS_INT.test(raw)) return null;
    const n = parseInt(raw, 10);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  fastify.get('/api/investigations', async (request, reply) => {
    const query = (request.query || {}) as {
      search?: string;
      status?: string;
      priority?: string;
      limit?: string;
      offset?: string;
    };

    let limit = 50;
    if (query.limit !== undefined) {
      if (!STRICT_POS_INT.test(query.limit)) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_LIMIT', message: 'limit must be a positive integer (max 200)', timestamp: Date.now() });
      }
      limit = Math.min(parseInt(query.limit, 10), 200);
    }

    let offset = 0;
    if (query.offset !== undefined) {
      if (!STRICT_NON_NEG_INT.test(query.offset)) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_OFFSET', message: 'offset must be a non-negative integer', timestamp: Date.now() });
      }
      offset = parseInt(query.offset, 10);
    }

    let status: CaseStatus | undefined;
    if (query.status !== undefined) {
      if (!VALID_CASE_STATUSES.has(query.status as CaseStatus)) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_STATUS', message: `status must be one of: ${CASE_STATUSES.join(', ')}`, timestamp: Date.now() });
      }
      status = query.status as CaseStatus;
    }

    let priority: CasePriority | undefined;
    if (query.priority !== undefined) {
      if (!VALID_CASE_PRIORITIES.has(query.priority as CasePriority)) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_PRIORITY', message: `priority must be one of: ${CASE_PRIORITIES.join(', ')}`, timestamp: Date.now() });
      }
      priority = query.priority as CasePriority;
    }

    try {
      const result = queryInvestigationCases({
        search: query.search,
        status,
        priority,
        limit,
        offset,
      });
      return { status: 'success', ...result, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to retrieve investigations', timestamp: Date.now() });
    }
  });

  fastify.post('/api/investigations', async (request, reply) => {
    const body = request.body as Record<string, unknown> | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.status(400).send({ status: 'error', code: 'INVALID_BODY', message: 'Request body must be an object', timestamp: Date.now() });
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 160) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_TITLE', message: 'title is required (max 160 characters)', timestamp: Date.now() });
    }

    const description = body.description === undefined ? '' : typeof body.description === 'string' ? body.description.slice(0, 4000) : null;
    if (description === null) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_DESCRIPTION', message: 'description must be a string', timestamp: Date.now() });
    }

    const priority = body.priority === undefined ? 'MEDIUM' : body.priority;
    if (typeof priority !== 'string' || !VALID_CASE_PRIORITIES.has(priority as CasePriority)) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_PRIORITY', message: `priority must be one of: ${CASE_PRIORITIES.join(', ')}`, timestamp: Date.now() });
    }

    const tags = body.tags === undefined ? [] : Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === 'string') : null;
    if (tags === null) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_TAGS', message: 'tags must be an array of strings', timestamp: Date.now() });
    }

    try {
      const created = createInvestigationCase({ title, description, priority: priority as CasePriority, tags }, Date.now());
      return reply.status(201).send({ status: 'success', data: created, timestamp: Date.now() });
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to create investigation', timestamp: Date.now() });
    }
  });

  fastify.get('/api/investigations/:id', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'A valid positive integer case id is required', timestamp: Date.now() });
    }

    try {
      const c = getInvestigationCaseById(id);
      if (!c) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      return { status: 'success', data: c, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to retrieve investigation', timestamp: Date.now() });
    }
  });

  fastify.patch('/api/investigations/:id', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'A valid positive integer case id is required', timestamp: Date.now() });
    }

    const body = request.body as Record<string, unknown> | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.status(400).send({ status: 'error', code: 'INVALID_BODY', message: 'Update body must be an object', timestamp: Date.now() });
    }

    const patch: UpdateCaseInput = {};
    if (body.title !== undefined) {
      if (typeof body.title !== 'string' || body.title.trim() === '' || body.title.trim().length > 160) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_TITLE', message: 'title must be a non-empty string (max 160 chars)', timestamp: Date.now() });
      }
      patch.title = body.title.trim();
    }
    if (body.description !== undefined) {
      if (typeof body.description !== 'string' || body.description.length > 4000) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_DESCRIPTION', message: 'description must be a string (max 4000 chars)', timestamp: Date.now() });
      }
      patch.description = body.description;
    }
    if (body.status !== undefined) {
      if (typeof body.status !== 'string' || !VALID_CASE_STATUSES.has(body.status as CaseStatus)) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_STATUS', message: `status must be one of: ${CASE_STATUSES.join(', ')}`, timestamp: Date.now() });
      }
      patch.status = body.status as CaseStatus;
    }
    if (body.priority !== undefined) {
      if (typeof body.priority !== 'string' || !VALID_CASE_PRIORITIES.has(body.priority as CasePriority)) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_PRIORITY', message: `priority must be one of: ${CASE_PRIORITIES.join(', ')}`, timestamp: Date.now() });
      }
      patch.priority = body.priority as CasePriority;
    }
    if (body.tags !== undefined) {
      if (!Array.isArray(body.tags)) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_TAGS', message: 'tags must be an array of strings', timestamp: Date.now() });
      }
      patch.tags = body.tags.filter((t): t is string => typeof t === 'string');
    }

    try {
      const updated = updateInvestigationCase(id, patch, Date.now());
      if (!updated) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      return { status: 'success', data: updated, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to update investigation', timestamp: Date.now() });
    }
  });

  fastify.get('/api/investigations/:id/evidence', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }
    try {
      if (!getInvestigationCaseById(id)) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      const data = listCaseEvidence(id);
      return { status: 'success', count: data.length, data, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to retrieve evidence', timestamp: Date.now() });
    }
  });

  fastify.post('/api/investigations/:id/evidence', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }

    const body = request.body as Record<string, unknown> | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.status(400).send({ status: 'error', code: 'INVALID_BODY', message: 'Evidence body must be an object', timestamp: Date.now() });
    }

    if (typeof body.evidenceType !== 'string' || !VALID_EVIDENCE_TYPES.has(body.evidenceType as EvidenceType)) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_EVIDENCE_TYPE', message: `evidenceType must be one of: ${EVIDENCE_TYPES.join(', ')}`, timestamp: Date.now() });
    }
    const sourceRef = typeof body.sourceRef === 'string' ? body.sourceRef.trim() : '';
    if (!sourceRef || sourceRef.length > 200) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_SOURCE_REF', message: 'sourceRef is required (max 200 chars)', timestamp: Date.now() });
    }
    if (body.sourceKind !== undefined && (typeof body.sourceKind !== 'string' || !VALID_SOURCE_KINDS.has(body.sourceKind as EvidenceSourceKind))) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_SOURCE_KIND', message: `sourceKind must be one of: ${EVIDENCE_SOURCE_KINDS.join(', ')}`, timestamp: Date.now() });
    }

    try {
      const result = addCaseEvidence(
        id,
        {
          evidenceType: body.evidenceType as EvidenceType,
          sourceRef,
          ...(body.sourceKind ? { sourceKind: body.sourceKind as EvidenceSourceKind } : {}),
          aircraftIcao24: typeof body.aircraftIcao24 === 'string' ? body.aircraftIcao24 : null,
          observedAt: typeof body.observedAt === 'number' && Number.isFinite(body.observedAt) ? Math.round(body.observedAt) : null,
          observedEndAt: typeof body.observedEndAt === 'number' && Number.isFinite(body.observedEndAt) ? Math.round(body.observedEndAt) : null,
          description: typeof body.description === 'string' ? body.description.slice(0, 2000) : '',
          ...(typeof body.provenance === 'string' ? { provenance: body.provenance.slice(0, 200) } : {}),
          dataQuality: typeof body.dataQuality === 'string' ? body.dataQuality.slice(0, 40) : null,
          snapshot: body.snapshot && typeof body.snapshot === 'object' ? (body.snapshot as Record<string, unknown>) : null,
        },
        Date.now(),
      );
      if (!result) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      if (result.duplicate) {
        return reply.status(409).send({ status: 'error', code: 'DUPLICATE_EVIDENCE', message: 'This evidence record is already attached to the case', data: result.evidence, timestamp: Date.now() });
      }
      return reply.status(201).send({ status: 'success', data: result.evidence, timestamp: Date.now() });
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to attach evidence', timestamp: Date.now() });
    }
  });

  fastify.get('/api/investigations/:id/notes', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }
    try {
      if (!getInvestigationCaseById(id)) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      const data = listCaseNotes(id);
      return { status: 'success', count: data.length, data, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to retrieve notes', timestamp: Date.now() });
    }
  });

  fastify.post('/api/investigations/:id/notes', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }
    const body = request.body as { content?: unknown; pinned?: unknown } | null | undefined;
    const content = typeof body?.content === 'string' ? body.content.trim() : '';
    if (!content || content.length > 4000) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_NOTE', message: 'content is required (max 4000 chars)', timestamp: Date.now() });
    }
    const pinned = typeof body?.pinned === 'boolean' ? body.pinned : false;

    try {
      const note = addCaseNote(id, content, pinned, Date.now());
      if (!note) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      return reply.status(201).send({ status: 'success', data: note, timestamp: Date.now() });
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to add note', timestamp: Date.now() });
    }
  });

  fastify.patch('/api/investigations/:id/notes/:noteId', async (request, reply) => {
    const params = request.params as { id: string; noteId: string };
    const id = parsePositiveId(params.id);
    const noteId = parsePositiveId(params.noteId);
    if (!id || !noteId) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_ID', message: 'Valid case and note IDs are required', timestamp: Date.now() });
    }

    const body = request.body as { content?: unknown; pinned?: unknown } | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.status(400).send({ status: 'error', code: 'INVALID_BODY', message: 'Update body must be an object', timestamp: Date.now() });
    }
    const patch: { content?: string; pinned?: boolean } = {};
    if (body.content !== undefined) {
      if (typeof body.content !== 'string' || body.content.trim() === '' || body.content.length > 4000) {
        return reply.status(400).send({ status: 'error', code: 'INVALID_NOTE', message: 'content must be non-empty (max 4000 chars)', timestamp: Date.now() });
      }
      patch.content = body.content.trim();
    }
    if (body.pinned !== undefined) {
      if (typeof body.pinned !== 'boolean') {
        return reply.status(400).send({ status: 'error', code: 'INVALID_PINNED', message: 'pinned must be a boolean', timestamp: Date.now() });
      }
      patch.pinned = body.pinned;
    }

    try {
      const updated = updateCaseNote(id, noteId, patch, Date.now());
      if (!updated) {
        return reply.status(404).send({ status: 'error', code: 'NOTE_NOT_FOUND', message: 'Note not found', timestamp: Date.now() });
      }
      return { status: 'success', data: updated, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to update note', timestamp: Date.now() });
    }
  });

  fastify.get('/api/investigations/:id/timeline', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }
    try {
      if (!getInvestigationCaseById(id)) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      const data = buildCaseTimeline(id);
      return { status: 'success', count: data.length, data, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to build timeline', timestamp: Date.now() });
    }
  });

  fastify.get('/api/investigations/:id/activity', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }
    try {
      if (!getInvestigationCaseById(id)) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      const data = listCaseActivity(id, 200);
      return { status: 'success', count: data.length, data, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to retrieve activity', timestamp: Date.now() });
    }
  });

  fastify.get('/api/investigations/:id/summary', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }
    try {
      const summary = generateInvestigationSummary(id);
      if (!summary) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      return { status: 'success', data: summary, timestamp: Date.now() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to generate summary', timestamp: Date.now() });
    }
  });

  fastify.get('/api/investigations/:id/report', async (request, reply) => {
    const id = parsePositiveId((request.params as { id: string }).id);
    if (!id) {
      return reply.status(400).send({ status: 'error', code: 'INVALID_CASE_ID', message: 'Invalid case id', timestamp: Date.now() });
    }
    const format = ((request.query as { format?: string } | undefined)?.format ?? 'json').toLowerCase();
    if (!['json', 'html', 'evidence-csv', 'timeline-csv'].includes(format)) {
      return reply.status(400).send({
        status: 'error',
        code: 'INVALID_FORMAT',
        message: 'format must be "json", "html", "evidence-csv", or "timeline-csv"',
        timestamp: Date.now(),
      });
    }

    try {
      const payload = buildInvestigationReportPayload(id);
      if (!payload) {
        return reply.status(404).send({ status: 'error', code: 'CASE_NOT_FOUND', message: 'Investigation not found', timestamp: Date.now() });
      }
      const { c, summary, evidence, notes, timeline } = payload;

      if (format === 'html') {
        const html = buildPrintableHtmlReport(c, summary, evidence, notes, timeline);
        return reply.header('Content-Type', 'text/html; charset=utf-8').send(html);
      }
      if (format === 'evidence-csv') {
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="${c.caseRef}-evidence.csv"`)
          .send(buildEvidenceCsv(evidence));
      }
      if (format === 'timeline-csv') {
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="${c.caseRef}-timeline.csv"`)
          .send(buildTimelineCsv(timeline));
      }

      return reply
        .header('Content-Disposition', `attachment; filename="${c.caseRef}-report.json"`)
        .send({
          status: 'success',
          case: c,
          summary,
          evidence,
          notes,
          timeline,
          timestamp: Date.now(),
        });
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ status: 'error', code: 'DATABASE_ERROR', message: 'Failed to generate report', timestamp: Date.now() });
    }
  });

  return fastify;
}

export const fastify = buildServer();

const start = async () => {
  try {
    const port = parseInt(process.env.PORT || '3001', 10);
    await fastify.listen({ port, host: '0.0.0.0' });
    console.log(`Server listening on port ${port}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== 'test') {
  start();
}
