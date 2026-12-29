'use client';

import { BellOff, ChevronLeft, ChevronRight } from 'lucide-react';
import type { AlertPagination, AlertRecord } from '@/types/alerts';
import { AlertCard } from './AlertCard';

interface AlertListProps {
  alerts: AlertRecord[];
  pagination: AlertPagination;
  isLoading: boolean;
  hasActiveFilter: boolean;
  acknowledgingId: number | null;
  onAcknowledge: (id: number) => void;
  onPageChange: (offset: number) => void;
}

export function AlertList({
  alerts,
  pagination,
  isLoading,
  hasActiveFilter,
  acknowledgingId,
  onAcknowledge,
  onPageChange,
}: AlertListProps) {
  if (isLoading && alerts.length === 0) {
    return (
      <div className="space-y-3" aria-label="Loading alerts">
        {[...Array(3)].map((_, i) => (
          <div
            key={i}
            className="h-28 rounded-[3px] border border-slate-700/40 bg-slate-800/30 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (alerts.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-[3px] border border-slate-800 bg-[#171918] py-16 px-6 text-center">
        <BellOff className="h-10 w-10 text-slate-600" aria-hidden />
        <p className="text-sm font-medium text-slate-300">
          {hasActiveFilter ? 'No alerts match the active filters' : 'No alerts recorded yet'}
        </p>
        <p className="max-w-md text-xs text-slate-500">
          {hasActiveFilter
            ? 'Try adjusting or clearing your filters to view other recorded alerts.'
            : 'Alerts are generated automatically when live tracked aircraft enter or exit enabled monitoring zones.'}
        </p>
      </div>
    );
  }

  const start = pagination.total === 0 ? 0 : pagination.offset + 1;
  const end = Math.min(pagination.offset + alerts.length, pagination.total);
  const canPrev = pagination.offset > 0;
  const canNext = pagination.hasMore;

  return (
    <div className="flex flex-col gap-3">
      <div className="space-y-3">
        {alerts.map((alert) => (
          <AlertCard
            key={alert.id}
            alert={alert}
            isAcknowledging={acknowledgingId === alert.id}
            onAcknowledge={onAcknowledge}
          />
        ))}
      </div>

      {/* Pagination */}
      {pagination.total > pagination.limit && (
        <div className="flex items-center justify-between rounded-[3px] border border-slate-800 bg-[#171918] px-4 py-2.5 text-xs text-slate-400">
          <span className="font-mono">
            Showing {start}–{end} of {pagination.total}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canPrev}
              onClick={() => onPageChange(Math.max(0, pagination.offset - pagination.limit))}
              className="inline-flex items-center gap-1 rounded-[3px] border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40 transition-colors"
              aria-label="Previous alerts page"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
              Prev
            </button>
            <button
              type="button"
              disabled={!canNext}
              onClick={() => onPageChange(pagination.offset + pagination.limit)}
              className="inline-flex items-center gap-1 rounded-[3px] border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40 transition-colors"
              aria-label="Next alerts page"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
