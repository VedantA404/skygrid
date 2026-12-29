'use client';

import { useMemo, useState } from 'react';
import { normalizeAircraft } from '@/lib/normalize';
import { useAircraftData } from '@/hooks/useAircraftData';
import { useAircraftHistory } from '@/hooks/useAircraftHistory';
import { useZones } from '@/hooks/useZones';
import { useSettings } from '@/lib/settings';
import { MapView } from '@/components/map/MapView';
import { AircraftDetailPanel } from '@/components/aircraft/AircraftDetailPanel';
import { ZoneManager } from '@/components/zones/ZoneManager';
import { ZoneOccupancy } from '@/components/zones/ZoneOccupancy';
import { Layers, Tag, MapPin } from 'lucide-react';

const BTN =
  'flex items-center gap-1.5 rounded-[3px] border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground hover:border-primary/60 hover:text-foreground transition-colors';
const BTN_ON = 'border-primary/60 text-primary';

export function AirspaceClient() {
  const [selectedIcao, setSelectedIcao] = useState<string | null>(null);
  const [showZonePanel, setShowZonePanel] = useState(false);
  const [historyWindow, setHistoryWindow] = useState<number>(3600);

  const { settings, updateSettings } = useSettings();
  const { showLabels, showGroundTraffic } = settings;

  // Live feed — same source as the dashboard. Demo records only appear
  // via the hook's labelled fallback when the backend is unreachable.
  // (This page previously rendered hardcoded mock aircraft, so airborne/
  // ground status here never reflected real traffic.)
  const { aircraft: rawAircraft, connectionState, isDemo, error } = useAircraftData();
  const aircraft = useMemo(() => rawAircraft.map(normalizeAircraft), [rawAircraft]);
  const selectedAircraft = useMemo(
    () => aircraft.find((a) => a.icao24 === selectedIcao) ?? null,
    [aircraft, selectedIcao],
  );

  const { history: historyPoints, isLoading: historyLoading } = useAircraftHistory(
    selectedIcao,
    historyWindow,
  );

  const { zones, addZone, removeZone, toggle } = useZones();


  return (
    <div className="flex h-full overflow-hidden">
      {/* Map */}
      <div className="relative flex flex-1 flex-col">
        {/* Layer toggles */}
        <div className="absolute left-3 top-3 z-10 flex flex-col gap-1">
          <button
            onClick={() => updateSettings({ showLabels: !showLabels })}
            className={`${BTN} ${showLabels ? BTN_ON : ''}`}
            aria-pressed={showLabels}
            aria-label="Toggle callsign labels"
          >
            <Tag className="h-3.5 w-3.5" aria-hidden />
            Labels
          </button>
          <button
            onClick={() => updateSettings({ showGroundTraffic: !showGroundTraffic })}
            className={`${BTN} ${showGroundTraffic ? BTN_ON : ''}`}
            aria-pressed={showGroundTraffic}
            aria-label="Toggle ground traffic visibility"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden />
            Ground
          </button>
          <button
            onClick={() => setShowZonePanel((v) => !v)}
            className={`${BTN} ${showZonePanel ? BTN_ON : ''}`}
            aria-pressed={showZonePanel}
            aria-label="Toggle zones panel"
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden />
            Zones
          </button>
        </div>


        {error && connectionState === 'DISCONNECTED' && (
          <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-[3px] border border-red-500/30 bg-card px-2.5 py-1 text-[10px] text-red-400 pointer-events-none">
            Backend unreachable — showing simulated demo data
          </div>
        )}

        <MapView
          aircraft={aircraft}
          selectedIcao={selectedIcao}
          onSelectAircraft={(icao) => setSelectedIcao((prev) => (prev === icao ? null : icao))}
          showLabels={showLabels}
          showGroundTraffic={showGroundTraffic}
          isDemo={isDemo}
          connectionState={connectionState}
          historyPoints={historyPoints}
        />
      </div>

      {/* Right panels */}
      <div className="flex flex-col w-[35%] max-w-md shrink-0 border-l border-border bg-sidebar overflow-auto">
        {/* Zones panel */}
        {showZonePanel && (
          <div className="border-b border-border p-4">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400 mb-3">
              Monitoring Zones
            </h2>
            <ZoneOccupancy zones={zones} liveAircraft={aircraft} />
            <div className="mt-3">
              <ZoneManager
                zones={zones}
                addZone={addZone}
                removeZone={removeZone}
                toggle={toggle}
              />
            </div>
          </div>
        )}

        {/* Aircraft detail panel */}
        <div className="flex-1 overflow-auto">
          <AircraftDetailPanel
            aircraft={selectedAircraft}
            onClose={() => setSelectedIcao(null)}
            historyPoints={historyPoints}
            historyLoading={historyLoading}
            historyWindow={historyWindow}
            onHistoryWindowChange={setHistoryWindow}
          />
        </div>
      </div>
    </div>
  );
}
