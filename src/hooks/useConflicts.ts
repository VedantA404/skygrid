'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchConflicts, acknowledgeConflict } from '@/lib/api';
import type { AlertPagination } from '@/types/alerts';
import type {
  ConflictEventRecord,
  ConflictFiltersState,
} from '@/types/conflicts';

export function useConflicts(limit = 50, refreshInterval = 20_000) {
  const [filters, setFiltersState] = useState<ConflictFiltersState>({});
  const [offset, setOffsetState] = useState(0);
  const [events, setEvents] = useState<ConflictEventRecord[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [unacknowledgedCount, setUnacknowledgedCount] = useState(0);
  const [disclaimer, setDisclaimer] = useState<string>(
    'Experimental, non-operational proximity intelligence. Not a certified aviation safety or collision-avoidance system.',
  );
  const [pagination, setPagination] = useState<AlertPagination>({
    limit,
    offset: 0,
    total: 0,
    hasMore: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [acknowledgingId, setAcknowledgingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setError(null);

    try {
      const res = await fetchConflicts({ ...filters, limit, offset }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (res.status !== 'success') {
        setError(res.message || 'Invalid conflicts response');
        return;
      }
      setEvents(res.data ?? []);
      setActiveCount(res.activeCount ?? 0);
      setUnacknowledgedCount(res.unacknowledgedCount ?? 0);
      if (res.disclaimer) setDisclaimer(res.disclaimer);
      if (res.pagination) setPagination(res.pagination);
    } catch (err: unknown) {
      if (ctrl.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load conflict events');
    } finally {
      if (!ctrl.signal.aborted) setIsLoading(false);
    }
  }, [filters, limit, offset]);

  useEffect(() => {
    setIsLoading(true);
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  useEffect(() => {
    if (refreshInterval <= 0) return;
    const id = setInterval(() => void load(), refreshInterval);
    return () => clearInterval(id);
  }, [refreshInterval, load]);

  const setFilters = useCallback((next: ConflictFiltersState) => {
    setOffsetState(0);
    setFiltersState(next);
  }, []);

  const acknowledgeOne = useCallback(async (id: number) => {
    setAcknowledgingId(id);
    setError(null);
    try {
      const res = await acknowledgeConflict(id);
      if (res.status !== 'success' || !res.data) {
        throw new Error(res.message || 'Failed to acknowledge conflict event');
      }
      const updated = res.data;
      setEvents((prev) => prev.map((ev) => (ev.id === id ? updated : ev)));
      setUnacknowledgedCount((prev) => Math.max(0, prev - 1));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to acknowledge conflict event');
    } finally {
      setAcknowledgingId(null);
    }
  }, []);

  return {
    events,
    activeCount,
    unacknowledgedCount,
    disclaimer,
    pagination,
    filters,
    setFilters,
    setOffset: setOffsetState,
    isLoading,
    acknowledgingId,
    error,
    acknowledgeOne,
    refresh: () => void load(),
  };
}
