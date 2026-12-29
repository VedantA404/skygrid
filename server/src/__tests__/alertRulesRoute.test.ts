import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildServer } from '../index.js';
import { initDatabase, closeDatabase } from '../db.js';
import { processAircraftObservations } from '../alertEngine.js';
import type { FastifyInstance } from 'fastify';

describe('Alert Rules HTTP routes', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    closeDatabase();
    initDatabase(':memory:');
    app = buildServer();
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  it('lists all 5 seeded default rules with monitoring-threshold note', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/alert-rules' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('success');
    expect(body.count).toBe(5);
    expect(body.note).toContain('not aviation regulations');
    expect(body.data).toHaveLength(5);
  });

  it('updates rule threshold, enabled status, and severity', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/alert-rules/rule-high-altitude',
      payload: { enabled: true, threshold: 38000, unit: 'ft', severity: 'CRITICAL' },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.data.enabled).toBe(true);
    expect(body.data.threshold).toBe(38000);
    expect(body.data.severity).toBe('CRITICAL');
  });

  it('rejects invalid thresholds, mismatched units, invalid severity, and unknown IDs', async () => {
    const badThresholdCases = [0, -100, 'abc', null, 9999999];
    for (const threshold of badThresholdCases) {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/alert-rules/rule-high-altitude',
        payload: { threshold },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).code).toBe('INVALID_THRESHOLD');
    }

    const badUnit = await app.inject({
      method: 'PATCH',
      url: '/api/alert-rules/rule-high-altitude',
      payload: { unit: 'kt' },
    });
    expect(badUnit.statusCode).toBe(400);
    expect(JSON.parse(badUnit.body).code).toBe('INVALID_UNIT');

    const badSeverity = await app.inject({
      method: 'PATCH',
      url: '/api/alert-rules/rule-high-altitude',
      payload: { severity: 'SEVERE' },
    });
    expect(badSeverity.statusCode).toBe(400);
    expect(JSON.parse(badSeverity.body).code).toBe('INVALID_SEVERITY');

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/alert-rules/does-not-exist',
      payload: { enabled: true },
    });
    expect(missing.statusCode).toBe(404);
    expect(JSON.parse(missing.body).code).toBe('RULE_NOT_FOUND');
  });

  it('validates POST /api/alert-rules unsupported types and duplicate rules', async () => {
    const badType = await app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      payload: { type: 'NOT_A_RULE', name: 'Bad', threshold: 100 },
    });
    expect(badType.statusCode).toBe(400);
    expect(JSON.parse(badType.body).code).toBe('INVALID_RULE_TYPE');

    const dup = await app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      payload: { type: 'HIGH_ALTITUDE', name: 'Dup', threshold: 41000, unit: 'ft' },
    });
    expect(dup.statusCode).toBe(409);
    expect(JSON.parse(dup.body).code).toBe('RULE_EXISTS');
  });

  it('filters GET /api/alerts by threshold alert types and returns value metadata', async () => {
    await app.inject({
      method: 'PATCH',
      url: '/api/alert-rules/rule-high-ground-speed',
      payload: { enabled: true, threshold: 500, severity: 'WARNING' },
    });

    processAircraftObservations(
      [
        {
          icao24: 'aa1001',
          callsign: 'AIC101',
          originCountry: 'India',
          latitude: 19.05,
          longitude: 72.85,
          barometricAltitude: 10000,
          geometricAltitude: 10100,
          onGround: false,
          velocity: 280, // ~544 kt
          heading: 90,
          verticalRate: 0,
          lastContact: 1700000100,
          isDemo: false,
        },
      ],
      { source: 'live', upstreamStatus: 'ok' },
    );

    const res = await app.inject({ method: 'GET', url: '/api/alerts?type=HIGH_GROUND_SPEED' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.pagination.total).toBe(1);
    expect(body.data[0].observedValue).toBe(544);
    expect(body.data[0].thresholdValue).toBe(500);
    expect(body.data[0].unit).toBe('kt');
    expect(body.data[0].ruleId).toBe('rule-high-ground-speed');
  });
});
