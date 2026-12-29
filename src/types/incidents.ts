import type { AlertRecord, AlertSeverity, AlertPagination } from './alerts';
import type { AircraftHistoryPoint } from './aircraft';

export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'DISMISSED';

export interface IncidentRecord {
  id: number;
  aircraftIcao24: string;
  callsign: string | null;
  zoneId: string | null;
  zoneName: string | null;
  title: string;
  severity: AlertSeverity;
  status: IncidentStatus;
  alertCount: number;
  firstAlertAt: number;
  lastAlertAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface IncidentDetail extends IncidentRecord {
  alerts: AlertRecord[];
  history: AircraftHistoryPoint[];
}

export interface IncidentStatusCounts {
  open: number;
  investigating: number;
  resolved: number;
  dismissed: number;
}

export interface IncidentFiltersState {
  search?: string;
  status?: IncidentStatus;
  severity?: AlertSeverity;
}

export interface IncidentQueryParams extends IncidentFiltersState {
  limit?: number;
  offset?: number;
}

export interface ApiIncidentsResponse {
  status: 'success' | 'error';
  data?: IncidentRecord[];
  counts?: IncidentStatusCounts;
  pagination?: AlertPagination;
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiIncidentDetailResponse {
  status: 'success' | 'error';
  data?: IncidentDetail;
  message?: string;
  code?: string;
  timestamp?: number;
}

export interface ApiIncidentUpdateResponse {
  status: 'success' | 'error';
  data?: IncidentRecord;
  message?: string;
  code?: string;
  timestamp?: number;
}
