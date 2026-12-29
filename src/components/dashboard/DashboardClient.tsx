'use client';

import { useMemo, useState, useCallback } from 'react';
import { useAircraftData } from '@/hooks/useAircraftData';
import { useAircraftHistory } from '@/hooks/useAircraftHistory';
import { useConflicts } from '@/hooks/useConflicts';
import { normalizeAircraft } from '@/lib/normalize';
import { computeMetrics } from '@/lib/metrics';
import { MetricCard } from './MetricCard';
import { AircraftTable } from '@/components/aircraft/AircraftTable';
import { AircraftDetailPanel } from '@/components/aircraft/AircraftDetailPanel';
import { MapView } from '@/components/map/MapView';
import { AppShell } from '@/components/layout/AppShell';
import { formatAltitude, formatSpeed } from '@/lib/units';
import { useSettings } from '@/lib/settings';
import { Layers, Tag, Loader2 } from 'lucide-react';

/**
 * DashboardClient
 *
 * Owns the aircraft data lifecycle. Calls the useAircraftData hook which
 * polls the backend and derives the connection state. Passes state up to
 * AppShell so the TopBar badge and last-updated timestamp are always accurate.
 *
 * Falls back to explicitly-labelled DEMO data when the backend is unavailable.
 */
export function DashboardClient() {
  const {
    aircraft: rawAircraft,
    connectionState,
    backendConnected,
    isRateLimited,
    isDemo,
    lastUpdated,
    isLoading,
    error,
  } = useAircraftData();

  const [selectedIcao, setSelectedIcao] = useState<string | null>(null);
  const { settings, updateSettings } = useSettings();
  const { metricUnits, showLabels, showGroundTraffic } = settings;
  const [historyWindow, setHistoryWindow] = useState<number>(3600);

  const aircraft = useMemo(() => rawAircraft.map(normalizeAircraft), [rawAircraft]);
  const metrics = useMemo(() => computeMetrics(aircraft), [aircraft]);

  const selectedAircraft = useMemo(
    () => aircraft.find((a) => a.icao24 === selectedIcao) ?? null,
    [aircraft, selectedIcao],
  );

  const { history: historyPoints, isLoading: historyLoading } = useAircraftHistory(
    selectedIcao,
    historyWindow,
  );

  const { events: conflictEvents } = useConflicts(50, isDemo ? 0 : 20_000);
  const activeConflictPairs = useMemo(
    () => (isDemo ? [] : conflictEvents.filter((c) => c.status === 'ACTIVE')),
    [conflictEvents, isDemo],
  );

  const handleSelect = useCallback((icao: string) => {
    setSelectedIcao((prev) => (prev === icao ? null : icao));
  }, []);

  const toggleBtn =
    'flex items-center gap-1.5 rounded-[3px] border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground hover:border-primary/60 hover:text-foreground transition-colors';
  const activeToggle = 'border-primary/60 text-primary'; 

  return (
    <AppShell mode={connectionState} pageTitle="Dashboard" lastUpdated={lastUpdated}>
      <div className="flex h-full flex-col gap-0 overflow-hidden bg-background">
        {/* Cold start disconnect error banner — demo fallback */}
        {error && connectionState === 'DISCONNECTED' && (
          <div className="flex items-center gap-2 border-b border-red-800/50 bg-red-950/30 px-4 py-2 text-[11px] text-red-400 shrink-0">
            <span className="font-semibold">Backend unreachable:</span>
            <span className="font-mono">{error}</span>
            <span className="ml-auto text-red-500/60">Showing simulated demo data</span>
          </div>
        )}

        {/* Warm disconnect error banner — retained real data */}
        {error && !backendConnected && connectionState === 'STALE' && (
          <div className="flex items-center gap-2 border-b border-amber-800/50 bg-amber-950/30 px-4 py-2 text-[11px] text-amber-400 shrink-0">
            <span className="font-semibold">Backend connection lost:</span>
            <span className="font-mono">{error}</span>
            <span className="ml-auto text-amber-500/80">Displaying retained real data (stale)</span>
          </div>
        )}

        {/* Upstream rate limit banner */}
        {isRateLimited && backendConnected && (
          <div className="flex items-center gap-2 border-b border-amber-800/40 bg-amber-950/20 px-4 py-1.5 text-[11px] text-amber-400 shrink-0">
            <span className="font-semibold">OpenSky rate limit:</span>
            <span>Upstream quota backoff active. Displaying cached observations.</span>
          </div>
        )}

        {/* Loading skeleton for initial fetch */}
        {isLoading && (
          <div className="flex items-center gap-2 border-b border-border bg-card/50 px-4 py-2 text-[11px] text-muted-foreground shrink-0">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Connecting to data source…</span>
          </div>
        )}

        {/* Metrics strip */}
        <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-3 lg:grid-cols-6 shrink-0 z-10">
          <MetricCard label="Tracked" value={metrics.totalTracked} accent className="rounded-none border-0 shadow-none bg-card" />
          <MetricCard label="Airborne" value={metrics.airborne} accent className="rounded-none border-0 shadow-none bg-card" />
          <MetricCard label="On Ground" value={metrics.onGround} className="rounded-none border-0 shadow-none bg-card" />
          <MetricCard label="High Alt" value={metrics.highAltitude} sub={metricUnits ? '> 9,144 m' : '> 30,000 ft'} className="rounded-none border-0 shadow-none bg-card" />
          <MetricCard
            label="Avg Altitude"
            value={formatAltitude(metrics.averageAltitudeFt, metricUnits)}
            className="rounded-none border-0 shadow-none bg-card"
          />
          <MetricCard
            label="Avg Speed"
            value={formatSpeed(metrics.averageSpeedKnots, metricUnits)}
            className="rounded-none border-0 shadow-none bg-card"
          />
        </div>

        {/* Main area: Map + List/Details (stacked on small screens) */}
        <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
          {/* Map Area */}
          <div className="relative flex min-h-[45vh] w-full flex-col border-b border-border bg-background lg:min-h-0 lg:w-[65%] lg:border-b-0 lg:border-r">
            <div className="absolute left-3 top-3 z-10 flex flex-col gap-1.5">
              <button
                onClick={() => updateSettings({ showLabels: !showLabels })}
                className={`${toggleBtn} ${showLabels ? activeToggle : ''}`}
                aria-pressed={showLabels}
                aria-label="Toggle callsign labels"
              >
                <Tag className="h-3.5 w-3.5" aria-hidden />
                Labels
              </button>
              <button
                onClick={() => updateSettings({ showGroundTraffic: !showGroundTraffic })}
                className={`${toggleBtn} ${showGroundTraffic ? activeToggle : ''}`}
                aria-pressed={showGroundTraffic}
                aria-label="Toggle ground traffic visibility"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden />
                Ground
              </button>
            </div>
            <MapView
              aircraft={aircraft}
              selectedIcao={selectedIcao}
              onSelectAircraft={handleSelect}
              showLabels={showLabels}
              showGroundTraffic={showGroundTraffic}
              isDemo={isDemo}
              connectionState={connectionState}
              historyPoints={historyPoints}
              conflictPairs={activeConflictPairs}
            />
          </div>

          {/* Sidebar Area: List or Details */}
          <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-sidebar lg:w-[35%] lg:flex-none">
            {selectedAircraft ? (
              <AircraftDetailPanel
                aircraft={selectedAircraft}
                onClose={() => setSelectedIcao(null)}
                historyPoints={historyPoints}
                historyLoading={historyLoading}
                historyWindow={historyWindow}
                onHistoryWindowChange={setHistoryWindow}
              />
            ) : (
              <div className="flex-1 overflow-auto p-3">
                <AircraftTable
                  aircraft={aircraft}
                  selectedIcao={selectedIcao}
                  onSelect={handleSelect}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
