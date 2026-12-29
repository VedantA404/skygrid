'use client';

import { useMemo } from 'react';
import { AircraftDisplay, AircraftHistoryPoint } from '@/types/aircraft';
import {
  formatAltitudeWithType,
  formatSpeed,
  formatHeading,
  formatVr,
  formatLastContact,
  feetToMetres,
  knotsToKmh,
} from '@/lib/units';
import { useSettings } from '@/lib/settings';
import {
  computeFlightIntelligence,
  formatTrackedDuration,
  FlightBehavior,
} from '@/lib/flightIntelligence';
import { useAircraftPatterns } from '@/hooks/useAircraftPatterns';
import { AddToInvestigationButton } from '@/components/investigations/AddToInvestigationButton';
import { WatchToggleButton } from '@/components/watchlist/WatchToggleButton';
import { AltitudeChart } from '@/components/charts/AltitudeChart';
import { SpeedChart } from '@/components/charts/SpeedChart';
import { X, Activity, Loader2, Clock, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AircraftDetailPanelProps {
  aircraft: AircraftDisplay | null;
  onClose: () => void;
  historyPoints?: AircraftHistoryPoint[];
  historyLoading?: boolean;
  historyWindow?: number;
  onHistoryWindowChange?: (windowSeconds: number) => void;
}

const TIME_WINDOWS = [
  { label: '15m', seconds: 900 },
  { label: '1h', seconds: 3600 },
  { label: '6h', seconds: 21600 },
  { label: '24h', seconds: 86400 },
  { label: 'All', seconds: 0 },
];

function DataRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2 border-b border-border/50 py-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className={cn('text-right font-mono text-xs', highlight ? 'text-primary' : 'text-foreground')}>
        {value}
      </span>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded border border-border/50 bg-background/50 p-2 flex flex-col justify-between">
      <span className="text-[9px] font-mono font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="mt-1 font-mono text-xs font-semibold text-foreground truncate" title={value}>
        {value}
      </span>
      {sub && <span className="mt-0.5 text-[8px] text-muted-foreground truncate">{sub}</span>}
    </div>
  );
}

function BehaviorBadge({ behavior, basis }: { behavior: FlightBehavior; basis: string }) {
  let badgeStyle = 'bg-muted/40 text-muted-foreground border-border/40';
  let dotColor = 'bg-muted-foreground/60';

  switch (behavior) {
    case 'Climbing':
      badgeStyle = 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
      dotColor = 'bg-emerald-400';
      break;
    case 'Descending':
      badgeStyle = 'bg-amber-500/10 text-amber-400 border-amber-500/30';
      dotColor = 'bg-amber-400';
      break;
    case 'Level flight':
      badgeStyle = 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30';
      dotColor = 'bg-cyan-400';
      break;
    case 'On ground':
      badgeStyle = 'bg-slate-700/30 text-slate-300 border-slate-600/30';
      dotColor = 'bg-slate-400';
      break;
    case 'Insufficient data':
    default:
      badgeStyle = 'bg-muted/40 text-muted-foreground border-border/40';
      dotColor = 'bg-muted-foreground/60';
      break;
  }

  return (
    <div className="flex flex-col gap-1">
      <div className={cn('inline-flex items-center gap-1.5 self-start rounded border px-2 py-0.5 text-[11px] font-mono font-medium', badgeStyle)}>
        <span className={cn('h-1.5 w-1.5 rounded-[3px] animate-pulse', dotColor)} />
        <span>{behavior}</span>
      </div>
      <span className="text-[9px] text-muted-foreground italic pl-0.5">{basis}</span>
    </div>
  );
}

