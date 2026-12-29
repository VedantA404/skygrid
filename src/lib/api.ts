import { AircraftState, ApiHistoryResponse } from '@/types/aircraft';
import type { ApiAnalyticsResponse, MonitoringZone } from '@/types/analytics';
import type {
  AlertQueryParams,
  AlertRulePatch,
  ApiAlertsResponse,
  ApiAlertRulesResponse,
  ApiAlertRuleResponse,
  ApiAcknowledgeAlertResponse,
  ApiAcknowledgeAllResponse,
  ApiPatternIntelligenceResponse,
} from '@/types/alerts';
import type {
  ApiIncidentsResponse,
  ApiIncidentDetailResponse,
  ApiIncidentUpdateResponse,
  IncidentFiltersState,
  IncidentQueryParams,
  IncidentStatus,
} from '@/types/incidents';
import type {
  ApiReplayAircraftResponse,
  ApiReplayDataResponse,
} from '@/types/replay';
import type {
  ApiConflictsResponse,
  ApiConflictAckResponse,
  ConflictQueryParams,
} from '@/types/conflicts';
import type {
  AddEvidencePayload,
  CaseCounts,
  CasePriority,
  CaseStatus,
  EvidenceRecord,
  InvestigationActivity,
  InvestigationCase,
  InvestigationNote,
  InvestigationSummary,
  InvestigationTimelineItem,
} from '@/types/investigations';

export interface ApiZonesResponse {
  status: 'success' | 'error';
  count?: number;
  imported?: number;
  data?: MonitoringZone[];
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiZoneResponse {
  status: 'success' | 'error';
  data?: MonitoringZone;
  deleted?: boolean;
  id?: string;
  message?: string;
  code?: string;
  timestamp?: number;
}

/** Shape of the JSON returned by GET /api/aircraft */
export interface ApiAircraftResponse {
  status: 'success' | 'error';
  source?: 'live' | 'cached';
  /** Age of the server-side cache entry in milliseconds relative to when it was fetched upstream */
  cacheAgeMs?: number;
  /** Status of upstream OpenSky connection */
  upstreamStatus?: 'ok' | 'stale' | 'rate_limited' | 'error';
  /** True if currently in upstream rate-limit backoff */
  rateLimited?: boolean;
  /** Milliseconds until rate-limit backoff expires */
  retryAfterMs?: number;
  /** Unix millisecond timestamp when upstream OpenSky response was fetched */
  fetchedAt?: number;
  /** Unix millisecond timestamp of the OpenSky observation epoch */
  upstreamTimestamp?: number;
  count?: number;
  data?: AircraftState[];
  message?: string;
  code?: string;
  timestamp?: number;
}

/**
 * Get the backend API base URL.
 * Defaults to 'http://localhost:3001' in local development if NEXT_PUBLIC_API_BASE_URL is not set.
 */
export function getApiBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (envUrl && envUrl.trim() !== '') {
    return envUrl.trim();
  }
  return 'http://localhost:3001';
}

/**
 * Fetch live aircraft data from the backend.
 *
 * @param signal AbortController signal for cancellation
 * @throws {Error} on network failure or non-2xx HTTP status
 */
export async function fetchAircraft(signal?: AbortSignal): Promise<ApiAircraftResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/aircraft`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
    // No credentials needed — the backend handles OpenSky auth server-side
  });

  if (!res.ok) {
    // Try to parse error body for a meaningful message
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiAircraftResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore JSON parse failure
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiAircraftResponse>;
}

/**
 * Ping the backend health endpoint.
 * Returns true if the server responds with { status: 'ok' }.
 */
export async function checkHealth(signal?: AbortSignal): Promise<boolean> {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/health`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { status?: string };
    return body.status === 'ok';
  } catch {
    return false;
  }
}

/**
 * Fetch recorded historical position points for a specific aircraft.
 *
 * @param icao24 6-character hex code of aircraft (case-insensitive)
 * @param windowSeconds Duration in seconds to look back (e.g. 900 for 15m, 3600 for 1h)
 * @param signal AbortController signal for cancellation
 */
