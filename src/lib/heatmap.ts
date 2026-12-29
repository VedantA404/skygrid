import type { AircraftDisplay } from '@/types/aircraft';
import type { HeatmapPoint } from '@/types/analytics';

/**
 * Heatmap data helpers.
 *
 * The analytics endpoint serves historical positions from the last hour.
 * When that window is empty (server just started, upstream rate-limited,
 * or no observations recorded yet) the heatmap used to render nothing at
 * all, so the toggle appeared broken. Fall back to the current aircraft
 * positions so the layer always reflects the traffic on screen, and use
 * the richer historical points as soon as they exist.
 */
export function resolveHeatmapPoints(
  analyticsPoints: HeatmapPoint[] | undefined,
  aircraft: AircraftDisplay[],
): HeatmapPoint[] {
  const historical = (analyticsPoints ?? []).filter(isValidPoint);
  if (historical.length > 0) return historical;
  return aircraft
    .filter((a) => a.latitude !== null && a.longitude !== null)
    .map((a) => ({ lat: a.latitude as number, lon: a.longitude as number }))
    .filter(isValidPoint);
}

function isValidPoint(pt: HeatmapPoint): boolean {
  return (
    Number.isFinite(pt.lat) &&
    Number.isFinite(pt.lon) &&
    pt.lat >= -90 &&
    pt.lat <= 90 &&
    pt.lon >= -180 &&
    pt.lon <= 180
  );
}

/** Build the GeoJSON FeatureCollection MapLibre expects ([lon, lat] order). */
export function buildHeatmapGeoJSON(points: HeatmapPoint[]) {
  return {
    type: 'FeatureCollection' as const,
    features: points.filter(isValidPoint).map((pt) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [pt.lon, pt.lat] },
      properties: { weight: 1 },
    })),
  };
}

/**
 * Cheap content signature for a heatmap dataset. MapView uses this to
 * avoid calling source.setData() when nothing actually changed: the
 * Airspace page re-renders on every aircraft poll and resolveHeatmapPoints
 * returns a fresh array each time, so without this guard the GeoJSON
 * source was re-tiled in the worker on every poll (and on every
 * styledata event), which can starve the heatmap layer of finished tiles.
 */
export function heatmapSignature(points: HeatmapPoint[] | undefined, show: boolean): string {
  if (!show || !points || points.length === 0) return 'off';
  let hash = points.length;
  for (const pt of points) {
    hash = (hash * 31 + Math.round(pt.lat * 10000)) | 0;
    hash = (hash * 31 + Math.round(pt.lon * 10000)) | 0;
  }
  return `${points.length}:${hash}`;
}
