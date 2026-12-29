import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initDatabase, closeDatabase, getDatabase } from '../db.js';
import {
  createInvestigationCase,
  getInvestigationCaseById,
  queryInvestigationCases,
  updateInvestigationCase,
  addCaseEvidence,
  addCaseNote,
  updateCaseNote,
  listCaseActivity,
  buildCaseTimeline,
} from '../investigations.js';
import {
  generateInvestigationSummary,
  buildEvidenceCsv,
  buildTimelineCsv,
  buildPrintableHtmlReport,
  buildInvestigationReportPayload,
} from '../investigationReports.js';
import { buildServer } from '../index.js';
import type { FastifyInstance } from 'fastify';

describe('Phase 9 Investigations & Intelligence Reports', () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(':memory:');
  });

  afterEach(() => {
    closeDatabase();
  });

  it('creates, updates, archives, reopens, and tracks activity for cases', () => {
    const c = createInvestigationCase(
      { title: 'Mumbai TMA Review', description: 'Check high altitude alerts', priority: 'HIGH', tags: ['TMA', 'high'] },
      1700000000000,
    );
    expect(c.caseRef).toMatch(/^SKY-\d{4}-0001$/);
    expect(c.status).toBe('OPEN');
    expect(c.priority).toBe('HIGH');
    expect(c.tags).toEqual(['TMA', 'high']);

    const archived = updateInvestigationCase(c.id, { status: 'ARCHIVED' }, 1700000010000);
    expect(archived?.status).toBe('ARCHIVED');

    const reopened = updateInvestigationCase(c.id, { status: 'OPEN' }, 1700000020000);
    expect(reopened?.status).toBe('OPEN');
    expect(reopened?.closedAt).toBeNull();

    const closed = updateInvestigationCase(c.id, { status: 'CLOSED' }, 1700000030000);
    expect(closed?.closedAt).toBe(1700000030000);

    const activity = listCaseActivity(c.id);
    expect(activity.map((a) => a.action)).toContain('CASE_CREATED');
    expect(activity.map((a) => a.action)).toContain('CASE_ARCHIVED');
    expect(activity.map((a) => a.action)).toContain('CASE_REOPENED');
    expect(activity.map((a) => a.action)).toContain('STATUS_CHANGED');

    const filtered = queryInvestigationCases({ search: 'Mumbai', status: 'CLOSED', priority: 'HIGH' });
    expect(filtered.pagination.total).toBe(1);
    expect(filtered.counts.closed).toBe(1);
  });

  it('attaches evidence with immutable snapshots, prevents duplicates, and handles missing sources safely', () => {
    const c = createInvestigationCase({ title: 'Evidence Test' });

    // Seed one real alert
    const res = getDatabase()
      .prepare(
        `INSERT INTO alerts (
           aircraft_icao24, callsign, zone_id, zone_name, rule_id, type, severity,
           message, latitude, longitude, observed_value, threshold_value, unit,
           occurred_at, acknowledged, acknowledged_at
         ) VALUES ('aa1001', 'AIC101', NULL, NULL, 'rule-high-altitude', 'HIGH_ALTITUDE', 'CRITICAL',
           'AIC101 altitude 42,000 ft exceeded threshold 40,000 ft', 19.0, 72.8, 42000, 40000, 'ft', 1700000000000, 0, NULL)`,
      )
      .run();
    const alertId = Number(res.lastInsertRowid);

    const first = addCaseEvidence(c.id, { evidenceType: 'ALERT', sourceRef: String(alertId) });
    expect(first?.duplicate).toBe(false);
    expect(first?.evidence.provenance).toBe(`alerts#${alertId}`);
    expect(first?.evidence.aircraftIcao24).toBe('aa1001');

    // Duplicate prevention
    const dup = addCaseEvidence(c.id, { evidenceType: 'ALERT', sourceRef: String(alertId) });
    expect(dup?.duplicate).toBe(true);

    // Missing source record handled safely without fabricating data
    const missing = addCaseEvidence(c.id, { evidenceType: 'ALERT', sourceRef: '99999' });
    expect(missing?.duplicate).toBe(false);
    expect(missing?.evidence.snapshot?.sourceAvailable).toBe(false);
    expect(missing?.evidence.dataQuality).toBe('LOW');
  });

  it('tracks note revisions and pinning in timeline and activity', () => {
    const c = createInvestigationCase({ title: 'Notes Test' });
    const note = addCaseNote(c.id, 'Initial observation', false, 1700000000000)!;
    expect(note.revisionCount).toBe(1);

    const edited = updateCaseNote(c.id, note.id, { content: 'Updated observation', pinned: true }, 1700000050000)!;
    expect(edited.revisionCount).toBe(2);
    expect(edited.pinned).toBe(true);
    expect(edited.revisions).toHaveLength(2);
    expect(edited.revisions[0]?.content).toBe('Initial observation');
    expect(edited.revisions[1]?.content).toBe('Updated observation');

    const timeline = buildCaseTimeline(c.id);
    expect(timeline.some((t) => t.category === 'NOTE')).toBe(true);
  });

  it('generates deterministic evidence-based summary and sanitizes HTML & CSV exports', () => {
    const c = createInvestigationCase({ title: '<script>alert(1)</script> Case', description: '=SUM(A1)' });
    addCaseEvidence(c.id, {
      evidenceType: 'CONFLICT_EVENT',
      sourceRef: '404',
      sourceKind: 'EXPERIMENTAL_CORRELATION',
      description: '=CMD("calc")',
    });
    addCaseNote(c.id, 'Analyst checked <b>log</b>');

    const summary = generateInvestigationSummary(c.id)!;
    expect(summary.experimentalDisclaimer).toContain('EXPERIMENTAL and NON-OPERATIONAL');
    expect(summary.experimentalProximityCorrelations).toHaveLength(1);
    expect(summary.dataQualityAndLimitations.length).toBeGreaterThan(0);

    const payload = buildInvestigationReportPayload(c.id)!;
    const html = buildPrintableHtmlReport(payload.c, payload.summary, payload.evidence, payload.notes, payload.timeline);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('EXPERIMENTAL and NON-OPERATIONAL');

    const evCsv = buildEvidenceCsv(payload.evidence);
    expect(evCsv).toContain("'=CMD");
    const tlCsv = buildTimelineCsv(payload.timeline);
    expect(tlCsv).toContain('id,category,timestampUtc');
  });

  it('serves all /api/investigations REST endpoints safely with validation', async () => {
    const app: FastifyInstance = buildServer();
    await app.ready();
    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/investigations',
        payload: { title: 'HTTP Case', priority: 'HIGH', tags: ['test'] },
      });
      expect(createRes.statusCode).toBe(201);
      const caseId = JSON.parse(createRes.body).data.id;

      // SQL injection attempt in search is safely parameterized
      const sqli = await app.inject({
        method: 'GET',
        url: `/api/investigations?search=${encodeURIComponent("' OR 1=1 --")}`,
      });
      expect(sqli.statusCode).toBe(200);
      expect(JSON.parse(sqli.body).data).toEqual([]);

      // Attach evidence + duplicate returns 409
      const ev1 = await app.inject({
        method: 'POST',
        url: `/api/investigations/${caseId}/evidence`,
        payload: { evidenceType: 'AIRCRAFT_IDENTITY', sourceRef: 'aa1001', aircraftIcao24: 'aa1001' },
      });
      expect(ev1.statusCode).toBe(201);
      const evDup = await app.inject({
        method: 'POST',
        url: `/api/investigations/${caseId}/evidence`,
        payload: { evidenceType: 'AIRCRAFT_IDENTITY', sourceRef: 'aa1001' },
      });
      expect(evDup.statusCode).toBe(409);

      // Note create + edit
      const noteRes = await app.inject({
        method: 'POST',
        url: `/api/investigations/${caseId}/notes`,
        payload: { content: 'First note', pinned: true },
      });
      expect(noteRes.statusCode).toBe(201);
      const noteId = JSON.parse(noteRes.body).data.id;
      const editRes = await app.inject({
        method: 'PATCH',
        url: `/api/investigations/${caseId}/notes/${noteId}`,
        payload: { content: 'Revised note' },
      });
      expect(editRes.statusCode).toBe(200);
      expect(JSON.parse(editRes.body).data.revisionCount).toBe(2);

      // Summary, timeline, activity, report exports
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/summary` })).statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/timeline` })).statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/activity` })).statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/report?format=html` })).headers['content-type']).toContain('text/html');
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/report?format=evidence-csv` })).headers['content-type']).toContain('text/csv');
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/report?format=timeline-csv` })).headers['content-type']).toContain('text/csv');
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/report?format=json` })).statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: `/api/investigations/${caseId}/report?format=exe` })).statusCode).toBe(400);

      // Nonexistent & invalid IDs
      expect((await app.inject({ method: 'GET', url: '/api/investigations/99999' })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: '/api/investigations/abc' })).statusCode).toBe(400);
      expect(getInvestigationCaseById(caseId)?.evidenceCount).toBe(1);
    } finally {
      await app.close();
    }
  });
});
