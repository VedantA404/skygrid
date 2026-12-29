'use client';

import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useAlerts } from '@/hooks/useAlerts';
import { useAlertRules } from '@/hooks/useAlertRules';
import { AlertFilters } from './AlertFilters';
import { AlertList } from './AlertList';
import { AlertRulesPanel } from './AlertRulesPanel';

export function AlertsDashboard() {
  const {
    alerts,
    pagination,
    unacknowledgedCount,
    filters,
    setFilters,
    setOffset,
    isLoading,
    isRefreshing,
    error,
    acknowledgingId,
    isAcknowledgingAll,
    acknowledgeOne,
    acknowledgeAll,
    refresh,
  } = useAlerts({ limit: 50, refreshInterval: 15_000 });

  const {
    rules,
    isLoading: rulesLoading,
    error: rulesError,
    savingId,
    updateRule,
    toggleRule,
  } = useAlertRules();

  const hasActiveFilter =
    filters.type !== undefined ||
    filters.severity !== undefined ||
    filters.acknowledged !== undefined;

  return (
    <div className="flex h-full flex-col gap-5 overflow-auto bg-background p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[3px] border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <AlertTriangle className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-100">Airspace Alerts</h1>
              <span
                className={[
                  'inline-flex items-center rounded-[3px] px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums',
                  unacknowledgedCount > 0
                    ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border border-slate-700 bg-slate-800/70 text-slate-400',
                ].join(' ')}
                aria-label={`${unacknowledgedCount} unacknowledged alerts`}
              >
                {unacknowledgedCount} unacknowledged
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Persistent zone and flight-behavior threshold alerts from live ADS-B observations
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={isLoading || isRefreshing}
            className="flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-400 disabled:opacity-50 transition-colors"
            aria-label="Refresh alerts"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden
            />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => void acknowledgeAll()}
            disabled={unacknowledgedCount === 0 || isAcknowledgingAll}
            className="flex items-center gap-1.5 rounded-[3px] border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40 transition-colors"
            aria-label="Acknowledge all alerts"
          >
            {isAcknowledgingAll ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <CheckCheck className="h-3.5 w-3.5" aria-hidden />
            )}
            Acknowledge All
          </button>
        </div>
      </div>

      {/* Configurable threshold rules */}
      <AlertRulesPanel
        rules={rules}
        isLoading={rulesLoading}
        error={rulesError}
        savingId={savingId}
        onUpdateRule={updateRule}
        onToggleRule={toggleRule}
      />

      {/* Filters */}
      <AlertFilters filters={filters} onChange={setFilters} />

      {/* Summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Matching Alerts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {pagination.total}
          </p>
        </div>
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Unacknowledged</p>
          <p
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              unacknowledgedCount > 0 ? 'text-amber-300' : 'text-slate-300'
            }`}
          >
            {unacknowledgedCount}
          </p>
        </div>
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Showing</p>
          <p className="mt-1 font-mono text-2xl font-bold text-cyan-300 tabular-nums">
            {alerts.length}
          </p>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div
          className="flex items-center justify-between gap-3 rounded-[3px] border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400"
          role="alert"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
            <div>
              <p className="font-medium">Failed to load alerts</p>
              <p className="mt-0.5 text-xs text-red-400/80">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={refresh}
            className="rounded-[3px] border border-red-500/40 px-3 py-1 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* List */}
      <AlertList
        alerts={alerts}
        pagination={pagination}
        isLoading={isLoading}
        hasActiveFilter={hasActiveFilter}
        acknowledgingId={acknowledgingId}
        onAcknowledge={(id) => void acknowledgeOne(id)}
        onPageChange={setOffset}
      />
    </div>
  );
}
