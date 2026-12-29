import type { AircraftHistoryPoint } from './aircraft';
import type {
  AlertPagination,
  AlertSeverity,
  ApiPatternIntelligenceResponse,
} from './alerts';
import type { IncidentRecord } from './incidents';

export type ReplaySpeed = 0.5 | 1 | 2 | 4;

export const REPLAY_SPEEDS: readonly ReplaySpeed[] = [0.5, 1, 2, 4] as const;

export const REPLAY_WINDOWS = [
  { label: '15m', seconds: 900 },
  { label: '1h', seconds: 3600 },
  { label: '6h', seconds: 21600 },
  { label: '24h', seconds: 86400 },
  { label: 'All', seconds: 0 },
] as const;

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
  /** Unix seconds */
  timestamp: number;
  title: string;
  detail: string;
  zoneName?: string | null;
  incidentId?: number | null;
}

export interface ApiReplayAircraftResponse {
  status: 'success' | 'error';
  count?: number;
  data?: ReplayAircraftSummary[];
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiReplayDataResponse {
  status: 'success' | 'error';
  icao24?: string;
  callsign?: string | null;
  windowSeconds?: number;
  gapThresholdSec?: number;
  positions?: AircraftHistoryPoint[];
  gaps?: ObservationGap[];
  events?: ReplayTimelineEvent[];
  incidents?: IncidentRecord[];
  patternAnalysis?: Omit<ApiPatternIntelligenceResponse, 'status'>;
  pagination?: AlertPagination;
  message?: string;
  code?: string;
  timestamp?: number;
}

/**
 * Finds the recorded waypoint index whose timestamp is closest to `targetTimestampSec`.
 * Returns -1 when no positions are available.
 */
export function findNearestWaypointIndex(
  positions: AircraftHistoryPoint[],
  targetTimestampSec: number,
): number {
  if (positions.length === 0) return -1;
  let bestIdx = 0;
  let bestDiff = Math.abs(positions[0]!.timestamp - targetTimestampSec);

  for (let i = 1; i < positions.length; i++) {
    const diff = Math.abs(positions[i]!.timestamp - targetTimestampSec);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }

  return bestIdx;
}
