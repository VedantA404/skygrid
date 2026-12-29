'use client';

import { useMemo } from 'react';
import type { MonitoringZone } from '@/types/analytics';
import type { AircraftDisplay } from '@/types/aircraft';
import { isPointInZone } from '@/lib/zoneStorage';

interface ZoneOccupancyProps {
  zones: MonitoringZone[];
  /** Current live aircraft (for real-time occupancy count) */
  liveAircraft: AircraftDisplay[];
}

/**
 * Displays the current number of live aircraft inside each enabled zone.
 * Occupancy is computed from live positions only — historical occupancy
 * is available through the analytics endpoint heatmap.
 */
export function ZoneOccupancy({ zones, liveAircraft }: ZoneOccupancyProps) {
  const enabledZones = zones.filter((z) => z.enabled);

  const occupancy = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const zone of enabledZones) {
      counts[zone.id] = 0;
      for (const ac of liveAircraft) {
        if (ac.latitude === null || ac.longitude === null) continue;
        if (isPointInZone(ac.latitude, ac.longitude, zone)) {
          counts[zone.id]!++;
        }
      }
    }
    return counts;
  }, [enabledZones, liveAircraft]);

  if (enabledZones.length === 0) {
    return (
      <p className="text-xs text-slate-600 text-center py-2">
        Enable a zone to see live occupancy
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {enabledZones.map((zone) => {
        const count = occupancy[zone.id] ?? 0;
        return (
          <div
            key={zone.id}
            className="flex items-center justify-between rounded-[3px] border border-slate-700/60 bg-slate-800/30 px-3 py-2"
          >
            <div>
              <p className="text-xs font-medium text-slate-300">{zone.name}</p>
              <p className="text-[10px] text-slate-600 font-mono mt-0.5">
                Live aircraft inside zone
              </p>
            </div>
            <div
              className={[
                'min-w-[2rem] text-center rounded-[3px] px-2 py-1 text-sm font-bold font-mono tabular-nums',
                count > 0
                  ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-300'
                  : 'bg-slate-700/50 border border-slate-600 text-slate-500',
              ].join(' ')}
              aria-label={`${count} aircraft in ${zone.name}`}
            >
              {count}
            </div>
          </div>
        );
      })}
    </div>
  );
}