export async function fetchAircraftHistory(
  icao24: string,
  windowSeconds?: number,
  signal?: AbortSignal,
): Promise<ApiHistoryResponse> {
  const baseUrl = getApiBaseUrl();
  const query = windowSeconds !== undefined ? `?window=${windowSeconds}` : '';
  const url = `${baseUrl.replace(/\/$/, '')}/api/aircraft/${encodeURIComponent(icao24.toLowerCase())}/history${query}`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiHistoryResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore JSON parse failure
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiHistoryResponse>;
}

/**
 * Fetch aggregated analytics from the backend.
 *
 * @param windowSeconds Look-back window in seconds (900 | 3600 | 21600 | 86400)
 * @param signal AbortController signal for cancellation
 */
export async function fetchAnalytics(
  windowSeconds: number,
  signal?: AbortSignal,
): Promise<ApiAnalyticsResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/analytics?window=${windowSeconds}`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiAnalyticsResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiAnalyticsResponse>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Alerts API
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchAlerts(
  params: AlertQueryParams = {},
  signal?: AbortSignal,
): Promise<ApiAlertsResponse> {
  const baseUrl = getApiBaseUrl();
  const search = new URLSearchParams();

  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  if (params.acknowledged !== undefined) search.set('acknowledged', String(params.acknowledged));
  if (params.type !== undefined) search.set('type', params.type);
  if (params.severity !== undefined) search.set('severity', params.severity);

  const qs = search.toString();
  const url = `${baseUrl.replace(/\/$/, '')}/api/alerts${qs ? `?${qs}` : ''}`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiAlertsResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiAlertsResponse>;
}

export async function acknowledgeAlert(
  id: number,
  signal?: AbortSignal,
): Promise<ApiAcknowledgeAlertResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/alerts/${encodeURIComponent(String(id))}/acknowledge`;

  const res = await fetch(url, {
    method: 'PATCH',
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiAcknowledgeAlertResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiAcknowledgeAlertResponse>;
}

export async function acknowledgeAllAlerts(
  signal?: AbortSignal,
): Promise<ApiAcknowledgeAllResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/alerts/acknowledge-all`;

  const res = await fetch(url, {
    method: 'PATCH',
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiAcknowledgeAllResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiAcknowledgeAllResponse>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Alert Rules API (configurable monitoring thresholds)
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchAlertRules(signal?: AbortSignal): Promise<ApiAlertRulesResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/alert-rules`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiAlertRulesResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiAlertRulesResponse>;
}

export async function updateAlertRuleApi(
  id: string,
  patch: AlertRulePatch,
  signal?: AbortSignal,
): Promise<ApiAlertRuleResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/alert-rules/${encodeURIComponent(id)}`;

  const res = await fetch(url, {
    method: 'PATCH',
    signal,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(patch),
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiAlertRuleResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiAlertRuleResponse>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pattern Intelligence API
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchAircraftPatterns(
  icao24: string,
  windowSeconds = 3600,
  signal?: AbortSignal,
): Promise<ApiPatternIntelligenceResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/aircraft/${encodeURIComponent(
    icao24.toLowerCase(),
  )}/patterns?window=${windowSeconds}`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiPatternIntelligenceResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiPatternIntelligenceResponse>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Incidents API (Phase 6.4)
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchIncidents(
  params: IncidentQueryParams = {},
  signal?: AbortSignal,
): Promise<ApiIncidentsResponse> {
  const baseUrl = getApiBaseUrl();
  const search = new URLSearchParams();
  if (params.search && params.search.trim() !== '') search.set('search', params.search.trim());
  if (params.status) search.set('status', params.status);
  if (params.severity) search.set('severity', params.severity);
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  const qs = search.toString();
  const url = `${baseUrl.replace(/\/$/, '')}/api/incidents${qs ? `?${qs}` : ''}`;

  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiIncidentsResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<ApiIncidentsResponse>;
}

