export interface AircraftState {
  icao24: string;
  callsign: string | null;
  originCountry: string | null;
  longitude: number | null;
  latitude: number | null;
  barometricAltitude: number | null;
  geometricAltitude: number | null;
  onGround: boolean;
  velocity: number | null;
  heading: number | null;
  verticalRate: number | null;
  lastContact: number;
  isDemo: boolean;
}
