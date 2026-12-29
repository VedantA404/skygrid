'use client';

import Link from 'next/link';
import {
  ShieldAlert,
  Search,
  Download,
  RefreshCw,
  AlertCircle,
  Clock,
  MapPin,
  Plane,
  Loader2,
  X,
  RotateCcw,
} from 'lucide-react';
import { useIncidents } from '@/hooks/useIncidents';
import { getIncidentsExportUrl } from '@/lib/api';
import type { AlertSeverity } from '@/types/alerts';
import type { IncidentStatus } from '@/types/incidents';
import { AddToInvestigationButton } from '@/components/investigations/AddToInvestigationButton';

const STATUS_OPTIONS: IncidentStatus[] = ['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'];
const SEVERITY_OPTIONS: AlertSeverity[] = ['INFO', 'WARNING', 'CRITICAL'];

const STATUS_STYLE: Record<IncidentStatus, string> = {
  OPEN: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  INVESTIGATING: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  RESOLVED: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  DISMISSED: 'border-slate-600 bg-slate-800 text-slate-400',
};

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
  ).padStart(2, '0')} UTC`;
}

export function IncidentsDashboard() {
  const {
    incidents,
    counts,
    filters,
    setFilters,
    selectedId,
    setSelectedId,
    detail,
    isLoading,
    detailLoading,
    updatingId,
    error,
    changeStatus,
    refresh,
  } = useIncidents(50);

  return (
    <div className="flex h-full flex-col gap-5 overflow-auto bg-background p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[3px] border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
            <ShieldAlert className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-100">Incident Management</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Grouped alerts by aircraft, monitoring zone, and time window
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            className="flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-400 transition-colors"
            aria-label="Refresh incidents"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Refresh
          </button>
          <a
            href={getIncidentsExportUrl('csv', filters)}
            download="skygrid-incidents.csv"
            className="flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export CSV
          </a>
          <a
            href={getIncidentsExportUrl('json', filters)}
            download="skygrid-incidents.json"
            className="flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export JSON
          </a>
        </div>
      </div>

      {/* Status summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-[3px] border border-amber-500/20 bg-slate-800/40 p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Open</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-300 tabular-nums">{counts.open}</p>
        </div>
        <div className="rounded-[3px] border border-cyan-500/20 bg-slate-800/40 p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Investigating</p>
          <p className="mt-1 font-mono text-2xl font-bold text-cyan-300 tabular-nums">{counts.investigating}</p>
        </div>
        <div className="rounded-[3px] border border-emerald-500/20 bg-slate-800/40 p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Resolved</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-300 tabular-nums">{counts.resolved}</p>
        </div>
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Dismissed</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-400 tabular-nums">{counts.dismissed}</p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-[3px] border border-slate-700/60 bg-slate-800/30 px-4 py-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" aria-hidden />
          <input
            type="search"
            value={filters.search ?? ''}
            onChange={(e) => setFilters({ ...filters, search: e.target.value || undefined })}
            placeholder="Search callsign, ICAO24, zone, or title..."
            aria-label="Search incidents"
            className="w-full rounded-[3px] border border-slate-700 bg-[#171918] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <select
          value={filters.status ?? 'ALL'}
          aria-label="Filter by incident status"
          onChange={(e) =>
            setFilters({
              ...filters,
              status: e.target.value === 'ALL' ? undefined : (e.target.value as IncidentStatus),
            })
          }
          className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          <option value="ALL">All Statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={filters.severity ?? 'ALL'}
          aria-label="Filter by incident severity"
          onChange={(e) =>
            setFilters({
              ...filters,
              severity: e.target.value === 'ALL' ? undefined : (e.target.value as AlertSeverity),
            })
          }
          className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          <option value="ALL">All Severities</option>
          {SEVERITY_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div
          className="flex items-center gap-2 rounded-[3px] border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400"
          role="alert"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {/* Main split grid: list + detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
        <div className="lg:col-span-7 space-y-2.5">
          {isLoading && incidents.length === 0 ? (
            <div className="space-y-2.5" aria-label="Loading incidents">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="h-24 rounded-[3px] border border-slate-800 bg-slate-800/30 animate-pulse" />
              ))}
            </div>
          ) : incidents.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-[3px] border border-slate-800 bg-[#171918] py-16 text-center">
              <ShieldAlert className="h-9 w-9 text-slate-600" aria-hidden />
              <p className="text-sm font-medium text-slate-300">No incidents found</p>
              <p className="text-xs text-slate-500 max-w-sm">
                Related alerts are automatically grouped into incidents by aircraft, zone, and time window.
              </p>
            </div>
          ) : (
            incidents.map((inc) => (
              <button
                key={inc.id}
                type="button"
                onClick={() => setSelectedId(inc.id)}
                className={[
                  'w-full text-left rounded-[3px] border bg-[#171918] p-4 transition-colors',
                  selectedId === inc.id
                    ? 'border-cyan-500/60 bg-cyan-500/5'
                    : 'border-slate-700/60 hover:border-slate-600',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${SEVERITY_STYLE[inc.severity]}`}>
                      {inc.severity}
                    </span>
                    <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${STATUS_STYLE[inc.status]}`}>
                      {inc.status}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400">
                    {inc.alertCount} alert{inc.alertCount === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-100">{inc.title}</p>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-400">
                  <span className="flex items-center gap-1">
                    <Plane className="h-3 w-3 text-slate-500" aria-hidden />
                    {inc.callsign ? `${inc.callsign} (${inc.aircraftIcao24.toUpperCase()})` : inc.aircraftIcao24.toUpperCase()}
                  </span>
                  {inc.zoneName && (
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3 w-3 text-slate-500" aria-hidden />
                      {inc.zoneName}
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3 text-slate-500" aria-hidden />
                    {fmtUtc(inc.lastAlertAt)}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Detail panel */}
        <aside className="lg:col-span-5 rounded-[3px] border border-slate-700/60 bg-[#171918] p-4 flex flex-col gap-4 self-start">
          {selectedId === null ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Select an incident to inspect its timeline, related alerts, and flight history.
            </div>
          ) : detailLoading || !detail ? (
            <div className="flex items-center justify-center py-12 text-cyan-400">
              <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading incident detail" />
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <p className="text-[10px] font-mono text-slate-500">INCIDENT #{detail.id}</p>
                  <h2 className="text-sm font-semibold text-slate-100 mt-0.5">{detail.title}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
                  aria-label="Close incident detail"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-[10px] uppercase tracking-wider text-slate-400">Status</label>
                  <select
                    value={detail.status}
                    aria-label="Update incident status"
                    disabled={updatingId === detail.id}
                    onChange={(e) => void changeStatus(detail.id, e.target.value as IncidentStatus)}
                    className="rounded-[3px] border border-slate-700 bg-[#111312] px-2.5 py-1 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <Link
                  href={`/replay?icao24=${encodeURIComponent(detail.aircraftIcao24)}&incidentId=${detail.id}`}
                  className="inline-flex items-center gap-1.5 rounded-[3px] border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 transition-colors"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  Replay Incident
                </Link>
              </div>

              <AddToInvestigationButton
                defaultCaseTitle={`Incident #${detail.id}: ${detail.title}`}
                evidence={{
                  evidenceType: 'INCIDENT',
                  sourceRef: String(detail.id),
                  aircraftIcao24: detail.aircraftIcao24,
                  observedAt: detail.firstAlertAt,
                  observedEndAt: detail.lastAlertAt,
                  description: detail.title,
                }}
              />

              <div>
                <h3 className="text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Alert Timeline ({detail.alerts.length})
                </h3>
                <div className="space-y-2 max-h-64 overflow-auto pr-1">
                  {detail.alerts.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-[3px] border border-slate-800 bg-slate-900/60 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                        <span>{a.type} · {a.severity}</span>
                        <span>{fmtUtc(a.occurredAt)}</span>
                      </div>
                      <p className="mt-1 text-slate-200">{a.message}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Flight History Snapshot
                </h3>
                <p className="text-xs text-slate-400">
                  {detail.history.length > 0
                    ? `${detail.history.length} recorded position${detail.history.length === 1 ? '' : 's'} persisted in SQLite for ${detail.aircraftIcao24.toUpperCase()}.`
                    : 'No historical track points persisted yet for this aircraft.'}
                </p>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
