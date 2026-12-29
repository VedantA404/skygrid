import { getDatabase, getAlertById, getMonitoringZoneById } from './db.js';
import { getIncidentDetail } from './incidents.js';
import { queryConflictEvents } from './conflictIntelligence.js';

export type CaseStatus = 'OPEN' | 'IN_PROGRESS' | 'UNDER_REVIEW' | 'CLOSED' | 'ARCHIVED';
export type CasePriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type EvidenceType =
  | 'AIRCRAFT_IDENTITY'
  | 'AIRCRAFT_TRACK'
  | 'FLIGHT_INTELLIGENCE'
  | 'PATTERN_DETECTION'
  | 'MONITORING_ZONE'
  | 'ALERT'
  | 'INCIDENT'
  | 'CONFLICT_EVENT'
  | 'AIRSPACE_ANALYTICS';

export type EvidenceSourceKind =
  | 'RECORDED_OBSERVATION'
  | 'DERIVED_METRIC'
  | 'EXPERIMENTAL_CORRELATION'
  | 'ANALYST_INPUT';

export const CASE_STATUSES: readonly CaseStatus[] = [
  'OPEN',
  'IN_PROGRESS',
  'UNDER_REVIEW',
  'CLOSED',
  'ARCHIVED',
] as const;

export const CASE_PRIORITIES: readonly CasePriority[] = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
] as const;

export const EVIDENCE_TYPES: readonly EvidenceType[] = [
  'AIRCRAFT_IDENTITY',
  'AIRCRAFT_TRACK',
  'FLIGHT_INTELLIGENCE',
  'PATTERN_DETECTION',
  'MONITORING_ZONE',
  'ALERT',
  'INCIDENT',
  'CONFLICT_EVENT',
  'AIRSPACE_ANALYTICS',
] as const;

export const EVIDENCE_SOURCE_KINDS: readonly EvidenceSourceKind[] = [
  'RECORDED_OBSERVATION',
  'DERIVED_METRIC',
  'EXPERIMENTAL_CORRELATION',
  'ANALYST_INPUT',
] as const;

export interface InvestigationCaseRecord {
  id: number;
  caseRef: string;
  title: string;
  description: string;
  status: CaseStatus;
  priority: CasePriority;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
  evidenceCount: number;
  noteCount: number;
}

export interface EvidenceRecord {
  id: number;
  caseId: number;
  evidenceType: EvidenceType;
  sourceKind: EvidenceSourceKind;
  sourceRef: string;
  aircraftIcao24: string | null;
  observedAt: number | null;
  observedEndAt: number | null;
  description: string;
  provenance: string;
  dataQuality: string | null;
  snapshot: Record<string, unknown> | null;
  addedAt: number;
}

export interface NoteRevision {
  revision: number;
  content: string;
  updatedAt: number;
}

export interface InvestigationNoteRecord {
  id: number;
  caseId: number;
  content: string;
  pinned: boolean;
  revisionCount: number;
  revisions: NoteRevision[];
  createdAt: number;
  updatedAt: number;
}

export interface InvestigationActivityRecord {
  id: number;
  caseId: number;
  action: string;
  detail: string;
  metadata: Record<string, unknown> | null;
  createdAt: number;
}

export interface InvestigationTimelineItem {
  id: string;
  category:
    | 'EVENT'
    | 'EVIDENCE_ADDED'
    | 'NOTE'
    | 'ACTIVITY';
  timestamp: number;
  addedAt?: number;
  label: string;
  detail: string;
  sourceKind?: EvidenceSourceKind;
  evidenceType?: EvidenceType;
  aircraftIcao24?: string | null;
  link?: string | null;
}

export interface CaseCounts {
  total: number;
  open: number;
  inProgress: number;
  underReview: number;
  closed: number;
  archived: number;
}

export interface CreateCaseInput {
  title: string;
  description?: string;
  priority?: CasePriority;
  tags?: string[];
}

export interface UpdateCaseInput {
  title?: string;
  description?: string;
  status?: CaseStatus;
  priority?: CasePriority;
  tags?: string[];
}