export function AircraftDetailPanel({
  aircraft,
  onClose,
  historyPoints = [],
  historyLoading = false,
  historyWindow = 3600,
  onHistoryWindowChange,
}: AircraftDetailPanelProps) {
  // Compute flight intelligence metrics memoized against current aircraft and history
  const intelligence = useMemo(() => {
    if (!aircraft) return null;
    return computeFlightIntelligence(historyPoints, aircraft.onGround);
  }, [aircraft, historyPoints]);

  const { data: patternData, isLoading: patternsLoading } = useAircraftPatterns(
    aircraft?.icao24 ?? null,
    historyWindow,
    aircraft?.isDemo ?? true,
  );

  const { settings } = useSettings();
  const metric = settings.metricUnits;

  if (!aircraft) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
        <span className="text-2xl text-muted-foreground">✈</span>
        <p className="text-xs text-muted-foreground">Select an aircraft to view details</p>
      </div>
    );
  }

  const vrStr = formatVr(aircraft.verticalRateFpm, metric);
  const isClimbing = aircraft.verticalRateFpm !== null && aircraft.verticalRateFpm > 100;
  const isDescending = aircraft.verticalRateFpm !== null && aircraft.verticalRateFpm < -100;

  return (
    <div className="flex flex-col gap-0 h-full">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border p-4 bg-card shrink-0">
        <div>
          <p className="font-mono text-base font-bold text-card-foreground">{aircraft.callsign}</p>
          <p className="font-mono text-[10px] text-muted-foreground">{aircraft.icao24.toUpperCase()}</p>
        </div>
        <div className="flex items-center gap-2">
          <WatchToggleButton
            icao24={aircraft.icao24}
            callsign={aircraft.callsign}
            showLabel
          />
          {aircraft.isDemo && (
            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-widest text-amber-400">
              DEMO
            </span>
          )}
          <button
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
            aria-label="Close detail panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-auto p-4 bg-sidebar space-y-4">
          {/* Real-time telemetry data */}
        <div>
          <h4 className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Current Telemetry
          </h4>
          <DataRow label="Country" value={aircraft.originCountry} />
          <DataRow label="Status" value={aircraft.onGround ? 'On Ground' : 'Airborne'} highlight={!aircraft.onGround} />
          <DataRow label="Altitude" value={formatAltitudeWithType(aircraft.altitudeFt, aircraft.altitudeType, metric)} />
          <DataRow label="Speed" value={formatSpeed(aircraft.speedKnots, metric)} />
          <DataRow label="Heading" value={formatHeading(aircraft.headingDeg)} />
          <DataRow
            label="Vert. Rate"
            value={`${isClimbing ? '↑ ' : isDescending ? '↓ ' : ''}${vrStr}`}
          />
          <DataRow label="Last Contact" value={formatLastContact(aircraft.lastContact)} />
          {!aircraft.isDemo && (
            <div className="pt-2">
              <AddToInvestigationButton
                defaultCaseTitle={`Aircraft ${aircraft.callsign || aircraft.icao24.toUpperCase()}`}
                evidence={{
                  evidenceType: 'AIRCRAFT_IDENTITY',
                  sourceRef: aircraft.icao24.toLowerCase(),
                  aircraftIcao24: aircraft.icao24.toLowerCase(),
                  observedAt: aircraft.lastContact * 1000,
                  description: `${aircraft.callsign || aircraft.icao24.toUpperCase()} (${aircraft.originCountry})`,
                }}
              />
            </div>
          )}
        </div>

        {/* Flight Intelligence Section */}
        <div className="rounded-[3px] border border-border bg-card/60 p-3 space-y-3">
          {/* Section Header with Time Window Selector */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-primary" aria-hidden />
              <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-card-foreground">
                Flight Intelligence
              </h4>
            </div>
            {historyLoading && (
              <Loader2 className="h-3 w-3 animate-spin text-primary" aria-label="Loading history" />
            )}
          </div>

          {/* Time window selector buttons */}
          {onHistoryWindowChange && (
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-muted-foreground mr-1 flex items-center gap-0.5">
                <Clock className="h-2.5 w-2.5" />
                Span:
              </span>
              {TIME_WINDOWS.map((tw) => (
                <button
                  key={tw.label}
                  onClick={() => onHistoryWindowChange(tw.seconds)}
                  className={cn(
                    'px-2 py-0.5 rounded text-[10px] font-mono transition-colors border cursor-pointer',
                    historyWindow === tw.seconds
                      ? 'border-primary/60 bg-primary/20 text-primary font-semibold shadow-xs'
                      : 'border-border/60 bg-muted/40 text-muted-foreground hover:border-primary/40 hover:text-foreground',
                  )}
                  aria-pressed={historyWindow === tw.seconds}
                  aria-label={`Show ${tw.label} history`}
                >
                  {tw.label}
                </button>
              ))}
            </div>
          )}

          {/* Behavior Classification */}
          {intelligence && (
            <div className="pt-1 border-t border-border/40">
              <span className="block text-[9px] font-mono uppercase tracking-wider text-muted-foreground mb-1">
                Recent Behavior
              </span>
              <BehaviorBadge
                behavior={intelligence.behavior}
                basis={intelligence.behaviorBasis}
              />
            </div>
          )}

          {/* Statistics Cards (2x2 Grid) */}
          {intelligence && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <StatCard
                label="Tracked Duration"
                value={formatTrackedDuration(intelligence.trackedDurationSec)}
                sub={intelligence.trackedDurationSec ? 'Earliest to latest' : 'Insufficient data'}
              />
              <StatCard
                label="Tracked Distance"
                value={
                  intelligence.approxTrackedDistanceNm !== null
                    ? metric
                      ? `${Math.round(intelligence.approxTrackedDistanceNm * 1.852).toLocaleString()} km`
                      : `${intelligence.approxTrackedDistanceNm.toLocaleString()} NM`
                    : 'Insufficient data'
                }
                sub={`${intelligence.validSegmentsCount} valid segments`}
              />
              <StatCard
                label="Observed Alt"
                value={
                  intelligence.minAltitudeFt !== null && intelligence.maxAltitudeFt !== null
                    ? metric
                      ? `${feetToMetres(intelligence.minAltitudeFt).toLocaleString()}–${feetToMetres(intelligence.maxAltitudeFt).toLocaleString()} m`
                      : `${intelligence.minAltitudeFt.toLocaleString()}–${intelligence.maxAltitudeFt.toLocaleString()} ft`
                    : '—'
                }
                sub={
                  intelligence.altitudeChangeFt !== null
                    ? metric
                      ? `Δ ${intelligence.altitudeChangeFt >= 0 ? '+' : ''}${feetToMetres(intelligence.altitudeChangeFt).toLocaleString()} m`
                      : `Δ ${intelligence.altitudeChangeFt >= 0 ? '+' : ''}${intelligence.altitudeChangeFt.toLocaleString()} ft`
                    : undefined
                }
              />
              <StatCard
                label="Observed Speed"
                value={
                  intelligence.avgSpeedKnots !== null
                    ? `${formatSpeed(intelligence.avgSpeedKnots, metric)} avg`
                    : '—'
                }
                sub={
                  intelligence.maxSpeedKnots !== null
                    ? `Max: ${metric ? `${knotsToKmh(intelligence.maxSpeedKnots)} km/h` : `${intelligence.maxSpeedKnots} kt`}`
                    : undefined
                }
              />
            </div>
          )}

          {/* Time-Series Charts */}
          <div className="space-y-2.5 pt-2 border-t border-border/40">
            <AltitudeChart points={historyPoints} isLoading={historyLoading} />
            <SpeedChart points={historyPoints} isLoading={historyLoading} />
          </div>

          {/* Data Quality and Coverage Section */}
          {intelligence && (
            <div className="rounded border border-border/40 bg-background/40 p-2 text-[10px] text-muted-foreground space-y-1">
              <div className="flex justify-between font-mono text-[9px]">
                <span>Observations: {intelligence.usableObservationsCount}</span>
                <span>
                  Gap exclusions (&gt;5m): {intelligence.excludedGapsCount}
                </span>
              </div>
              <p className="text-[8.5px] text-muted-foreground/80 leading-tight">
                Tracked telemetry in current window. Distance calculated via Haversine across consecutive valid observations.
              </p>
            </div>
          )}

          {/* Pattern Intelligence Section (Phase 6.3) */}
          {!aircraft.isDemo && (
            <div className="rounded border border-border/50 bg-background/50 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-card-foreground">
                  <Sparkles className="h-3 w-3 text-cyan-400" aria-hidden />
                  Pattern Intelligence
                </span>
                {patternsLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin text-primary" aria-label="Loading patterns" />
                ) : patternData?.dataQuality ? (
                  <span
                    className={cn(
                      'rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold',
                      patternData.dataQuality === 'HIGH'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : patternData.dataQuality === 'MEDIUM'
                          ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                          : 'border-slate-700 bg-slate-800/70 text-slate-400',
                    )}
                  >
                    {patternData.dataQuality} QUALITY
                  </span>
                ) : null}
              </div>

              {patternData?.patterns && patternData.patterns.length > 0 ? (
                <div className="space-y-1.5">
                  {patternData.patterns.map((p) => (
                    <div
                      key={p.type}
                      className={cn(
                        'rounded border p-2 text-[10px]',
                        p.severity === 'CRITICAL'
                          ? 'border-red-500/30 bg-red-500/10 text-red-200'
                          : p.severity === 'WARNING'
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                            : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono font-semibold">
                        <span>{p.summary}</span>
                        <span className="text-[9px] opacity-80">
                          {p.confidenceLabel} ({Math.round(p.confidence * 100)}%)
                        </span>
                      </div>
                      <p className="mt-0.5 text-[9.5px] opacity-90 leading-snug">{p.explanation}</p>
                    </div>
                  ))}
                </div>
              ) : !patternsLoading ? (
                <p className="text-[9.5px] text-muted-foreground">
                  {patternData?.dataQuality === 'INSUFFICIENT'
                    ? 'Insufficient historical airborne observations for pattern detection.'
                    : 'No unusual flight patterns detected in this window.'}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {aircraft.isDemo && (
        <p className="p-4 text-[10px] text-amber-500/80 bg-sidebar shrink-0 border-t border-border/50">
          ⚠ This is simulated demo data and does not represent real traffic.
        </p>
      )}
    </div>
  );
}
