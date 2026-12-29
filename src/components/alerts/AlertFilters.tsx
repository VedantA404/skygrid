'use client';

import { Filter, X } from 'lucide-react';
import type { AlertFiltersState, AlertSeverity, AlertType } from '@/types/alerts';

interface AlertFiltersProps {
  filters: AlertFiltersState;
  onChange: (next: AlertFiltersState) => void;
}

const TYPE_OPTIONS: Array<{ value: AlertType | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'All Types' },
  { value: 'ZONE_ENTRY', label: 'Zone Entry' },
  { value: 'ZONE_EXIT', label: 'Zone Exit' },
  { value: 'HIGH_ALTITUDE', label: 'High Altitude' },
  { value: 'LOW_ALTITUDE', label: 'Low Altitude' },
  { value: 'HIGH_GROUND_SPEED', label: 'High Ground Speed' },
  { value: 'HIGH_CLIMB_RATE', label: 'High Climb Rate' },
  { value: 'HIGH_DESCENT_RATE', label: 'High Descent Rate' },
  { value: 'LOITERING', label: 'Loitering' },
  { value: 'UNUSUAL_ALTITUDE_CHANGE', label: 'Unusual Altitude Change' },
  { value: 'IRREGULAR_SPEED', label: 'Irregular Speed' },
  { value: 'ROUTE_DEVIATION', label: 'Route Deviation' },
  { value: 'SUSTAINED_CLIMB_DESCENT', label: 'Sustained Climb/Descent' },
  { value: 'PROXIMITY_CONFLICT', label: 'Proximity Conflict (Exp)' },
];

const SEVERITY_OPTIONS: Array<{ value: AlertSeverity | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'All Severities' },
  { value: 'INFO', label: 'Info' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'CRITICAL', label: 'Critical' },
];

const ACK_OPTIONS: Array<{ value: 'ALL' | 'UNACK' | 'ACK'; label: string }> = [
  { value: 'ALL', label: 'All Status' },
  { value: 'UNACK', label: 'Unacknowledged' },
  { value: 'ACK', label: 'Acknowledged' },
];

const SELECT_CLASS =
  'rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500/40';

export function AlertFilters({ filters, onChange }: AlertFiltersProps) {
  const hasActiveFilter =
    filters.type !== undefined ||
    filters.severity !== undefined ||
    filters.acknowledged !== undefined;

  const ackValue: 'ALL' | 'UNACK' | 'ACK' =
    filters.acknowledged === undefined ? 'ALL' : filters.acknowledged ? 'ACK' : 'UNACK';

  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-[3px] border border-slate-700/60 bg-slate-800/30 px-4 py-3"
      role="region"
      aria-label="Alert filters"
    >
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">
        <Filter className="h-3.5 w-3.5 text-cyan-400" aria-hidden />
        <span>Filters</span>
      </div>

      <label className="flex items-center gap-1.5 text-xs text-slate-400">
        <span className="sr-only">Filter by alert type</span>
        <select
          className={SELECT_CLASS}
          value={filters.type ?? 'ALL'}
          aria-label="Filter by alert type"
          onChange={(e) => {
            const val = e.target.value;
            onChange({
              ...filters,
              type: val === 'ALL' ? undefined : (val as AlertType),
            });
          }}
        >
          {TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-xs text-slate-400">
        <span className="sr-only">Filter by severity</span>
        <select
          className={SELECT_CLASS}
          value={filters.severity ?? 'ALL'}
          aria-label="Filter by severity"
          onChange={(e) => {
            const val = e.target.value;
            onChange({
              ...filters,
              severity: val === 'ALL' ? undefined : (val as AlertSeverity),
            });
          }}
        >
          {SEVERITY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-xs text-slate-400">
        <span className="sr-only">Filter by acknowledgement status</span>
        <select
          className={SELECT_CLASS}
          value={ackValue}
          aria-label="Filter by acknowledgement status"
          onChange={(e) => {
            const val = e.target.value;
            onChange({
              ...filters,
              acknowledged: val === 'ALL' ? undefined : val === 'ACK',
            });
          }}
        >
          {ACK_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>

      {hasActiveFilter && (
        <button
          type="button"
          onClick={() => onChange({})}
          className="ml-auto flex items-center gap-1 rounded-[3px] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-400 hover:border-slate-500 hover:text-slate-200 transition-colors"
          aria-label="Clear filters"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
          Clear
        </button>
      )}
    </div>
  );
}
