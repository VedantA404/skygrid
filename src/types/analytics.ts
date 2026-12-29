// ─────────────────────────────────────────────────────────────────────────────
// Analytics types — mirrors server AnalyticsResult
// ─────────────────────────────────────────────────────────────────────────────

export interface HeatmapPoint {
  lat: number;
  lon: number;
}

export interface BandCount {
  label: string;
  count: number;
}

export interface TimeBucket {
  /** Unix seconds — start of the bucket */
  t: number;
  count: number;
}

export interface AnalyticsData {
  windowSeconds: number;
  distinctAircraft: number;
  totalObservations: number;
  heatmapPoints: HeatmapPoint[];
  altitudeBands: BandCount[];
  speedBands: BandCount[];
  timeBuckets: TimeBucket[];
}

export interface ApiAnalyticsResponse {
  status: 'success' | 'error';
  windowSeconds?: number;
  distinctAircraft?: number;
  totalObservations?: number;
  heatmapPoints?: HeatmapPoint[];
  altitudeBands?: BandCount[];
  speedBands?: BandCount[];
  timeBuckets?: TimeBucket[];
  message?: string;
  code?: string;
  timestamp?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Geographic monitoring zone types
// ─────────────────────────────────────────────────────────────────────────────

export interface MonitoringZone {
  /** Client-side generated UUID */
  id: string;
  name: string;
  /** WGS-84 bounds */
  south: number;
  west: number;
  north: number;
  east: number;
  enabled: boolean;
  /** Unix ms timestamp when created */
  createdAt: number;
}

/** Stored envelope — includes schema version for future migrations */
export interface ZoneStorageEnvelope {
  version: 1;
  zones: MonitoringZone[];
}
