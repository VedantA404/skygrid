import type { AlertPagination, AlertSeverity } from './alerts';

export type ConvergenceTrend = 'CONVERGING' | 'DIVERGING' | 'PARALLEL' | 'INSUFFICIENT_DATA';
export type ConflictDataQuality = 'HIGH' | 'MEDIUM' | 'LOW';
export type ConflictStatus = 'ACTIVE' | 'RESOLVED';

export interface ConflictEventRecord {
  id: number;
  aircraftAIcao24: string;
  aircraftACallsign: string | null;
  aircraftBIcao24: string;
  aircraftBCallsign: string | null;
  horizontalSepNm: number;
  verticalSepFt: number | null;
  timeSkewSec: number;
  trend: ConvergenceTrend;
  closingRateKt: number | null;
  severity: AlertSeverity;
  confidence: number;
  dataQuality: ConflictDataQuality;
  status: ConflictStatus;
  message: string;
  midpointLat: number;
  midpointLon: number;
  aircraftALat: number;
  aircraftALon: number;
  aircraftBLat: number;
  aircraftBLon: number;
  detectedAt: number;
  lastSeenAt: number;
  acknowledged: boolean;
  acknowledgedAt: number | null;
}

export interface ConflictFiltersState {
  status?: ConflictStatus;
  severity?: AlertSeverity;
  acknowledged?: boolean;
  icao24?: string;
}

export interface ConflictQueryParams extends ConflictFiltersState {
  limit?: number;
  offset?: number;
}

export interface ApiConflictsResponse {
  status: 'success' | 'error';
  experimental?: boolean;
  disclaimer?: string;
  data?: ConflictEventRecord[];
  activeCount?: number;
  unacknowledgedCount?: number;
  pagination?: AlertPagination;
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiConflictAckResponse {
  status: 'success' | 'error';
  data?: ConflictEventRecord;
  message?: string;
  code?: string;
  timestamp?: number;
}