export interface AddEvidenceInput {
  evidenceType: EvidenceType;
  sourceRef: string;
  sourceKind?: EvidenceSourceKind;
  aircraftIcao24?: string | null;
  observedAt?: number | null;
  observedEndAt?: number | null;
  description?: string;
  provenance?: string;
  dataQuality?: string | null;
  snapshot?: Record<string, unknown> | null;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function defaultSourceKind(type: EvidenceType): EvidenceSourceKind {
  switch (type) {
    case 'AIRCRAFT_IDENTITY':
    case 'AIRCRAFT_TRACK':
    case 'MONITORING_ZONE':
    case 'ALERT':
      return 'RECORDED_OBSERVATION';
    case 'FLIGHT_INTELLIGENCE':
    case 'PATTERN_DETECTION':
    case 'INCIDENT':
    case 'AIRSPACE_ANALYTICS':
      return 'DERIVED_METRIC';
    case 'CONFLICT_EVENT':
      return 'EXPERIMENTAL_CORRELATION';
  }
}

function normalizeTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tags) {
    if (typeof t !== 'string') continue;
    const clean = t.trim().slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 20) break;
  }
  return out;
}

function recordActivity(
  caseId: number,
  action: string,
  detail: string,
  metadata: Record<string, unknown> | null,
  now: number,
): void {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO investigation_activity (case_id, action, detail, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(caseId, action, detail, metadata ? JSON.stringify(metadata) : null, now);
}

interface RawCaseRow {
  id: number;
  case_ref: string;
  title: string;
  description: string;
  status: CaseStatus;
  priority: CasePriority;
  tags_json: string;
  created_at: number;
  updated_at: number;
  closed_at: number | null;
  evidence_count?: number;
  note_count?: number;
}

function mapCaseRow(row: RawCaseRow): InvestigationCaseRecord {
  return {
    id: row.id,
    caseRef: row.case_ref,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    tags: safeParseJson<string[]>(row.tags_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    evidenceCount: row.evidence_count ?? 0,
    noteCount: row.note_count ?? 0,
  };
}

function formatCaseRef(id: number, now: number): string {
  const year = new Date(now).getUTCFullYear();
  return `SKY-${year}-${String(id).padStart(4, '0')}`;
}

export function createInvestigationCase(
  input: CreateCaseInput,
  now: number = Date.now(),
): InvestigationCaseRecord {
  const db = getDatabase();
  const title = input.title.trim();
  const description = (input.description ?? '').trim();
  const priority: CasePriority = input.priority ?? 'MEDIUM';
  const tags = normalizeTags(input.tags);

  const tx = db.transaction(() => {
    const tempRef = `SKY-TMP-${now}-${Math.random().toString(36).slice(2, 8)}`;
    const res = db
      .prepare(
        `INSERT INTO investigation_cases (
           case_ref, title, description, status, priority, tags_json, created_at, updated_at, closed_at
         ) VALUES (?, ?, ?, 'OPEN', ?, ?, ?, ?, NULL)`,
      )
      .run(tempRef, title, description, priority, JSON.stringify(tags), now, now);

    const id = Number(res.lastInsertRowid);
    const caseRef = formatCaseRef(id, now);
    db.prepare('UPDATE investigation_cases SET case_ref = ? WHERE id = ?').run(caseRef, id);

    recordActivity(
      id,
      'CASE_CREATED',
      `Created investigation ${caseRef}: "${title}"`,
      { priority, status: 'OPEN' },
      now,
    );

    const created = getInvestigationCaseById(id);
    return created!;
  });

  return tx();
}

export function getInvestigationCaseById(id: number): InvestigationCaseRecord | null {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM investigation_evidence e WHERE e.case_id = c.id) AS evidence_count,
              (SELECT COUNT(*) FROM investigation_notes n WHERE n.case_id = c.id) AS note_count
       FROM investigation_cases c
       WHERE c.id = ?`,
    )
    .get(id) as RawCaseRow | undefined;
  return row ? mapCaseRow(row) : null;
}

export function queryInvestigationCases(options: {
  search?: string | undefined;
  status?: CaseStatus | undefined;
  priority?: CasePriority | undefined;
  limit?: number;
  offset?: number;
} = {}): {
  data: InvestigationCaseRecord[];
  counts: CaseCounts;
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
} {
  const db = getDatabase();
  const limit = Math.min(Math.max(1, options.limit ?? 50), 200);
  const offset = Math.max(0, options.offset ?? 0);

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (options.status) {
    conditions.push('c.status = ?');
    params.push(options.status);
  }
  if (options.priority) {
    conditions.push('c.priority = ?');
    params.push(options.priority);
  }
  if (options.search && options.search.trim() !== '') {
    const pattern = `%${options.search.trim().toLowerCase()}%`;
    conditions.push(
      '(LOWER(c.case_ref) LIKE ? OR LOWER(c.title) LIKE ? OR LOWER(c.description) LIKE ? OR LOWER(c.tags_json) LIKE ?)',
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (
    db.prepare(`SELECT COUNT(*) AS total FROM investigation_cases c ${where}`).get(...params) as {
      total: number;
    }
  ).total;

  const rows = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM investigation_evidence e WHERE e.case_id = c.id) AS evidence_count,
              (SELECT COUNT(*) FROM investigation_notes n WHERE n.case_id = c.id) AS note_count
       FROM investigation_cases c
       ${where}
       ORDER BY
         CASE c.priority WHEN 'CRITICAL' THEN 4 WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 ELSE 1 END DESC,
         c.updated_at DESC,
         c.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as RawCaseRow[];

  const statusCounts = db
    .prepare(`SELECT status, COUNT(*) AS cnt FROM investigation_cases GROUP BY status`)
    .all() as Array<{ status: CaseStatus; cnt: number }>;

  const counts: CaseCounts = {
    total: 0,
    open: 0,
    inProgress: 0,
    underReview: 0,
    closed: 0,
    archived: 0,
  };
  for (const r of statusCounts) {
    counts.total += r.cnt;
    if (r.status === 'OPEN') counts.open = r.cnt;
    else if (r.status === 'IN_PROGRESS') counts.inProgress = r.cnt;
    else if (r.status === 'UNDER_REVIEW') counts.underReview = r.cnt;
    else if (r.status === 'CLOSED') counts.closed = r.cnt;
    else if (r.status === 'ARCHIVED') counts.archived = r.cnt;
  }

  return {
    data: rows.map(mapCaseRow),
    counts,
    pagination: { limit, offset, total, hasMore: offset + rows.length < total },
  };
}

export function updateInvestigationCase(
  id: number,
  input: UpdateCaseInput,
  now: number = Date.now(),
): InvestigationCaseRecord | null {
  const db = getDatabase();
  const tx = db.transaction(() => {
    const existing = getInvestigationCaseById(id);
    if (!existing) return null;

    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    const nextDesc = input.description !== undefined ? input.description.trim() : existing.description;
    const nextStatus = input.status ?? existing.status;
    const nextPriority = input.priority ?? existing.priority;
    const nextTags = input.tags !== undefined ? normalizeTags(input.tags) : existing.tags;

    let nextClosedAt = existing.closedAt;
    if (nextStatus === 'CLOSED' && existing.status !== 'CLOSED') {
      nextClosedAt = now;
    } else if (nextStatus === 'OPEN' || nextStatus === 'IN_PROGRESS' || nextStatus === 'UNDER_REVIEW') {
      nextClosedAt = null;
    }

    db.prepare(
      `UPDATE investigation_cases
       SET title = ?, description = ?, status = ?, priority = ?, tags_json = ?, updated_at = ?, closed_at = ?
       WHERE id = ?`,
    ).run(nextTitle, nextDesc, nextStatus, nextPriority, JSON.stringify(nextTags), now, nextClosedAt, id);

    if (nextStatus !== existing.status) {
      const action =
        nextStatus === 'ARCHIVED'
          ? 'CASE_ARCHIVED'
          : existing.status === 'CLOSED' || existing.status === 'ARCHIVED'
            ? 'CASE_REOPENED'
            : 'STATUS_CHANGED';
      recordActivity(
        id,
        action,
        `Status changed from ${existing.status} to ${nextStatus}`,
        { from: existing.status, to: nextStatus },
        now,
      );
    } else if (
      nextTitle !== existing.title ||
      nextDesc !== existing.description ||
      nextPriority !== existing.priority ||
      JSON.stringify(nextTags) !== JSON.stringify(existing.tags)
    ) {
      recordActivity(
        id,
        'CASE_UPDATED',
        `Updated investigation metadata (priority: ${nextPriority})`,
        { priority: nextPriority },
        now,
      );
    }

    return getInvestigationCaseById(id);
  });

  return tx();
}

/**
 * Resolves an immutable snapshot from existing SKYGRID records when available.
 * Never fabricates missing records — records `sourceAvailable: false` if missing.
 */
function resolveEvidenceSnapshot(input: AddEvidenceInput): {
  snapshot: Record<string, unknown> | null;
  aircraftIcao24: string | null;
  observedAt: number | null;
  provenance: string;
  dataQuality: string | null;
} {
  let snapshot = input.snapshot ?? null;
  let aircraftIcao24 = input.aircraftIcao24 ? input.aircraftIcao24.trim().toLowerCase() : null;
  let observedAt = input.observedAt ?? null;
  let provenance = input.provenance?.trim() || 'SKYGRID database reference';
  let dataQuality = input.dataQuality ?? null;

  if (input.evidenceType === 'ALERT') {
    const id = parseInt(input.sourceRef, 10);
    const alert = Number.isInteger(id) && id > 0 ? getAlertById(id) : null;
    if (alert) {
      snapshot = {
        id: alert.id,
        type: alert.type,
        severity: alert.severity,
        aircraftIcao24: alert.aircraftIcao24,
        callsign: alert.callsign,
        zoneName: alert.zoneName,
        message: alert.message,
        observedValue: alert.observedValue,
        thresholdValue: alert.thresholdValue,
        unit: alert.unit,
        occurredAt: alert.occurredAt,
        acknowledged: alert.acknowledged,
      };
      aircraftIcao24 = aircraftIcao24 ?? alert.aircraftIcao24;
      observedAt = observedAt ?? alert.occurredAt;
      provenance = `alerts#${alert.id}`;
    } else if (!snapshot) {
      snapshot = { sourceAvailable: false, note: 'Referenced alert record not found in SQLite' };
      dataQuality = dataQuality ?? 'LOW';
    }
  } else if (input.evidenceType === 'INCIDENT') {
    const id = parseInt(input.sourceRef, 10);
    const incident = Number.isInteger(id) && id > 0 ? getIncidentDetail(id) : null;
    if (incident) {
      snapshot = {
        id: incident.id,
        title: incident.title,
        severity: incident.severity,
        status: incident.status,
        aircraftIcao24: incident.aircraftIcao24,
        callsign: incident.callsign,
        zoneName: incident.zoneName,
        alertCount: incident.alertCount,
        firstAlertAt: incident.firstAlertAt,
        lastAlertAt: incident.lastAlertAt,
      };
      aircraftIcao24 = aircraftIcao24 ?? incident.aircraftIcao24;
      observedAt = observedAt ?? incident.firstAlertAt;
      provenance = `incidents#${incident.id}`;
    } else if (!snapshot) {
      snapshot = { sourceAvailable: false, note: 'Referenced incident record not found in SQLite' };
      dataQuality = dataQuality ?? 'LOW';
    }
  } else if (input.evidenceType === 'MONITORING_ZONE') {
    const zone = getMonitoringZoneById(input.sourceRef);
    if (zone) {
      snapshot = { ...zone };
      provenance = `monitoring_zones#${zone.id}`;
    } else if (!snapshot) {
      snapshot = { sourceAvailable: false, note: 'Referenced monitoring zone not found in SQLite' };
      dataQuality = dataQuality ?? 'LOW';
    }
  } else if (input.evidenceType === 'CONFLICT_EVENT') {
    const id = parseInt(input.sourceRef, 10);
    const all = queryConflictEvents({ limit: 200 }).data;
    const match = Number.isInteger(id) ? all.find((c) => c.id === id) : undefined;
    if (match) {
      snapshot = {
        ...match,
        experimental: true,
        disclaimer:
          'Experimental, non-operational proximity correlation. Not a certified aviation safety or collision-avoidance determination.',
      };
      aircraftIcao24 = aircraftIcao24 ?? match.aircraftAIcao24;
      observedAt = observedAt ?? match.detectedAt;
      dataQuality = dataQuality ?? match.dataQuality;
      provenance = `conflict_events#${match.id} (experimental)`;
    } else if (!snapshot) {
      snapshot = {
        sourceAvailable: false,
        experimental: true,
        note: 'Referenced experimental conflict event not found in SQLite',
      };
      dataQuality = dataQuality ?? 'LOW';
    }
  }

  return { snapshot, aircraftIcao24, observedAt, provenance, dataQuality };
}

