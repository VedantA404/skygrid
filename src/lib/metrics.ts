import { AircraftDisplay } from '@/types/aircraft';

export interface DashboardMetrics {
  totalTracked: number;
  airborne: number;
  onGround: number;
  highAltitude: number; // > 30,000 ft
  averageAltitudeFt: number | null;
  averageSpeedKnots: number | null;
}

/**
 * Derive dashboard summary metrics from the current aircraft dataset.
 * Counts are derived dynamically — never hardcoded.
 */
export function computeMetrics(aircraft: AircraftDisplay[]): DashboardMetrics {
  const airborne = aircraft.filter((a) => !a.onGround);
  const withAlt = airborne.filter((a) => a.altitudeFt !== null) as (AircraftDisplay & { altitudeFt: number })[];
  const withSpd = airborne.filter((a) => a.speedKnots !== null) as (AircraftDisplay & { speedKnots: number })[];

  const averageAltitudeFt =
    withAlt.length > 0
      ? Math.round(withAlt.reduce((s, a) => s + a.altitudeFt, 0) / withAlt.length)
      : null;

  const averageSpeedKnots =
    withSpd.length > 0
      ? Math.round(withSpd.reduce((s, a) => s + a.speedKnots, 0) / withSpd.length)
      : null;

  return {
    totalTracked: aircraft.length,
    airborne: airborne.length,
    onGround: aircraft.filter((a) => a.onGround).length,
    highAltitude: withAlt.filter((a) => a.altitudeFt > 30000).length,
    averageAltitudeFt,
    averageSpeedKnots,
  };
}
