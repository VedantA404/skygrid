'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  fetchAlerts,
  acknowledgeAlert,
  acknowledgeAllAlerts,
} from '@/lib/api';
import {
  ALERTS_UPDATED_EVENT,
  emitAlertsUpdated,
  type AlertFiltersState,
  type AlertPagination,
  type AlertRecord,
} from '@/types/alerts';

export interface UseAlertsOptions {
  /** Page size (default 50, max 200) */
  limit?: number;
  /** Auto-refresh interval in ms. Set to 0 to disable. Default: 15_000 */
  refreshInterval?: number;
  /** Optional initial filters */
  initialFilters?: AlertFiltersState;
}

export interface UseAlertsReturn {
  alerts: AlertRecord[];
  pagination: AlertPagination;
  unacknowledgedCount: number;
  filters: AlertFiltersState;
  setFilters: (next: AlertFiltersState) => void;
  setOffset: (offset: number) => void;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  acknowledgingId: number | null;
  isAcknowledgingAll: boolean;
  acknowledgeOne: (id: number) => Promise<void>;
  acknowledgeAll: () => Promise<void>;
  refresh: () => void;
}

const DEFAULT_LIMIT = 50;

export function useAlerts(options: UseAlertsOptions = {}): UseAlertsReturn {
  const {
    limit = DEFAULT_LIMIT,
    refreshInterval = 15_000,
    initialFilters = {},
  } = options;

  const clampedLimit = Math.min(Math.max(1, limit), 200);

  const [filters, setFiltersState] = useState<AlertFiltersState>(initialFilters);
  const [offset, setOffsetState] = useState(0);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [pagination, setPagination] = useState<AlertPagination>({
    limit: clampedLimit,
    offset: 0,
    total: 0,
    hasMore: false,
  });
  const [unacknowledgedCount, setUnacknowledgedCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<number | null>(null);
  const [isAcknowledgingAll, setIsAcknowledgingAll] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightPollRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const filtersRef = useRef(filters);
  const offsetRef = useRef(offset);

  filtersRef.current = filters;
  offsetRef.current = offset;

  const loadAlerts = useCallback(
    async (
      targetFilters: AlertFiltersState,
      targetOffset: number,
      mode: 'initial' | 'poll' | 'manual',
    ) => {
      // Prevent overlapping background polls
      if (mode === 'poll' && inFlightPollRef.current) {
        return;
      }

      if (mode !== 'poll') {
        abortRef.current?.abort();
      }

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      inFlightPollRef.current = true;

      if (!hasLoadedOnceRef.current && mode !== 'poll') {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }

      if (mode !== 'poll') {
        setError(null);
      }

      try {
        const res = await fetchAlerts(
          {
            limit: clampedLimit,
            offset: targetOffset,
            type: targetFilters.type,
            severity: targetFilters.severity,
            acknowledged: targetFilters.acknowledged,
          },
          ctrl.signal,
        );

        if (ctrl.signal.aborted) return;

        if (res.status !== 'success') {
          setError(res.message || 'Invalid response from server');
          return;
        }

        const nextData = res.data ?? [];
        const nextPagination = res.pagination ?? {
          limit: clampedLimit,
          offset: targetOffset,
          total: nextData.length,
          hasMore: false,
        };
        const nextUnacked = res.unacknowledgedCount ?? 0;

        setAlerts(nextData);
        setPagination(nextPagination);
        setUnacknowledgedCount(nextUnacked);
        setError(null);
        hasLoadedOnceRef.current = true;
        emitAlertsUpdated(nextUnacked);
      } catch (err: unknown) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load alerts');
      } finally {
        inFlightPollRef.current = false;
        if (!ctrl.signal.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [clampedLimit],
  );

  // Fetch when filters or pagination offset change
  useEffect(() => {
    loadAlerts(filters, offset, 'initial');
    return () => {
      abortRef.current?.abort();
      inFlightPollRef.current = false;
    };
  }, [filters, offset, loadAlerts]);

  // Periodic polling without overlapping requests
  useEffect(() => {
    if (refreshInterval <= 0) return;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const schedule = () => {
      if (cancelled) return;
      timerId = setTimeout(async () => {
        if (cancelled) return;
        await loadAlerts(filtersRef.current, offsetRef.current, 'poll');
        schedule();
      }, refreshInterval);
    };

    schedule();

    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [refreshInterval, loadAlerts]);

  const setFilters = useCallback((next: AlertFiltersState) => {
    setOffsetState(0);
    setFiltersState(next);
  }, []);

  const setOffset = useCallback((nextOffset: number) => {
    setOffsetState(Math.max(0, nextOffset));
  }, []);

  const refresh = useCallback(() => {
    loadAlerts(filtersRef.current, offsetRef.current, 'manual');
  }, [loadAlerts]);

  const acknowledgeOne = useCallback(async (id: number) => {
    setAcknowledgingId(id);
    setError(null);
    try {
      const res = await acknowledgeAlert(id);
      if (res.status !== 'success' || !res.data) {
        throw new Error(res.message || 'Failed to acknowledge alert');
      }

      const updatedAlert = res.data;
      const activeAckFilter = filtersRef.current.acknowledged;

      setAlerts((prev) => {
        if (activeAckFilter === false) {
          return prev.filter((a) => a.id !== id);
        }
        return prev.map((a) => (a.id === id ? updatedAlert : a));
      });

      if (activeAckFilter === false) {
        setPagination((prev) => {
          const nextTotal = Math.max(0, prev.total - 1);
          return {
            ...prev,
            total: nextTotal,
            hasMore: prev.offset + prev.limit < nextTotal,
          };
        });
      }

      if (typeof res.unacknowledgedCount === 'number') {
        setUnacknowledgedCount(res.unacknowledgedCount);
        emitAlertsUpdated(res.unacknowledgedCount);
      } else {
        setUnacknowledgedCount((prev) => {
          const next = Math.max(0, prev - 1);
          emitAlertsUpdated(next);
          return next;
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to acknowledge alert');
    } finally {
      setAcknowledgingId(null);
    }
  }, []);

  const acknowledgeAll = useCallback(async () => {
    setIsAcknowledgingAll(true);
    setError(null);
    try {
      const res = await acknowledgeAllAlerts();
      if (res.status !== 'success') {
        throw new Error(res.message || 'Failed to acknowledge alerts');
      }

      const now = Date.now();
      const activeAckFilter = filtersRef.current.acknowledged;
      const nextUnacked = res.unacknowledgedCount ?? 0;

      setAlerts((prev) => {
        if (activeAckFilter === false) {
          return [];
        }
        return prev.map((a) =>
          a.acknowledged
            ? a
            : { ...a, acknowledged: true, acknowledgedAt: a.acknowledgedAt ?? now },
        );
      });

      if (activeAckFilter === false) {
        setPagination((prev) => ({
          ...prev,
          offset: 0,
          total: 0,
          hasMore: false,
        }));
        setOffsetState(0);
      }

      setUnacknowledgedCount(nextUnacked);
      emitAlertsUpdated(nextUnacked);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to acknowledge alerts');
    } finally {
      setIsAcknowledgingAll(false);
    }
  }, []);

  return {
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
  };
}

/**
 * Lightweight hook for displaying the unacknowledged alert count badge in navigation.
 * Silently returns 0 when backend is unreachable so navigation stays unobtrusive.
 */
export function useUnacknowledgedAlertCount(refreshInterval = 30_000): number {
  const [count, setCount] = useState(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const ctrl = new AbortController();

    async function fetchCount() {
      if (inFlightRef.current || cancelled) return;
      inFlightRef.current = true;
      try {
        const res = await fetchAlerts({ limit: 1, acknowledged: false }, ctrl.signal);
        if (!cancelled && res.status === 'success' && typeof res.unacknowledgedCount === 'number') {
          setCount(res.unacknowledgedCount);
        }
      } catch {
        // Silent in sidebar navigation
      } finally {
        inFlightRef.current = false;
      }
    }

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ unacknowledgedCount?: number }>).detail;
      if (typeof detail?.unacknowledgedCount === 'number') {
        setCount(detail.unacknowledgedCount);
      }
    };

    window.addEventListener(ALERTS_UPDATED_EVENT, onUpdated);
    fetchCount();

    const schedule = () => {
      if (cancelled || refreshInterval <= 0) return;
      timerId = setTimeout(async () => {
        await fetchCount();
        schedule();
      }, refreshInterval);
    };
    schedule();

    return () => {
      cancelled = true;
      ctrl.abort();
      if (timerId !== null) clearTimeout(timerId);
      window.removeEventListener(ALERTS_UPDATED_EVENT, onUpdated);
    };
  }, [refreshInterval]);

  return count;
}