interface RawEvidenceRow {
  id: number;
  case_id: number;
  evidence_type: EvidenceType;
  source_kind: EvidenceSourceKind;
  source_ref: string;
  aircraft_icao24: string | null;
  observed_at: number | null;
  observed_end_at: number | null;
  description: string;
  provenance: string;
  data_quality: string | null;
  snapshot_json: string | null;
  added_at: number;
}

function mapEvidenceRow(row: RawEvidenceRow): EvidenceRecord {
  return {
    id: row.id,
    caseId: row.case_id,
    evidenceType: row.evidence_type,
    sourceKind: row.source_kind,
    sourceRef: row.source_ref,
    aircraftIcao24: row.aircraft_icao24,
    observedAt: row.observed_at,
    observedEndAt: row.observed_end_at,
    description: row.description,
    provenance: row.provenance,
    dataQuality: row.data_quality,
    snapshot: safeParseJson<Record<string, unknown> | null>(row.snapshot_json, null),
    addedAt: row.added_at,
  };
}

export function listCaseEvidence(caseId: number): EvidenceRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT * FROM investigation_evidence
       WHERE case_id = ?
       ORDER BY added_at DESC, id DESC`,
    )
    .all(caseId) as RawEvidenceRow[];
  return rows.map(mapEvidenceRow);
}

export function addCaseEvidence(
  caseId: number,
  input: AddEvidenceInput,
  now: number = Date.now(),
): { duplicate: boolean; evidence: EvidenceRecord } | null {
  const db = getDatabase();
  const tx = db.transaction(() => {
    const existingCase = getInvestigationCaseById(caseId);
    if (!existingCase) return null;

    const sourceRef = input.sourceRef.trim();
    const existingDup = db
      .prepare(
        `SELECT * FROM investigation_evidence
         WHERE case_id = ? AND evidence_type = ? AND source_ref = ?`,
      )
      .get(caseId, input.evidenceType, sourceRef) as RawEvidenceRow | undefined;

    if (existingDup) {
      return { duplicate: true, evidence: mapEvidenceRow(existingDup) };
    }

    const resolved = resolveEvidenceSnapshot(input);
    const sourceKind = input.sourceKind ?? defaultSourceKind(input.evidenceType);

    const res = db
      .prepare(
        `INSERT INTO investigation_evidence (
           case_id, evidence_type, source_kind, source_ref, aircraft_icao24,
           observed_at, observed_end_at, description, provenance, data_quality,
           snapshot_json, added_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        caseId,
        input.evidenceType,
        sourceKind,
        sourceRef,
        resolved.aircraftIcao24,
        resolved.observedAt,
        input.observedEndAt ?? null,
        (input.description ?? '').trim(),
        resolved.provenance,
        resolved.dataQuality,
        resolved.snapshot ? JSON.stringify(resolved.snapshot) : null,
        now,
      );

    db.prepare('UPDATE investigation_cases SET updated_at = ? WHERE id = ?').run(now, caseId);
    recordActivity(
      caseId,
      'EVIDENCE_ADDED',
      `Attached ${input.evidenceType} evidence (${sourceRef})`,
      { evidenceType: input.evidenceType, sourceRef, sourceKind },
      now,
    );

    const inserted = db
      .prepare('SELECT * FROM investigation_evidence WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as RawEvidenceRow;

    return { duplicate: false, evidence: mapEvidenceRow(inserted) };
  });

  return tx();
}

