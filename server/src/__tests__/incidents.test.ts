import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  initDatabase,
  closeDatabase,
  getDatabase,
  queryAlerts,
  acknowledgeAlertById,
} from '../db.js';
import {
  syncAlertsToIncidents,
  queryIncidents,
  getIncidentDetail,
  updateIncidentStatus,
  formatIncidentsCsv,
} from '../incidents.js';
import { buildServer } from '../index.js';
import type { FastifyInstance } from 'fastify';

function insertAlert(overrides: Partial<{
  icao: string;
  callsign: string | null;
  zoneId: string | null;
  zoneName: string | null;
  type: string;
  severity: string;
  message: string;
  occurredAt: number;
}> = {}): number {
  const db = getDatabase();
  const res = db
    .prepare(
      `INSERT INTO alerts (
         aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
         message, latitude, longitude, observed_value, threshold_value, unit,
         occurred_at, acknowledged, acknowledged_at
       ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 19.0, 72.8, NULL, NULL, NULL, ?, 0, NULL)`,
    )
    .run(
      overrides.icao ?? 'aa1001',
      overrides.callsign ?? 'AIC101',
      overrides.zoneId === undefined ? 'z1' : overrides.zoneId,
      overrides.zoneName === undefined ? 'Mumbai TMA' : overrides.zoneName,
      overrides.type ?? 'ZONE_ENTRY',
      overrides.severity ?? 'WARNING',
      overrides.message ?? 'Test alert',
      overrides.occurredAt ?? 1700000000000,
    );
  return Number(res.lastInsertRowid);
}

describe('Phase 6.4 Incident Management', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('groups related alerts by aircraft, zone, and time window without duplicating alerts', () => {
    const t0 = 1700000000000;
    const id1 = insertAlert({ occurredAt: t0, severity: 'INFO', type: 'ZONE_ENTRY' });
    insertAlert({ occurredAt: t0 + 5 * 60_000, severity: 'CRITICAL', type: 'HIGH_ALTITUDE' });
    // Different zone -> separate incident
    insertAlert({ zoneId: 'z2', zoneName: 'Pune Sector', occurredAt: t0 + 60_000 });
    // Same aircraft & zone, outside 30-min window -> separate incident
    insertAlert({ occurredAt: t0 + 60 * 60_000, severity: 'WARNING' });

    // Acknowledge original alert before sync -> must stay preserved
    acknowledgeAlertById(id1, t0 + 10_000);

    const sync1 = syncAlertsToIncidents(30 * 60_000, t0);
    expect(sync1.created).toBe(3);
    expect(sync1.attached).toBe(1);

    // Running sync again must be idempotent (no duplicate incidents)
    const sync2 = syncAlertsToIncidents(30 * 60_000, t0);
    expect(sync2.grouped).toBe(0);

    const list = queryIncidents();
    expect(list.total).toBe(3);
    // Highest severity first (CRITICAL escalated from INFO + CRITICAL)
    expect(list.data[0]?.severity).toBe('CRITICAL');
    expect(list.data[0]?.alertCount).toBe(2);

    // Original alert acknowledgement preserved
    expect(queryAlerts().data.find((a) => a.id === id1)?.acknowledged).toBe(true);
  });

  it('never attaches new alerts to RESOLVED or DISMISSED incidents', () => {
    const t0 = 1700000000000;
    insertAlert({ occurredAt: t0 });
    syncAlertsToIncidents();
    const firstId = queryIncidents().data[0]!.id;

    updateIncidentStatus(firstId, 'RESOLVED', t0 + 1000);

    insertAlert({ occurredAt: t0 + 2 * 60_000 });
    syncAlertsToIncidents();
    const list = queryIncidents();
    expect(list.total).toBe(2);
    expect(list.counts.resolved).toBe(1);
    expect(list.counts.open).toBe(1);
  });

  it('returns detail with timeline and escapes CSV safely against formula injection', () => {
    const t0 = 1700000000000;
    insertAlert({ callsign: '=CMD', occurredAt: t0, message: 'First alert' });
    insertAlert({ callsign: '=CMD', occurredAt: t0 + 60_000, message: 'Second alert' });

    const list = queryIncidents();
    const detail = getIncidentDetail(list.data[0]!.id);
    expect(detail?.alerts).toHaveLength(2);
    expect(detail?.alerts[0]?.message).toBe('First alert');
    expect(detail?.alerts[1]?.message).toBe('Second alert');

    const csv = formatIncidentsCsv(list.data);
    expect(csv).toContain("'=CMD");
    expect(csv).toContain('id,title,aircraftIcao24');
  });

  it('serves GET/PATCH /api/incidents and export endpoints with validation', async () => {
    const app: FastifyInstance = buildServer();
    await app.ready();
    try {
      const t0 = 1700000000000;
      insertAlert({ icao: 'cc3003', callsign: 'IGO303', severity: 'WARNING', occurredAt: t0 });

      const listRes = await app.inject({ method: 'GET', url: '/api/incidents?search=IGO303' });
      expect(listRes.statusCode).toBe(200);
      const listBody = JSON.parse(listRes.body);
      expect(listBody.pagination.total).toBe(1);
      const incId = listBody.data[0].id;

      const detailRes = await app.inject({ method: 'GET', url: `/api/incidents/${incId}` });
      expect(detailRes.statusCode).toBe(200);
      expect(JSON.parse(detailRes.body).data.alerts).toHaveLength(1);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/incidents/${incId}/status`,
        payload: { status: 'INVESTIGATING' },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(JSON.parse(patchRes.body).data.status).toBe('INVESTIGATING');

      const badStatus = await app.inject({
        method: 'PATCH',
        url: `/api/incidents/${incId}/status`,
        payload: { status: 'BOGUS' },
      });
      expect(badStatus.statusCode).toBe(400);

      const csvRes = await app.inject({ method: 'GET', url: '/api/incidents/export?format=csv' });
      expect(csvRes.statusCode).toBe(200);
      expect(csvRes.headers['content-type']).toContain('text/csv');
      expect(csvRes.body).toContain('IGO303');

      const jsonRes = await app.inject({ method: 'GET', url: '/api/incidents/export?format=json' });
      expect(jsonRes.statusCode).toBe(200);
      expect(JSON.parse(jsonRes.body).count).toBe(1);

      const badFmt = await app.inject({ method: 'GET', url: '/api/incidents/export?format=xml' });
      expect(badFmt.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });
});