export async function fetchIncidentDetail(
  id: number,
  signal?: AbortSignal,
): Promise<ApiIncidentDetailResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/incidents/${encodeURIComponent(String(id))}`;

  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiIncidentDetailResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<ApiIncidentDetailResponse>;
}

export async function updateIncidentStatusApi(
  id: number,
  status: IncidentStatus,
  signal?: AbortSignal,
): Promise<ApiIncidentUpdateResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/incidents/${encodeURIComponent(String(id))}/status`;

  const res = await fetch(url, {
    method: 'PATCH',
    signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiIncidentUpdateResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<ApiIncidentUpdateResponse>;
}

export function getIncidentsExportUrl(
  format: 'csv' | 'json',
  filters: IncidentFiltersState = {},
): string {
  const baseUrl = getApiBaseUrl();
  const search = new URLSearchParams({ format });
  if (filters.search && filters.search.trim() !== '') search.set('search', filters.search.trim());
  if (filters.status) search.set('status', filters.status);
  if (filters.severity) search.set('severity', filters.severity);
  return `${baseUrl.replace(/\/$/, '')}/api/incidents/export?${search.toString()}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Flight Replay API (Phase 7 — read-only)
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchReplayAircraft(
  limit = 100,
  signal?: AbortSignal,
): Promise<ApiReplayAircraftResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/replay/aircraft?limit=${limit}`;

  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiReplayAircraftResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<ApiReplayAircraftResponse>;
}

export async function fetchReplayData(
  icao24: string,
  options: { windowSeconds?: number; limit?: number; offset?: number; gapThresholdSec?: number } = {},
  signal?: AbortSignal,
): Promise<ApiReplayDataResponse> {
  const baseUrl = getApiBaseUrl();
  const search = new URLSearchParams();
  if (options.windowSeconds !== undefined) search.set('window', String(options.windowSeconds));
  if (options.limit !== undefined) search.set('limit', String(options.limit));
  if (options.offset !== undefined) search.set('offset', String(options.offset));
  if (options.gapThresholdSec !== undefined) {
    search.set('gapThreshold', String(options.gapThresholdSec));
  }
  const qs = search.toString();
  const url = `${baseUrl.replace(/\/$/, '')}/api/replay/${encodeURIComponent(
    icao24.trim().toLowerCase(),
  )}${qs ? `?${qs}` : ''}`;

  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiReplayDataResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<ApiReplayDataResponse>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Experimental Conflict Intelligence API (Phase 8)
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchConflicts(
  params: ConflictQueryParams = {},
  signal?: AbortSignal,
): Promise<ApiConflictsResponse> {
  const baseUrl = getApiBaseUrl();
  const search = new URLSearchParams();
  if (params.status) search.set('status', params.status);
  if (params.severity) search.set('severity', params.severity);
  if (params.acknowledged !== undefined) search.set('acknowledged', String(params.acknowledged));
  if (params.icao24 && params.icao24.trim() !== '') search.set('icao24', params.icao24.trim());
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  const qs = search.toString();
  const url = `${baseUrl.replace(/\/$/, '')}/api/conflicts${qs ? `?${qs}` : ''}`;

  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiConflictsResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<ApiConflictsResponse>;
}

export async function acknowledgeConflict(
  id: number,
  signal?: AbortSignal,
): Promise<ApiConflictAckResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/conflicts/${encodeURIComponent(String(id))}/acknowledge`;

  const res = await fetch(url, {
    method: 'PATCH',
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiConflictAckResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<ApiConflictAckResponse>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Investigations & Intelligence Reports API (Phase 9)
// ─────────────────────────────────────────────────────────────────────────────

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchInvestigations(
  params: { search?: string; status?: CaseStatus; priority?: CasePriority; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<{
  status: 'success' | 'error';
  data: InvestigationCase[];
  counts: CaseCounts;
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const search = new URLSearchParams();
  if (params.search?.trim()) search.set('search', params.search.trim());
  if (params.status) search.set('status', params.status);
  if (params.priority) search.set('priority', params.priority);
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  const qs = search.toString();
  const res = await fetch(`${baseUrl}/api/investigations${qs ? `?${qs}` : ''}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow(res);
}

export async function createInvestigationApi(
  payload: { title: string; description?: string; priority?: CasePriority; tags?: string[] },
): Promise<{ status: 'success'; data: InvestigationCase }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function fetchInvestigationById(
  id: number,
  signal?: AbortSignal,
): Promise<{ status: 'success'; data: InvestigationCase }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${id}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow(res);
}

