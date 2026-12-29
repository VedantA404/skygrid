'use client';

import { useMemo, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  AlertCircle,
  AlertTriangle,
  Clock,
  Plane,
  Sparkles,
  ShieldAlert,
  Loader2,
  Search,
} from 'lucide-react';
import { useReplay } from '@/hooks/useReplay';
import { MapView } from '@/components/map/MapView';
import { computeFlightIntelligence, formatTrackedDuration } from '@/lib/flightIntelligence';
import {
  metresToFeet,
  msToKnots,
  msToFpm,
  formatAltitude,
  formatSpeed,
  formatHeading,
  formatVr,
} from '@/lib/units';
import {
  REPLAY_SPEEDS,
  REPLAY_WINDOWS,
  type ReplayTimelineEvent,
} from '@/types/replay';
import type { AircraftDisplay } from '@/types/aircraft';
import { AddToInvestigationButton } from '@/components/investigations/AddToInvestigationButton';

interface ReplayWorkspaceProps {
  initialIcao?: string | null;
  initialIncidentId?: number | null;
}

function fmtUtc(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(
    d.getUTCMinutes(),
  ).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')} UTC`;
}

function eventBadgeClass(event: ReplayTimelineEvent): string {
  if (event.kind === 'INCIDENT') {
    return 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300';
  }
  if (event.kind === 'PATTERN') {
    return 'border-violet-500/40 bg-violet-500/10 text-violet-300';
  }
  if (event.severity === 'CRITICAL') {
    return 'border-red-500/40 bg-red-500/10 text-red-300';
  }
  return 'border-amber-500/40 bg-amber-500/10 text-amber-300';
}

