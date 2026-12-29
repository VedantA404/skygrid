// ─────────────────────────────────────────────────────────────────────────────
// Alert types — mirrors server AlertRecord, AlertRuleRecord & API envelopes
// ─────────────────────────────────────────────────────────────────────────────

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

export type DataQuality = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
export type ConfidenceLabel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface DetectedPattern {
  type: PatternAlertType;
  severity: AlertSeverity;
  confidence: number;
  confidenceLabel: ConfidenceLabel;
  summary: string;
  explanation: string;
  evidence: Record<string, number | string>;
  latitude: number;
  longitude: number;
  detectedAt: number;
}

export interface ApiPatternIntelligenceResponse {
  status: 'success' | 'error';
  icao24?: string;
  windowSeconds?: number;
  dataQuality?: DataQuality;
  sampleCount?: number;
  airborneSampleCount?: number;
  validSegments?: number;
  gapCount?: number;
  spanSeconds?: number;
  telemetryCoverage?: {
    altitudePct: number;
    velocityPct: number;
    headingPct: number;
    verticalRatePct: number;
  };
  patterns?: DetectedPattern[];
  disclaimer?: string;
  message?: string;
  code?: string;
  timestamp?: number;
}
export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type AlertUnit = 'ft' | 'kt' | 'fpm';

export interface AlertRecord {
  id: number;
  aircraftIcao24: string;
  callsign: string | null;
  zoneId: string | null;
  zoneName: string | null;
  ruleId?: string | null;
  type: AlertType;
  severity: AlertSeverity;
  message: string;
  latitude: number;
  longitude: number;
  observedValue?: number | null;
  thresholdValue?: number | null;
  unit?: AlertUnit | null;
  /** Unix millisecond timestamp when the state transition occurred */
  occurredAt: number;
  acknowledged: boolean;
  /** Unix millisecond timestamp when acknowledged, or null */
  acknowledgedAt: number | null;
}

export interface AlertRule {
  id: string;
  type: ThresholdAlertType;
  name: string;
  enabled: boolean;
  threshold: number;
  unit: AlertUnit;
  severity: AlertSeverity;
  updatedAt: number;
}

export interface AlertRulePatch {
  name?: string;
  enabled?: boolean;
  threshold?: number;
  unit?: AlertUnit;
  severity?: AlertSeverity;
}

export interface ApiAlertRulesResponse {
  status: 'success' | 'error';
  count?: number;
  note?: string;
  data?: AlertRule[];
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiAlertRuleResponse {
  status: 'success' | 'error';
  data?: AlertRule;
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface AlertPagination {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

export interface AlertFiltersState {
  type?: AlertType;
  severity?: AlertSeverity;
  acknowledged?: boolean;
}

export interface AlertQueryParams extends AlertFiltersState {
  limit?: number;
  offset?: number;
}

export interface ApiAlertsResponse {
  status: 'success' | 'error';
  data?: AlertRecord[];
  pagination?: AlertPagination;
  unacknowledgedCount?: number;
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiAcknowledgeAlertResponse {
  status: 'success' | 'error';
  data?: AlertRecord;
  unacknowledgedCount?: number;
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiAcknowledgeAllResponse {
  status: 'success' | 'error';
  updated?: number;
  unacknowledgedCount?: number;
  message?: string;
  code?: string;
  timestamp?: number;
}

/** Custom window event emitted when alert counts change (keeps Sidebar badge in sync) */
export const ALERTS_UPDATED_EVENT = 'skygrid:alerts-updated';

export function emitAlertsUpdated(unacknowledgedCount: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<{ unacknowledgedCount: number }>(ALERTS_UPDATED_EVENT, {
      detail: { unacknowledgedCount },
    }),
  );
}
