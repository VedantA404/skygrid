'use client';

import { RefreshCw, Plane, Activity, MapPin, AlertCircle } from 'lucide-react';
import { useAnalytics, type AnalyticsWindow } from '@/hooks/useAnalytics';
import { BandChart } from './BandChart';
import { TimeBucketChart } from './TimeBucketChart';
import { fmtCount } from '@/lib/analytics';

const WINDOW_OPTIONS: Array<{ value: AnalyticsWindow; label: string }> = [
  { value: 900, label: '15 min' },
  { value: 3600, label: '1 hour' },
  { value: 21600, label: '6 hours' },
  { value: 86400, label: '24 hours' },
];

function SummaryCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-[3px] border border-slate-700/60 bg-slate-800/50 p-4">
      <div className="flex items-center gap-2 text-slate-400 text-xs">
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {label}
      </div>
      <div className="text-2xl font-bold font-mono text-slate-100 tracking-tight">{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[3px] border border-slate-700/60 bg-slate-800/30 p-5">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400 mb-4">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function AnalyticsDashboard() {
  const { data, isLoading, error, window, setWindow, refresh } = useAnalytics({
    refreshInterval: 60_000,
  });

  return (
    <div className="flex flex-col h-full overflow-auto bg-background p-6 gap-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Airspace Analytics</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Aggregated statistics from historical aircraft observations
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Window selector */}
          <div className="flex rounded-[3px] border border-slate-700 overflow-hidden text-xs">
            {WINDOW_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setWindow(opt.value)}
                className={[
                  'px-3 py-1.5 font-medium transition-colors',
                  window === opt.value
                    ? 'bg-cyan-500/20 text-cyan-400 border-r border-slate-600'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50 border-r border-slate-700',
                  opt.value === 86400 ? 'border-r-0' : '',
                ].join(' ')}
                aria-pressed={window === opt.value}
                aria-label={`Show ${opt.label} window`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Refresh */}
          <button
            onClick={refresh}
            disabled={isLoading}
            className="flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-400 hover:border-cyan-500/50 hover:text-cyan-400 transition-colors disabled:opacity-50"
            aria-label="Refresh analytics"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="flex items-center gap-2.5 rounded-[3px] border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">Failed to load analytics</p>
            <p className="text-xs text-red-400/70 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* Loading skeleton */}
      {isLoading && !data && (
        <div className="grid grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 rounded-[3px] border border-slate-700/40 bg-slate-800/30 animate-pulse" />
          ))}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !error && data && data.totalObservations === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
          <MapPin className="h-10 w-10 text-slate-600" aria-hidden />
          <p className="text-slate-400 font-medium">No observations in this window</p>
          <p className="text-xs text-slate-600 max-w-xs">
            The database has no recorded positions for the selected time period. The data collector
            populates this automatically while the server is running.
          </p>
        </div>
      )}

      {/* Data */}
      {data && data.totalObservations > 0 && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SummaryCard
              icon={Plane}
              label="Distinct Aircraft"
              value={fmtCount(data.distinctAircraft)}
              sub={`Unique ICAO24 addresses`}
            />
            <SummaryCard
              icon={Activity}
              label="Total Observations"
              value={fmtCount(data.totalObservations)}
              sub={`Recorded ADS-B snapshots`}
            />
            <SummaryCard
              icon={MapPin}
              label="Geo-tagged Positions"
              value={fmtCount(data.heatmapPoints.length)}
              sub={`Valid geo-tagged positions`}
            />
          </div>

          {/* Traffic over time */}
          <Section title="Traffic Over Time">
            <TimeBucketChart buckets={data.timeBuckets} windowSeconds={data.windowSeconds} />
          </Section>

          {/* Distribution charts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Section title="Altitude Distribution">
              <BandChart bands={data.altitudeBands} label="Altitude distribution" colorClass="bg-cyan-500" />
            </Section>
            <Section title="Speed Distribution">
              <BandChart bands={data.speedBands} label="Speed distribution" colorClass="bg-violet-500" />
            </Section>
          </div>
        </>
      )}
    </div>
  );
}
