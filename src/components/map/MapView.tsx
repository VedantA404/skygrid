'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Map as MapLibreMap,
  Marker,
  Popup,
  AttributionControl,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { AircraftDisplay, AircraftHistoryPoint, AppMode } from '@/types/aircraft';
import type { HeatmapPoint } from '@/types/analytics';
import type { ConflictEventRecord } from '@/types/conflicts';
import { createAircraftMarkerSVG, createGroundMarkerSVG } from '@/components/aircraft/AircraftMarker';
import { MapControls } from './MapControls';
import { useSettings } from '@/lib/settings';
import { buildHeatmapGeoJSON, heatmapSignature } from '@/lib/heatmap';

const DEFAULT_CENTER: [number, number] = [72.8777, 19.076]; // Mumbai
const DEFAULT_ZOOM = 8;

const FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'osm-tiles': {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm-tiles',
      paint: {
        'raster-opacity': 0.6,
        'raster-saturation': -1,
        'raster-brightness-min': 0,
        'raster-brightness-max': 0.3,
      },
    },
  ],
};

/** Light basemap: same OSM tiles without the darkening filter. */
const LIGHT_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'osm-tiles': {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm-tiles',
      paint: {
        'raster-opacity': 0.9,
        'raster-saturation': -0.3,
      },
    },
  ],
};


/**
 * The configured basemap style (NEXT_PUBLIC_MAP_STYLE_URL) references sprite
 * images such as "circle-11" that its sprite sheet does not contain, which
 * makes MapLibre log "Image could not be loaded" and drop those symbols.
 * Generate a simple filled circle in the design palette for any missing
 * "circle-N" image (N = radius in px) instead of leaving a hole in the map.
 */
