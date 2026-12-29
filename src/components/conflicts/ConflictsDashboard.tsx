'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Radar,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  AlertCircle,
} from 'lucide-react';
import { useConflicts } from '@/hooks/useConflicts';
import type { AlertSeverity } from '@/types/alerts';
import type { ConflictStatus } from '@/types/conflicts';
import { AddToInvestigationButton } from '@/components/investigations/AddToInvestigationButton';

const SEVERITY_STYLE: Record<AlertSeverity, string> = {
  INFO: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  WARNING: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  CRITICAL: 'border-red-500/40 bg-red-500/15 text-red-300',
};

function fmtUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(
    d.getUTCMinutes(),
  ).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')} UTC`;
}

export function ConflictsDashboard() {
  const {
    events,
    activeCount,
    unacknowledgedCount,
    disclaimer,
    filters,
    setFilters,
    isLoading,
    acknowledgingId,
    error,
    acknowledgeOne,
    refresh,
  } = useConflicts(50, 20_000);

  return (
    <div className="flex h-full flex-col gap-5 overflow-auto bg-background p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[3px] border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <Radar className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-100">Conflict Intelligence</h1>
              <span className="rounded-[3px] border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                Experimental · Non-Operational
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Multi-aircraft correlation, separation measurements, and convergence trend analysis
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={refresh}
          className="flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-400 transition-colors"
          aria-label="Refresh conflict events"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          Refresh
        </button>
      </div>

      {/* Explicit non-operational disclaimer */}
      <div className="flex items-start gap-2.5 rounded-[3px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" aria-hidden />
        <p>{disclaimer}</p>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Active Pairs</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-300 tabular-nums">{activeCount}</p>
        </div>
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Unacknowledged</p>
          <p className="mt-1 font-mono text-2xl font-bold text-cyan-300 tabular-nums">{unacknowledgedCount}</p>
        </div>
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Showing Events</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">{events.length}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-[3px] border border-slate-700/60 bg-slate-800/30 px-4 py-3">
        <select
          value={filters.status ?? 'ALL'}
          aria-label="Filter by conflict status"
          onChange={(e) =>
            setFilters({
              ...filters,
              status: e.target.value === 'ALL' ? undefined : (e.target.value as ConflictStatus),
            })
          }
          className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="RESOLVED">Resolved</option>
        </select>

        <select
          value={filters.severity ?? 'ALL'}
          aria-label="Filter by conflict severity"
          onChange={(e) =>
            setFilters({
              ...filters,
              severity: e.target.value === 'ALL' ? undefined : (e.target.value as AlertSeverity),
            })
          }
          className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          <option value="ALL">All Severities</option>
          <option value="INFO">Info</option>
          <option value="WARNING">Warning</option>
          <option value="CRITICAL">Critical</option>
        </select>

        <input
          type="search"
          value={filters.icao24 ?? ''}
          onChange={(e) => setFilters({ ...filters, icao24: e.target.value || undefined })}
          placeholder="Filter by ICAO24…"
          aria-label="Filter conflicts by ICAO24"
          className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 font-mono text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
        />
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-[3px] border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Event List */}
      {isLoading && events.length === 0 ? (
        <div className="space-y-3" aria-label="Loading conflict events">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-28 rounded-[3px] border border-slate-800 bg-slate-800/30 animate-pulse" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-[3px] border border-slate-800 bg-[#171918] py-16 text-center">
          <ShieldAlert className="h-10 w-10 text-slate-600" aria-hidden />
          <p className="text-sm font-medium text-slate-300">No experimental proximity events recorded</p>
          <p className="max-w-md text-xs text-slate-500">
            Qualifying fresh, time-aligned airborne aircraft pairs within experimental separation thresholds appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {events.map((ev) => {
            const labelA = ev.aircraftACallsign
              ? `${ev.aircraftACallsign} (${ev.aircraftAIcao24.toUpperCase()})`
              : ev.aircraftAIcao24.toUpperCase();
            const labelB = ev.aircraftBCallsign
              ? `${ev.aircraftBCallsign} (${ev.aircraftBIcao24.toUpperCase()})`
              : ev.aircraftBIcao24.toUpperCase();

            return (
              <article
                key={ev.id}
                className="rounded-[3px] border border-slate-700/60 bg-[#171918] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${SEVERITY_STYLE[ev.severity]}`}>
                      {ev.severity}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        ev.status === 'ACTIVE'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : 'border-slate-700 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {ev.status}
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                      {ev.trend.replace('_', ' ')}
                      {ev.closingRateKt !== null ? ` (${ev.closingRateKt > 0 ? '+' : ''}${ev.closingRateKt} kt)` : ''}
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-400">
                      {ev.dataQuality} QUALITY · {Math.round(ev.confidence * 100)}% CONF
                    </span>
                    {ev.acknowledged && (
                      <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Acknowledged
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={`/replay?icao24=${encodeURIComponent(ev.aircraftAIcao24)}`}
                      className="inline-flex items-center gap-1 rounded-[3px] border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Replay A
                    </Link>
                    {!ev.acknowledged && (
                      <button
                        type="button"
                        disabled={acknowledgingId === ev.id}
                        onClick={() => void acknowledgeOne(ev.id)}
                        aria-label={`Acknowledge conflict ${ev.id}`}
                        className="inline-flex items-center gap-1 rounded-[3px] border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
                      >
                        {acknowledgingId === ev.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                        Acknowledge
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-sm font-medium text-slate-100">
                  {labelA} ↔ {labelB}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2">
                    <span className="block text-[9px] text-slate-500">HORIZONTAL SEP</span>
                    <span className="text-amber-300 font-semibold">{ev.horizontalSepNm} NM</span>
                  </div>
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2">
                    <span className="block text-[9px] text-slate-500">VERTICAL SEP</span>
                    <span className="text-slate-200">
                      {ev.verticalSepFt !== null ? `${ev.verticalSepFt.toLocaleString('en-US')} ft` : 'Unknown'}
                    </span>
                  </div>
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2">
                    <span className="block text-[9px] text-slate-500">TIME SKEW</span>
                    <span className="text-slate-300">{ev.timeSkewSec}s</span>
                  </div>
                  <div className="rounded border border-slate-800 bg-slate-900/60 p-2">
                    <span className="block text-[9px] text-slate-500">LAST SEEN</span>
                    <span className="text-slate-300 text-[10px]">{fmtUtc(ev.lastSeenAt)}</span>
                  </div>
                </div>

                <AddToInvestigationButton
                  defaultCaseTitle={`Experimental Conflict #${ev.id}: ${labelA} / ${labelB}`}
                  evidence={{
                    evidenceType: 'CONFLICT_EVENT',
                    sourceRef: String(ev.id),
                    sourceKind: 'EXPERIMENTAL_CORRELATION',
                    aircraftIcao24: ev.aircraftAIcao24,
                    observedAt: ev.detectedAt,
                    description: ev.message,
                    dataQuality: ev.dataQuality,
                  }}
                />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
