'use client';

import { AircraftDisplay } from '@/types/aircraft';

/** Returns an SVG data URL for an aircraft marker with heading indicator */
export function createAircraftMarkerSVG(heading: number, isSelected: boolean): string {
  const color = isSelected ? '#57b7c7' : '#c9c7c0';
  const strokeColor = isSelected ? '#23444c' : '#3a3d3b';
  const size = 24;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">
    <g transform="rotate(${heading}, 12, 12)">
      <!-- Aircraft body -->
      <polygon points="12,3 16,19 12,16 8,19" fill="${color}" stroke="${strokeColor}" stroke-width="1"/>
      <!-- Wings -->
      <polygon points="4,14 12,11 20,14 12,12" fill="${color}" stroke="${strokeColor}" stroke-width="0.5"/>
      <!-- Tail -->
      <polygon points="9,18 12,16 15,18 12,20" fill="${color}" stroke="${strokeColor}" stroke-width="0.5"/>
    </g>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createGroundMarkerSVG(isSelected: boolean): string {
  const color = isSelected ? '#57b7c7' : '#83867f';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
    <rect x="2" y="2" width="12" height="12" rx="1" fill="${color}" opacity="0.85"/>
    <line x1="8" y1="2" x2="8" y2="14" stroke="#141615" stroke-width="1"/>
    <line x1="2" y1="8" x2="14" y2="8" stroke="#141615" stroke-width="1"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