function makeCircleImage(radius: number): ImageData | null {
  const scale = 2; // draw at 2x for retina sharpness
  const size = Math.max(2, Math.round(radius * 2 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const centre = size / 2;
  ctx.beginPath();
  ctx.arc(centre, centre, centre - scale, 0, Math.PI * 2);
  ctx.fillStyle = '#57B7C7';
  ctx.fill();
  ctx.lineWidth = scale;
  ctx.strokeStyle = '#111312';
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

interface MapViewProps {
  aircraft: AircraftDisplay[];
  selectedIcao: string | null;
  onSelectAircraft: (icao: string) => void;
  showLabels: boolean;
  showGroundTraffic: boolean;
  /** True when all visible aircraft are simulated demo records */
  isDemo?: boolean;
  /** Current connection state — controls which overlay banners are shown */
  connectionState?: AppMode;
  /** Historical position points for selected aircraft */
  historyPoints?: AircraftHistoryPoint[];
  /** Heatmap points from analytics endpoint */
  heatmapPoints?: HeatmapPoint[];
  /** Whether to render the heatmap layer */
  showHeatmap?: boolean;
  /** Optional experimental conflict separation pairs to highlight on map */
  conflictPairs?: ConflictEventRecord[];
}

export function MapView({
  aircraft,
  selectedIcao,
  onSelectAircraft,
  showLabels,
  showGroundTraffic,
  isDemo = false,
  connectionState,
  historyPoints,
  heatmapPoints,
  showHeatmap = false,
  conflictPairs = [],
}: MapViewProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const popupsRef = useRef<Map<string, Popup>>(new Map());
  const [mapError, setMapError] = useState<string | null>(null);

  const styleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL || '';

  const { settings } = useSettings();
  const darkMap = settings.darkMap;
  // A custom style URL (env) takes precedence over the dark/light toggle.
  const fallbackStyle = darkMap ? FALLBACK_STYLE : LIGHT_FALLBACK_STYLE;
  const fallbackStyleRef = useRef(fallbackStyle);
  fallbackStyleRef.current = fallbackStyle;
  const prevDarkMapRef = useRef<boolean | null>(null);
  // Latest heatmap props, so the styledata handler can re-apply data +
  // visibility after setStyle wipes sources/layers (dark/light toggle).
  const heatmapRef = useRef({ points: heatmapPoints, show: showHeatmap });
  heatmapRef.current = { points: heatmapPoints, show: showHeatmap };
  // Last dataset actually pushed into the GeoJSON source. Guards against
  // re-tiling identical data on every aircraft poll / styledata event.
  const heatmapSignatureRef = useRef<string | null>(null);

  // Switch basemap when the dark-map setting changes (markers are DOM
  // elements and survive; trail/heatmap layers are re-added on styledata).
  useEffect(() => {
    if (prevDarkMapRef.current === null) {
      prevDarkMapRef.current = darkMap;
      return;
    }
    if (prevDarkMapRef.current === darkMap) return;
    prevDarkMapRef.current = darkMap;
    const map = mapRef.current;
    if (!map || styleUrl) return;
    map.setStyle(darkMap ? FALLBACK_STYLE : LIGHT_FALLBACK_STYLE);
  }, [darkMap, styleUrl]);

  const ensureTrailLayers = useCallback((map: MapLibreMap) => {
    if (!map.isStyleLoaded()) return false;

    // ── Heatmap source & layer (must be BEFORE trail and marker layers) ──
    if (!map.getSource('heatmap-source')) {
      map.addSource('heatmap-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    if (!map.getLayer('heatmap-layer')) {
      map.addLayer({
        id: 'heatmap-layer',
        type: 'heatmap',
        source: 'heatmap-source',
        paint: {
          // Weight comes from the GeoJSON property buildHeatmapGeoJSON sets.
          'heatmap-weight': ['get', 'weight'],
          // Strong enough that ~30 live points (or sparse history) are
          // unmistakable at the default zoom 8, not a faint brown smudge:
          // larger radius, higher intensity, and a colour ramp that is
          // already visible at very low density (steel-cyan -> amber -> red).
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 1.5, 8, 2.4, 14, 3],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 15, 7, 35, 8, 45, 10, 65, 14, 90],
          'heatmap-opacity': 0.85,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0, 'rgba(0,0,0,0)',
            0.05, 'rgba(87,183,199,0.55)',
            0.25, 'rgba(64,190,140,0.7)',
            0.45, 'rgba(217,164,65,0.8)',
            0.7, 'rgba(230,110,40,0.9)',
            1, 'rgba(220,50,30,1)',
          ],
        },
        layout: {
          visibility: 'none',
        },
      });
    }

    // Line source for historical trajectory
    if (!map.getSource('selected-aircraft-trail')) {
      map.addSource('selected-aircraft-trail', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    // Points source for historical breadcrumb dots
    if (!map.getSource('selected-aircraft-trail-points')) {
      map.addSource('selected-aircraft-trail-points', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    // Glow line (underneath main trail)
    if (!map.getLayer('selected-trail-glow')) {
      map.addLayer({
        id: 'selected-trail-glow',
        type: 'line',
        source: 'selected-aircraft-trail',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#57B7C7',
          'line-width': 7,
          'line-opacity': 0.35,
          'line-blur': 3,
        },
      });
    }

    // Crisp core trail line
    if (!map.getLayer('selected-trail-line')) {
      map.addLayer({
        id: 'selected-trail-line',
        type: 'line',
        source: 'selected-aircraft-trail',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#57B7C7',
          'line-width': 2.5,
          'line-opacity': 0.9,
        },
      });
    }

    // Waypoint dots
    if (!map.getLayer('selected-trail-points')) {
      map.addLayer({
        id: 'selected-trail-points',
        type: 'circle',
        source: 'selected-aircraft-trail-points',
        paint: {
          'circle-radius': 3.5,
          'circle-color': '#57B7C7',
          'circle-opacity': 0.8,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#111312',
        },
      });
    }

    // Experimental conflict separation lines
    if (!map.getSource('conflict-separation-lines')) {
      map.addSource('conflict-separation-lines', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    if (!map.getLayer('conflict-separation-layer')) {
      map.addLayer({
        id: 'conflict-separation-layer',
        type: 'line',
        source: 'conflict-separation-lines',
        paint: {
          'line-color': ['match', ['get', 'severity'], 'CRITICAL', '#C4503F', 'WARNING', '#D9A441', '#57B7C7'],
          'line-width': 2.5,
          'line-dasharray': [2, 2],
          'line-opacity': 0.9,
        },
      });
    }

    return true;
  }, []);

  // Push current heatmap data + visibility into the map. Safe to call
  // repeatedly; creates source/layer first if a style switch removed them.
  const renderHeatmap = useCallback((map: MapLibreMap) => {
    // If a style switch wiped the source, the recreated one starts empty,
    // so forget the signature and force the next setData through.
    if (!map.getSource('heatmap-source')) heatmapSignatureRef.current = null;
    if (!ensureTrailLayers(map)) return;
    const source = map.getSource('heatmap-source') as GeoJSONSource | undefined;
    if (!source) return;
    const { points, show } = heatmapRef.current;
    const visible = Boolean(show && points && points.length > 0);
    const signature = heatmapSignature(points, visible);
    if (signature !== heatmapSignatureRef.current) {
      heatmapSignatureRef.current = signature;
      source.setData(
        visible ? buildHeatmapGeoJSON(points!) : { type: 'FeatureCollection', features: [] },
      );
    }
    if (map.getLayer('heatmap-layer')) {
      const visibility = visible ? 'visible' : 'none';
      if (map.getLayoutProperty('heatmap-layer', 'visibility') !== visibility) {
        map.setLayoutProperty('heatmap-layer', 'visibility', visibility);
      }
    }
  }, [ensureTrailLayers]);

  // Initialise map
  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    // Fix worker URL resolution for Next.js / Turbopack.
    setWorkerUrl('/maplibre-gl-worker.mjs');

    const map = new MapLibreMap({
      container: mapContainer.current,
      style: styleUrl || fallbackStyleRef.current,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      attributionControl: false,
    });

    // Supply generated circles for sprite images the basemap style
    // references but does not ship (e.g. "circle-11"). Fires again after
    // setStyle, so dark/light switching stays covered.
    map.on('styleimagemissing', (e) => {
      if (map.hasImage(e.id)) return;
      const match = /^circle-(\d+(?:\.\d+)?)$/.exec(e.id);
      if (!match) return;
      const image = makeCircleImage(parseFloat(match[1]));
      if (image) {
        map.addImage(e.id, image, { pixelRatio: 2 });
      }
    });

    map.on('error', (e) => {
      console.warn('MapLibre style load failed, using fallback', e);
      if (!map.isStyleLoaded()) {
        map.setStyle(fallbackStyleRef.current); 
        setMapError('Map tile service unavailable. Using fallback basemap.');
      }
    });

    map.on('load', () => {
      ensureTrailLayers(map);
      renderHeatmap(map);
    });

    map.on('styledata', () => {
      ensureTrailLayers(map);
      // setStyle (dark/light toggle) recreates the heatmap source empty
      // and hidden — re-apply current data/visibility every time.
      renderHeatmap(map);
    });

    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      popupsRef.current.forEach((p) => p.remove());
      popupsRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ensureTrailLayers]);

  // Update historical trail layer when selected aircraft or historyPoints change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateConflictLines = () => {
      if (!ensureTrailLayers(map)) return;
      const src = map.getSource('conflict-separation-lines') as GeoJSONSource | undefined;
      if (!src) return;
      const features = conflictPairs
        .filter((p) => p.status === 'ACTIVE')
        .map((p) => ({
          type: 'Feature' as const,
          properties: {
            id: p.id,
            severity: p.severity,
            horizontalSepNm: p.horizontalSepNm,
          },
          geometry: {
            type: 'LineString' as const,
            coordinates: [
              [p.aircraftALon, p.aircraftALat],
              [p.aircraftBLon, p.aircraftBLat],
            ],
          },
        }));
      src.setData({ type: 'FeatureCollection', features });
    };

    if (map.isStyleLoaded()) {
      updateConflictLines();
    } else {
      map.once('styledata', updateConflictLines);
    }
  }, [conflictPairs, ensureTrailLayers]);

  // Update historical trail layer when selected aircraft or historyPoints change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const renderTrail = () => {
      if (!ensureTrailLayers(map)) return;

      const lineSource = map.getSource('selected-aircraft-trail') as GeoJSONSource | undefined;
      const pointsSource = map.getSource('selected-aircraft-trail-points') as GeoJSONSource | undefined;
      if (!lineSource || !pointsSource) return;

      if (!selectedIcao) {
        lineSource.setData({ type: 'FeatureCollection', features: [] });
        pointsSource.setData({ type: 'FeatureCollection', features: [] });
        return;
      }

      const coords: [number, number][] = [];

      if (historyPoints && historyPoints.length > 0) {
        for (const pt of historyPoints) {
          if (typeof pt.longitude === 'number' && typeof pt.latitude === 'number') {
            coords.push([pt.longitude, pt.latitude]);
          }
        }
      }

      // Smoothly connect the historical trail to the current position of the active aircraft
      const currentSelected = aircraft.find((a) => a.icao24 === selectedIcao);
      if (
        currentSelected &&
        typeof currentSelected.longitude === 'number' &&
        typeof currentSelected.latitude === 'number'
      ) {
        const liveCoord: [number, number] = [currentSelected.longitude, currentSelected.latitude];
        const lastCoord = coords[coords.length - 1];
        if (!lastCoord || lastCoord[0] !== liveCoord[0] || lastCoord[1] !== liveCoord[1]) {
          coords.push(liveCoord);
        }
      }

      // Update line layer
      if (coords.length >= 2) {
        lineSource.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: coords,
              },
              properties: {},
            },
          ],
        });
      } else {
        lineSource.setData({ type: 'FeatureCollection', features: [] });
      }

      // Update points layer
      if (coords.length > 0) {
        pointsSource.setData({
          type: 'FeatureCollection',
          features: coords.map((c) => ({
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: c,
            },
            properties: {},
          })),
        });
      } else {
        pointsSource.setData({ type: 'FeatureCollection', features: [] });
      }
    };

    if (map.isStyleLoaded()) {
      renderTrail();
    } else {
      map.once('styledata', renderTrail);
    }
  }, [aircraft, selectedIcao, historyPoints, ensureTrailLayers]);

  // Update heatmap layer when heatmapPoints or showHeatmap changes.
  // If the style is still loading, the styledata handler re-applies it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) {
      renderHeatmap(map);
    } else {
      map.once('styledata', () => renderHeatmap(map));
    }
  }, [heatmapPoints, showHeatmap, renderHeatmap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const visible = aircraft.filter((a) => {
      if (a.latitude === null || a.longitude === null) return false;
      if (a.onGround && !showGroundTraffic) return false;
      return true;
    });

    const visibleIds = new Set(visible.map((a) => a.icao24));

    // Remove stale markers
    markersRef.current.forEach((marker, icao) => {
      if (!visibleIds.has(icao)) {
        marker.remove();
        markersRef.current.delete(icao);
      }
    });

    // Add/update markers
    visible.forEach((a) => {
      const isSelected = a.icao24 === selectedIcao;
      const svgUrl = a.onGround
        ? createGroundMarkerSVG(isSelected)
        : createAircraftMarkerSVG(a.headingDeg ?? 0, isSelected);

      const el = document.createElement('div');
      el.style.width = a.onGround ? '16px' : '24px';
      el.style.height = a.onGround ? '16px' : '24px';
      el.style.backgroundImage = `url("${svgUrl}")`;
      el.style.backgroundSize = 'contain';
      el.style.backgroundRepeat = 'no-repeat';
      el.style.cursor = 'pointer';
      el.setAttribute('aria-label', `Aircraft ${a.callsign}`);
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');

      if (showLabels) {
        const label = document.createElement('div');
        label.textContent = a.callsign;
        label.style.cssText = `
          position: absolute;
          top: -14px;
          left: 50%;
          transform: translateX(-50%);
          font-size: 9px;
          font-family: monospace;
          color: ${isSelected ? (darkMap ? '#57B7C7' : '#35707E') : darkMap ? '#9A9D98' : '#3A3D3B'};
          white-space: nowrap;
          pointer-events: none;
          text-shadow: 0 1px 2px ${darkMap ? '#000' : 'rgba(255,255,255,0.8)'};
        `;
        el.style.position = 'relative';
        el.appendChild(label);
      }

      const existing = markersRef.current.get(a.icao24);
      if (existing) {
        existing.getElement().replaceWith(el);
        existing.setLngLat([a.longitude!, a.latitude!]);
        el.addEventListener('click', () => onSelectAircraft(a.icao24));
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter') onSelectAircraft(a.icao24); });
        const newMarker = new Marker({ element: el })
          .setLngLat([a.longitude!, a.latitude!])
          .addTo(map);
        existing.remove();
        markersRef.current.set(a.icao24, newMarker);
      } else {
        el.addEventListener('click', () => onSelectAircraft(a.icao24));
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter') onSelectAircraft(a.icao24); });
        const marker = new Marker({ element: el })
          .setLngLat([a.longitude!, a.latitude!])
          .addTo(map);
        markersRef.current.set(a.icao24, marker);
      }
    });
  }, [aircraft, selectedIcao, showLabels, showGroundTraffic, onSelectAircraft, darkMap]);

  const handleReset = useCallback(() => {
    mapRef.current?.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, duration: 800 });
  }, []);

  const handleZoomIn = useCallback(() => {
    mapRef.current?.zoomIn();
  }, []);

  const handleZoomOut = useCallback(() => {
    mapRef.current?.zoomOut();
  }, []);

  return (
    <div className="relative h-full w-full">
      <div ref={mapContainer} className="h-full w-full" aria-label="Airspace map" />

      {mapError && (
        <div className="absolute bottom-10 left-1/2 -translate-x-1/2 rounded border border-amber-800 bg-amber-950/90 px-3 py-1.5 text-[10px] text-amber-400">
          {mapError}
        </div>
      )}

      <MapControls
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onReset={handleReset}
      />

      {/* Status overlays — mutually exclusive */}
      {connectionState === 'DISCONNECTED' && (
        <div className="absolute bottom-3 left-3 rounded-[3px] border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-red-400 shadow-none z-10 pointer-events-none">
          DISCONNECTED — Backend unreachable
        </div>
      )}

      {connectionState !== 'DISCONNECTED' && connectionState === 'STALE' && (
        <div className="absolute bottom-3 left-3 rounded-[3px] border border-orange-500/30 bg-orange-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-orange-400 shadow-none z-10 pointer-events-none">
          STALE — Data may be outdated
        </div>
      )}

      {connectionState === 'DEMO' && (
        <div className="absolute bottom-3 left-3 rounded-[3px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-amber-400 shadow-none z-10 pointer-events-none">
          DEMO — Simulated Traffic
        </div>
      )}
    </div>
  );
}
