/** Convert metres to feet */
export const metresToFeet = (m: number): number => Math.round(m * 3.28084);

/** Convert feet to metres */
export const feetToMetres = (ft: number): number => Math.round(ft / 3.28084);

/** Convert m/s to knots */
export const msToKnots = (ms: number): number => Math.round(ms * 1.94384);

/** Convert knots to km/h */
export const knotsToKmh = (kts: number): number => Math.round(kts * 1.852);

/** Convert m/s vertical rate to feet per minute */
export const msToFpm = (ms: number): number => Math.round(ms * 196.85);

/** Convert feet per minute to metres per second (1 decimal place) */
export const fpmToMs = (fpm: number): number => Math.round((fpm / 196.85) * 10) / 10;

/** Format a Unix timestamp to a human-readable UTC time string */
export const formatLastContact = (unix: number): string => {
  const d = new Date(unix * 1000);
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC' }) + ' UTC';
};

/**
 * Format altitude with commas.
 * Input is always feet; pass `metric: true` to display metres instead.
 */
export const formatAltitude = (ft: number | null, metric = false): string => {
  if (ft === null) return '—';
  return metric
    ? feetToMetres(ft).toLocaleString() + ' m'
    : ft.toLocaleString() + ' ft';
};

/** Format altitude with source qualifier (distinguishing GPS/GEO fallback from barometric) */
export const formatAltitudeWithType = (
  ft: number | null,
  type?: 'BARO' | 'GEO' | null,
  metric = false,
): string => {
  if (ft === null) return '—';
  const qualifier = type === 'GEO' ? ' (GPS)' : '';
  return `${formatAltitude(ft, metric)}${qualifier}`;
};

/**
 * Format speed.
 * Input is always knots; pass `metric: true` to display km/h instead.
 */
export const formatSpeed = (kts: number | null, metric = false): string => {
  if (kts === null) return '—';
  return metric
    ? knotsToKmh(kts).toLocaleString() + ' km/h'
    : kts.toLocaleString() + ' kt';
};

/** Format heading */
export const formatHeading = (deg: number | null): string =>
  deg === null ? '—' : `${deg}°`;

/**
 * Format vertical rate.
 * Input is always feet per minute; pass `metric: true` for m/s.
 */
export const formatVr = (fpm: number | null, metric = false): string => {
  if (fpm === null) return '—';
  const sign = fpm > 0 ? '+' : '';
  return metric
    ? `${sign}${fpmToMs(fpm).toLocaleString()} m/s`
    : `${sign}${fpm.toLocaleString()} fpm`;
};