interface RawNoteRow {
  id: number;
  case_id: number;
  content: string;
  pinned: number;
  revision_count: number;
  revisions_json: string;
  created_at: number;
  updated_at: number;
}

function mapNoteRow(row: RawNoteRow): InvestigationNoteRecord {
  return {
    id: row.id,
    caseId: row.case_id,
    content: row.content,
    pinned: Boolean(row.pinned),
    revisionCount: row.revision_count,
    revisions: safeParseJson<NoteRevision[]>(row.revisions_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listCaseNotes(caseId: number): InvestigationNoteRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT * FROM investigation_notes
       WHERE case_id = ?
       ORDER BY pinned DESC, updated_at DESC, id DESC`,
    )
    .all(caseId) as RawNoteRow[];
  return rows.map(mapNoteRow);
}

export function addCaseNote(
  caseId: number,
  content: string,
  pinned = false,
  now: number = Date.now(),
): InvestigationNoteRecord | null {
  const db = getDatabase();
  const tx = db.transaction(() => {
    const existingCase = getInvestigationCaseById(caseId);
    if (!existingCase) return null;

    const clean = content.trim();
    const revisions: NoteRevision[] = [{ revision: 1, content: clean, updatedAt: now }];
    const res = db
      .prepare(
        `INSERT INTO investigation_notes (case_id, content, pinned, revision_count, revisions_json, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?)`,
      )
      .run(caseId, clean, pinned ? 1 : 0, JSON.stringify(revisions), now, now);

    db.prepare('UPDATE investigation_cases SET updated_at = ? WHERE id = ?').run(now, caseId);
    recordActivity(caseId, 'NOTE_ADDED', 'Added analyst note', { pinned }, now);

    const inserted = db
      .prepare('SELECT * FROM investigation_notes WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as RawNoteRow;
    return mapNoteRow(inserted);
  });

  return tx();
}

export function updateCaseNote(
  caseId: number,
  noteId: number,
  patch: { content?: string; pinned?: boolean },
  now: number = Date.now(),
): InvestigationNoteRecord | null {
  const db = getDatabase();
  const tx = db.transaction(() => {
    const existing = db
      .prepare('SELECT * FROM investigation_notes WHERE id = ? AND case_id = ?')
      .get(noteId, caseId) as RawNoteRow | undefined;
    if (!existing) return null;

    const revisions = safeParseJson<NoteRevision[]>(existing.revisions_json, []);
    let nextContent = existing.content;
    let nextRevisionCount = existing.revision_count;
    const nextPinned = patch.pinned !== undefined ? patch.pinned : Boolean(existing.pinned);

    if (patch.content !== undefined && patch.content.trim() !== existing.content) {
      nextContent = patch.content.trim();
      nextRevisionCount += 1;
      revisions.push({ revision: nextRevisionCount, content: nextContent, updatedAt: now });
      recordActivity(
        caseId,
        'NOTE_EDITED',
        `Edited analyst note #${noteId} (revision ${nextRevisionCount})`,
        { noteId, revision: nextRevisionCount },
        now,
      );
    } else if (patch.pinned !== undefined && patch.pinned !== Boolean(existing.pinned)) {
      recordActivity(
        caseId,
        'NOTE_PINNED',
        `${patch.pinned ? 'Pinned' : 'Unpinned'} analyst note #${noteId}`,
        { noteId, pinned: patch.pinned },
        now,
      );
    }

    db.prepare(
      `UPDATE investigation_notes
       SET content = ?, pinned = ?, revision_count = ?, revisions_json = ?, updated_at = ?
       WHERE id = ? AND case_id = ?`,
    ).run(nextContent, nextPinned ? 1 : 0, nextRevisionCount, JSON.stringify(revisions), now, noteId, caseId);

    db.prepare('UPDATE investigation_cases SET updated_at = ? WHERE id = ?').run(now, caseId);

    const updated = db
      .prepare('SELECT * FROM investigation_notes WHERE id = ? AND case_id = ?')
      .get(noteId, caseId) as RawNoteRow;
    return mapNoteRow(updated);
  });

  return tx();
}