export function ReplayWorkspace({
  initialIcao = null,
  initialIncidentId = null,
}: ReplayWorkspaceProps) {
  const {
    aircraftList,
    selectedIcao,
    setSelectedIcao,
    windowSeconds,
    setWindowSeconds,
    replayData,
    positions,
    gaps,
    events,
    incidents,
    patternAnalysis,
    isLoadingTrack,
    error,
    isPlaying,
    togglePlay,
    currentIndex,
    seekToIndex,
    jumpToStart,
    jumpToEnd,
    seekToTimestamp,
    speed,
    setSpeed,
    currentPosition,
  } = useReplay({ initialIcao, initialWindow: initialIncidentId ? 0 : 3600 });

  const [manualInput, setManualInput] = useState(initialIcao ?? '');

  // Progressive trail: only recorded points up to currentIndex
  const revealedTrail = useMemo(
    () => positions.slice(0, currentIndex + 1),
    [positions, currentIndex],
  );

  // Build AircraftDisplay for MapView marker positioned at the active waypoint
  const replayAircraft = useMemo<AircraftDisplay[]>(() => {
    if (!currentPosition || !selectedIcao) return [];
    const altFt =
      currentPosition.altitude !== null ? metresToFeet(currentPosition.altitude) : null;
    const speedKnots =
      currentPosition.velocity !== null ? msToKnots(currentPosition.velocity) : null;
    const verticalRateFpm =
      currentPosition.verticalRate !== null ? msToFpm(currentPosition.verticalRate) : null;

    return [
      {
        icao24: selectedIcao,
        callsign: currentPosition.callsign ?? replayData?.callsign ?? selectedIcao.toUpperCase(),
        originCountry: currentPosition.originCountry ?? 'Unknown',
        altitudeFt: altFt,
        altitudeType: currentPosition.altitudeType,
        speedKnots,
        headingDeg: currentPosition.heading !== null ? Math.round(currentPosition.heading) : null,
        verticalRateFpm,
        onGround: currentPosition.onGround,
        latitude: currentPosition.latitude,
        longitude: currentPosition.longitude,
        lastContact: currentPosition.timestamp,
        isDemo: false,
      },
    ];
  }, [currentPosition, selectedIcao, replayData?.callsign]);

  const intelligence = useMemo(
    () => computeFlightIntelligence(positions, currentPosition?.onGround),
    [positions, currentPosition?.onGround],
  );

  const focusedIncident = useMemo(
    () =>
      initialIncidentId !== null
        ? incidents.find((inc) => inc.id === initialIncidentId) ?? null
        : null,
    [incidents, initialIncidentId],
  );

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = manualInput.trim().toLowerCase();
    if (cleaned) {
      setSelectedIcao(cleaned);
    }
  }

  return (
    <div className="flex h-full flex-col lg:flex-row overflow-hidden bg-background">
      {/* Left: Map + Replay Controls */}
      <div className="flex flex-1 flex-col min-w-0 min-h-[380px]">
        {/* Top selector toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 bg-[#171918] px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <Plane className="h-4 w-4 text-cyan-400" aria-hidden />
            <select
              value={selectedIcao ?? ''}
              aria-label="Select aircraft for replay"
              onChange={(e) => {
                const val = e.target.value;
                setManualInput(val);
                setSelectedIcao(val || null);
              }}
              className="rounded-[3px] border border-slate-700 bg-[#111312] px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">Select recorded aircraft…</option>
              {aircraftList.map((ac) => (
                <option key={ac.icao24} value={ac.icao24}>
                  {ac.callsign ? `${ac.callsign} (${ac.icao24.toUpperCase()})` : ac.icao24.toUpperCase()} — {ac.positionCount} pts
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleManualSubmit} className="flex items-center gap-1">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-2 h-3 w-3 text-slate-500" aria-hidden />
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="ICAO24 / callsign"
                aria-label="Enter ICAO24 or callsign"
                className="w-36 rounded-[3px] border border-slate-700 bg-[#111312] pl-7 pr-2 py-1.5 font-mono text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-[3px] border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20"
            >
              Load
            </button>
          </form>

          {/* Time window buttons */}
          <div className="ml-auto flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-slate-500 mr-0.5" aria-hidden />
            {REPLAY_WINDOWS.map((w) => (
              <button
                key={w.label}
                type="button"
                onClick={() => setWindowSeconds(w.seconds)}
                aria-pressed={windowSeconds === w.seconds}
                aria-label={`Replay window ${w.label}`}
                className={[
                  'rounded border px-2 py-1 font-mono text-[11px] transition-colors',
                  windowSeconds === w.seconds
                    ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-300 font-semibold'
                    : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200',
                ].join(' ')}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        {/* Focused incident banner */}
        {focusedIncident && (
          <div className="flex items-center gap-2 border-b border-cyan-500/30 bg-cyan-500/10 px-4 py-1.5 text-xs text-cyan-200">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              Investigating Incident #{focusedIncident.id}: <strong>{focusedIncident.title}</strong> ({focusedIncident.status})
            </span>
          </div>
        )}

        {/* MapLibre viewport */}
        <div className="relative flex-1 min-h-[260px]">
          <MapView
            aircraft={replayAircraft}
            selectedIcao={selectedIcao}
            onSelectAircraft={() => {}}
            showLabels={true}
            showGroundTraffic={true}
            isDemo={false}
            historyPoints={revealedTrail}
          />

          {isLoadingTrack && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#111312]/60-[1px]">
              <div className="flex items-center gap-2 rounded-[3px] border border-slate-700 bg-[#171918] px-4 py-2 text-xs text-cyan-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading historical track…
              </div>
            </div>
          )}

          {!isLoadingTrack && selectedIcao && positions.length === 0 && !error && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
              <div className="rounded-[3px] border border-slate-700 bg-[#171918]/95 px-5 py-4 text-center shadow-none">
                <p className="text-sm font-medium text-slate-200">
                  No recorded historical positions found
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  No SQLite observations exist for {selectedIcao.toUpperCase()} in the selected time window.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Replay controls bar */}
        <div className="border-t border-slate-800 bg-[#171918] px-4 py-3 space-y-2.5">
          {error && (
            <div className="flex items-center gap-2 rounded-[3px] border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-400" role="alert">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Scrubber */}
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={Math.max(0, positions.length - 1)}
              value={Math.min(currentIndex, Math.max(0, positions.length - 1))}
              disabled={positions.length <= 1}
              onChange={(e) => seekToIndex(Number(e.target.value))}
              aria-label="Replay timeline scrubber"
              className="flex-1 accent-cyan-400 disabled:opacity-40"
            />
            <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
              {positions.length > 0 ? `${currentIndex + 1} / ${positions.length}` : '0 / 0'}
            </span>
          </div>

          {/* Buttons + speed + timestamp */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={jumpToStart}
                disabled={positions.length === 0}
                aria-label="Jump to beginning"
                className="rounded-[3px] border border-slate-700 p-1.5 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                disabled={positions.length <= 1}
                aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
                className="inline-flex items-center gap-1.5 rounded-[3px] border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-40"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={jumpToEnd}
                disabled={positions.length === 0}
                aria-label="Jump to end"
                className="rounded-[3px] border border-slate-700 p-1.5 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
              >
                <SkipForward className="h-4 w-4" />
              </button>

              {/* Speed selector */}
              <div className="ml-2 flex items-center gap-1">
                {REPLAY_SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    aria-label={`Playback speed ${s}x`}
                    className={[
                      'rounded border px-2 py-1 font-mono text-[10px] transition-colors',
                      speed === s
                        ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-300 font-semibold'
                        : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200',
                    ].join(' ')}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3 font-mono text-xs text-slate-300">
              {gaps.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                  <AlertTriangle className="h-3 w-3" />
                  {gaps.length} gap{gaps.length === 1 ? '' : 's'} detected
                </span>
              )}
              <span>{currentPosition ? fmtUtc(currentPosition.timestamp) : '—'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Investigation Workspace Sidebar */}
      <aside className="w-full lg:w-[380px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-800 bg-[#171918] overflow-auto p-4 space-y-4">
        {/* Waypoint Telemetry */}
        <section className="rounded-[3px] border border-slate-800 bg-[#111312]/70 p-3 space-y-2">
          <h2 className="font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Recorded Waypoint Telemetry
          </h2>
          {selectedIcao && currentPosition && (
            <AddToInvestigationButton
              defaultCaseTitle={`Replay ${replayData?.callsign || selectedIcao.toUpperCase()}`}
              evidence={{
                evidenceType: 'AIRCRAFT_TRACK',
                sourceRef: `${selectedIcao}:${windowSeconds}`,
                aircraftIcao24: selectedIcao,
                observedAt: positions[0]?.timestamp ? positions[0].timestamp * 1000 : currentPosition.timestamp * 1000,
                observedEndAt: positions[positions.length - 1]?.timestamp
                  ? positions[positions.length - 1]!.timestamp * 1000
                  : currentPosition.timestamp * 1000,
                description: `Historical replay track (${positions.length} recorded points)`,
              }}
            />
          )}
          {currentPosition ? (
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="rounded border border-slate-800 p-2">
                <span className="block text-[9px] text-slate-500">ALTITUDE</span>
                <span className="text-slate-100">
                  {formatAltitude(currentPosition.altitude !== null ? metresToFeet(currentPosition.altitude) : null)}
                </span>
              </div>
              <div className="rounded border border-slate-800 p-2">
                <span className="block text-[9px] text-slate-500">SPEED</span>
                <span className="text-slate-100">
                  {formatSpeed(currentPosition.velocity !== null ? msToKnots(currentPosition.velocity) : null)}
                </span>
              </div>
              <div className="rounded border border-slate-800 p-2">
                <span className="block text-[9px] text-slate-500">HEADING</span>
                <span className="text-slate-100">
                  {formatHeading(currentPosition.heading !== null ? Math.round(currentPosition.heading) : null)}
                </span>
              </div>
              <div className="rounded border border-slate-800 p-2">
                <span className="block text-[9px] text-slate-500">VERT. RATE</span>
                <span className="text-slate-100">
                  {formatVr(currentPosition.verticalRate !== null ? msToFpm(currentPosition.verticalRate) : null)}
                </span>
              </div>
              <div className="col-span-2 rounded border border-slate-800 p-2 text-[10px] text-slate-400">
                {currentPosition.latitude.toFixed(4)}°, {currentPosition.longitude.toFixed(4)}° ·{' '}
                {currentPosition.onGround ? 'On ground' : 'Airborne'}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">No waypoint selected.</p>
          )}
        </section>

        {/* Flight Intelligence Summary (reuses computeFlightIntelligence) */}
        <section className="rounded-[3px] border border-slate-800 bg-[#111312]/70 p-3 space-y-2">
          <h2 className="font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Flight Intelligence
          </h2>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div>
              <span className="block text-[9px] text-slate-500">DURATION</span>
              <span className="text-slate-200">{formatTrackedDuration(intelligence.trackedDurationSec)}</span>
            </div>
            <div>
              <span className="block text-[9px] text-slate-500">DISTANCE</span>
              <span className="text-slate-200">
                {intelligence.approxTrackedDistanceNm !== null
                  ? `${intelligence.approxTrackedDistanceNm} NM`
                  : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[9px] text-slate-500">BEHAVIOR</span>
              <span className="text-cyan-300">{intelligence.behavior}</span>
            </div>
            <div>
              <span className="block text-[9px] text-slate-500">GAPS (&gt;5m)</span>
              <span className={gaps.length > 0 ? 'text-amber-300' : 'text-slate-200'}>
                {gaps.length}
              </span>
            </div>
          </div>
        </section>

        {/* Detected Patterns */}
        <section className="rounded-[3px] border border-slate-800 bg-[#111312]/70 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              <Sparkles className="h-3 w-3 text-cyan-400" aria-hidden />
              Pattern Detections
            </h2>
            {patternAnalysis?.dataQuality && (
              <span className="font-mono text-[9px] text-slate-400">
                {patternAnalysis.dataQuality} QUALITY
              </span>
            )}
          </div>
          {patternAnalysis?.patterns && patternAnalysis.patterns.length > 0 ? (
            <div className="space-y-1.5">
              {patternAnalysis.patterns.map((p) => (
                <div key={p.type} className="rounded border border-violet-500/30 bg-violet-500/10 p-2 text-[10px] text-violet-200">
                  <div className="font-mono font-semibold">
                    {p.summary} ({Math.round(p.confidence * 100)}%)
                  </div>
                  <p className="mt-0.5 opacity-90">{p.explanation}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {patternAnalysis?.dataQuality === 'INSUFFICIENT'
                ? 'Insufficient observations for pattern detection.'
                : 'No patterns detected in this window.'}
            </p>
          )}
        </section>

        {/* Event Timeline */}
        <section className="rounded-[3px] border border-slate-800 bg-[#111312]/70 p-3 space-y-2">
          <h2 className="font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Event Timeline ({events.length})
          </h2>
          {events.length === 0 ? (
            <p className="text-xs text-slate-500">
              No correlated zone, threshold, pattern, or incident events in this window.
            </p>
          ) : (
            <div className="space-y-2">
              {events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => seekToTimestamp(ev.timestamp)}
                  disabled={positions.length === 0}
                  className="w-full text-left rounded-[3px] border border-slate-800 bg-slate-900/60 p-2.5 hover:border-cyan-500/50 disabled:opacity-50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${eventBadgeClass(ev)}`}>
                      {ev.kind} · {ev.severity}
                    </span>
                    <span className="font-mono text-[9px] text-slate-400">
                      {fmtUtc(ev.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-200">{ev.title}</p>
                  <p className="mt-0.5 text-[10px] text-slate-400 leading-snug">{ev.detail}</p>
                </button>
              ))}
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
