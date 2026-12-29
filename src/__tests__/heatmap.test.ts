import { describe, it, expect } from 'vitest';
import { resolveHeatmapPoints, buildHeatmapGeoJSON, heatmapSignature } from '@/lib/heatmap';
import type { AircraftDisplay } from '@/types/aircraft';

function makeAircraft(overrides: Partial<AircraftDisplay> = {}): AircraftDisplay {
  return {
    icao24: 'TEST01',
    callsign: 'TEST01',
    originCountry: 'Test',
    altitudeFt: 35000,
    altitudeType: 'BARO',
    speedKnots: 450,
    headingDeg: 90,
    verticalRateFpm: 0,
    onGround: false,
    latitude: 19.076,
    longitude: 72.877,
    lastContact: 1700000000,
    isDemo: false,
    ...overrides,
  };
}

describe('resolveHeatmapPoints', () => {
  it('prefers historical analytics points when present', () => {
    const historical = [{ lat: 19.1, lon: 72.9 }];
    expect(resolveHeatmapPoints(historical, [makeAircraft()])).toEqual(historical);
  });

  it('falls back to current aircraft positions when analytics window is empty', () => {
    const points = resolveHeatmapPoints([], [makeAircraft(), makeAircraft({ latitude: null })]);
    expect(points).toEqual([{ lat: 19.076, lon: 72.877 }]);
  });

  it('falls back when analytics data is undefined', () => {
    expect(resolveHeatmapPoints(undefined, [makeAircraft()])).toHaveLength(1);
  });

  it('drops invalid coordinates', () => {
    expect(resolveHeatmapPoints([{ lat: 999, lon: 0 }], [])).toEqual([]);
  });
});

describe('buildHeatmapGeoJSON', () => {
  it('emits [lon, lat] coordinate order', () => {
    const geojson = buildHeatmapGeoJSON([{ lat: 19.076, lon: 72.877 }]);
    expect(geojson.features[0].geometry.coordinates).toEqual([72.877, 19.076]);
    expect(geojson.features[0].properties).toEqual({ weight: 1 });
  });
});

describe('heatmapSignature', () => {
  const pts = [{ lat: 19.076, lon: 72.877 }, { lat: 19.2, lon: 72.95 }];

  it('is stable for equal content in a fresh array', () => {
    expect(heatmapSignature([...pts], true)).toBe(heatmapSignature(pts, true));
  });

  it('changes when points change', () => {
    expect(heatmapSignature([{ lat: 19.5, lon: 72.877 }], true)).not.toBe(
      heatmapSignature(pts, true),
    );
  });

  it('is off when hidden or empty', () => {
    expect(heatmapSignature(pts, false)).toBe('off');
    expect(heatmapSignature([], true)).toBe('off');
    expect(heatmapSignature(undefined, true)).toBe('off');
  });
});