export function listCaseActivity(caseId: number, limit = 100): InvestigationActivityRecord[] {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT * FROM investigation_activity
       WHERE case_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .all(caseId, Math.min(Math.max(1, limit), 500)) as Array<{
    id: number;
    case_id: number;
    action: string;
    detail: string;
    metadata_json: string | null;
    created_at: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    caseId: r.case_id,
    action: r.action,
    detail: r.detail,
    metadata: safeParseJson<Record<string, unknown> | null>(r.metadata_json, null),
    createdAt: r.created_at,
  }));
}

export function buildCaseTimeline(caseId: number): InvestigationTimelineItem[] {
  const evidence = listCaseEvidence(caseId);
  const notes = listCaseNotes(caseId);
  const activity = listCaseActivity(caseId, 200);
  const items: InvestigationTimelineItem[] = [];

  for (const ev of evidence) {
    let link: string | null = null;
    if (ev.aircraftIcao24) {
      link = `/replay?icao24=${encodeURIComponent(ev.aircraftIcao24)}`;
    } else if (ev.evidenceType === 'ALERT') {
      link = '/alerts';
    } else if (ev.evidenceType === 'INCIDENT') {
      link = '/incidents';
    } else if (ev.evidenceType === 'CONFLICT_EVENT') {
      link = '/conflicts';
    }

    if (ev.observedAt !== null) {
      items.push({
        id: `ev-obs-${ev.id}`,
        category: 'EVENT',
        timestamp: ev.observedAt,
        addedAt: ev.addedAt,
        label: `${ev.evidenceType.replace(/_/g, ' ')} (${ev.sourceRef})`,
        detail: ev.description || `Source provenance: ${ev.provenance}`,
        sourceKind: ev.sourceKind,
        evidenceType: ev.evidenceType,
        aircraftIcao24: ev.aircraftIcao24,
        link,
      });
    }

    items.push({
      id: `ev-add-${ev.id}`,
      category: 'EVIDENCE_ADDED',
      timestamp: ev.addedAt,
      addedAt: ev.addedAt,
      label: `Evidence Attached: ${ev.evidenceType.replace(/_/g, ' ')}`,
      detail: `${ev.sourceRef}${ev.description ? ` — ${ev.description}` : ''}`,
      sourceKind: ev.sourceKind,
      evidenceType: ev.evidenceType,
      aircraftIcao24: ev.aircraftIcao24,
      link,
    });
  }

  for (const n of notes) {
    items.push({
      id: `note-${n.id}`,
      category: 'NOTE',
      timestamp: n.createdAt,
      label: n.pinned ? `Pinned Analyst Note #${n.id}` : `Analyst Note #${n.id}`,
      detail: n.content,
      sourceKind: 'ANALYST_INPUT',
    });
  }

  for (const a of activity) {
    if (a.action === 'EVIDENCE_ADDED' || a.action === 'NOTE_ADDED') continue;
    items.push({
      id: `act-${a.id}`,
      category: 'ACTIVITY',
      timestamp: a.createdAt,
      label: a.action.replace(/_/g, ' '),
      detail: a.detail,
    });
  }

  items.sort((x, y) => x.timestamp - y.timestamp);
  return items;
}