export async function updateInvestigationApi(
  id: number,
  patch: { title?: string; description?: string; status?: CaseStatus; priority?: CasePriority; tags?: string[] },
): Promise<{ status: 'success'; data: InvestigationCase }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${id}`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow(res);
}

export async function fetchInvestigationEvidence(
  caseId: number,
  signal?: AbortSignal,
): Promise<{ status: 'success'; data: EvidenceRecord[] }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/evidence`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow(res);
}

export async function addInvestigationEvidenceApi(
  caseId: number,
  payload: AddEvidencePayload,
): Promise<{ status: 'success'; data: EvidenceRecord }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/evidence`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function fetchInvestigationNotes(
  caseId: number,
  signal?: AbortSignal,
): Promise<{ status: 'success'; data: InvestigationNote[] }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/notes`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow(res);
}

export async function addInvestigationNoteApi(
  caseId: number,
  content: string,
  pinned = false,
): Promise<{ status: 'success'; data: InvestigationNote }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/notes`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, pinned }),
  });
  return parseJsonOrThrow(res);
}

export async function updateInvestigationNoteApi(
  caseId: number,
  noteId: number,
  patch: { content?: string; pinned?: boolean },
): Promise<{ status: 'success'; data: InvestigationNote }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/notes/${noteId}`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow(res);
}

export async function fetchInvestigationTimeline(
  caseId: number,
  signal?: AbortSignal,
): Promise<{ status: 'success'; data: InvestigationTimelineItem[] }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/timeline`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow(res);
}

export async function fetchInvestigationActivity(
  caseId: number,
  signal?: AbortSignal,
): Promise<{ status: 'success'; data: InvestigationActivity[] }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/activity`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow(res);
}

export async function fetchInvestigationSummary(
  caseId: number,
  signal?: AbortSignal,
): Promise<{ status: 'success'; data: InvestigationSummary }> {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/api/investigations/${caseId}/summary`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow(res);
}

export function getInvestigationReportUrl(
  caseId: number,
  format: 'html' | 'json' | 'evidence-csv' | 'timeline-csv',
): string {
  const baseUrl = getApiBaseUrl().replace(/\/$/, '');
  return `${baseUrl}/api/investigations/${caseId}/report?format=${encodeURIComponent(format)}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Monitoring Zones API (backend persistence & sync)
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchZonesApi(signal?: AbortSignal): Promise<ApiZonesResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/zones`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiZonesResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiZonesResponse>;
}

export async function syncZonesApi(
  zones: MonitoringZone[],
  signal?: AbortSignal,
): Promise<ApiZonesResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/zones/sync`;

  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ zones }),
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiZonesResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiZonesResponse>;
}

export async function createZoneApi(
  zone: MonitoringZone,
  signal?: AbortSignal,
): Promise<ApiZoneResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/zones`;

  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(zone),
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiZoneResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiZoneResponse>;
}

export async function updateZoneApi(
  id: string,
  patch: Partial<Pick<MonitoringZone, 'name' | 'south' | 'west' | 'north' | 'east' | 'enabled'>>,
  signal?: AbortSignal,
): Promise<ApiZoneResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/zones/${encodeURIComponent(id)}`;

  const res = await fetch(url, {
    method: 'PATCH',
    signal,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(patch),
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiZoneResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiZoneResponse>;
}

export async function deleteZoneApi(
  id: string,
  signal?: AbortSignal,
): Promise<ApiZoneResponse> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl.replace(/\/$/, '')}/api/zones/${encodeURIComponent(id)}`;

  const res = await fetch(url, {
    method: 'DELETE',
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiZoneResponse;
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return res.json() as Promise<ApiZoneResponse>;
}
