/**
 * AircraftState — canonical model for a single aircraft observation.
 * All fields that may be unavailable from the data source are nullable.
 */
export interface AircraftState {
  /** 6-character ICAO 24-bit transponder address (hex) */
  icao24: string;
  /** Aircraft callsign (ICAO flight identifier) */
  callsign: string | null;
  /** Country of origin derived from ICAO address */
  originCountry: string | null;
  /** Longitude in decimal degrees (WGS-84) */
  longitude: number | null;
  /** Latitude in decimal degrees (WGS-84) */
  latitude: number | null;
  /** Barometric altitude in metres */
  barometricAltitude: number | null;
  /** Geometric (GPS) altitude in metres */
  geometricAltitude: number | null;
  /** True if aircraft is on the ground */
  onGround: boolean;
  /** Ground speed in m/s */
  velocity: number | null;
  /** True track / heading in degrees (0–360) */
  heading: number | null;
  /** Vertical rate in m/s (positive = climbing) */
  verticalRate: number | null;
  /** Unix timestamp of last ADS-B contact */
  lastContact: number;
  /** Whether this record is simulated demo data */
  isDemo: boolean;
}

/** Normalised display-ready aircraft record */
export interface AircraftDisplay {
  icao24: string;
  callsign: string;
  originCountry: string;
  altitudeFt: number | null;
  /** 'BARO' = standard barometric pressure altitude, 'GEO' = WGS-84 GPS geometric altitude fallback, null = unavailable */
  altitudeType?: 'BARO' | 'GEO' | null;
  speedKnots: number | null;
  headingDeg: number | null;
  verticalRateFpm: number | null;
  onGround: boolean;
  latitude: number | null;
  longitude: number | null;
  lastContact: number;
  isDemo: boolean;
}

export type AppMode = 'LIVE' | 'DEMO' | 'STALE' | 'DISCONNECTED';

/** Historical position record returned by GET /api/aircraft/:icao24/history */
export interface AircraftHistoryPoint {
  timestamp: number;
  recordedAt: number;
  latitude: number;
  longitude: number;
  altitude: number | null;
  barometricAltitude: number | null;
  geometricAltitude: number | null;
  altitudeType: 'BARO' | 'GEO' | null;
  heading: number | null;
  velocity: number | null;
  verticalRate: number | null;
  onGround: boolean;
  callsign: string | null;
  originCountry: string | null;
}

export interface ApiHistoryResponse {
  status: 'success' | 'error';
  icao24?: string;
  count?: number;
  windowSeconds?: number;
  data?: AircraftHistoryPoint[];
  message?: string;
  code?: string;
  timestamp?: number;
}
