'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  fetchIncidents,
  fetchIncidentDetail,
  updateIncidentStatusApi,
} from '@/lib/api';
import type { AlertPagination } from '@/types/alerts';
import type {
  IncidentDetail,
  IncidentFiltersState,
  IncidentRecord,
  IncidentStatus,
  IncidentStatusCounts,
} from '@/types/incidents';

export function useIncidents(limit = 50) {
  const [filters, setFiltersState] = useState<IncidentFiltersState>({});
  const [offset, setOffsetState] = useState(0);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [counts, setCounts] = useState<IncidentStatusCounts>({
    open: 0,
    investigating: 0,
    resolved: 0,
    dismissed: 0,
  });
  const [pagination, setPagination] = useState<AlertPagination>({
    limit,
    offset: 0,
    total: 0,
    hasMore: false,
  });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<IncidentDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadList = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setIsLoading(true);
    setError(null);

    try {
      const res = await fetchIncidents(
        { ...filters, limit, offset },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      if (res.status !== 'success') {
        setError(res.message || 'Invalid incidents response');
        return;
      }
      setIncidents(res.data ?? []);
      if (res.counts) setCounts(res.counts);
      if (res.pagination) setPagination(res.pagination);
    } catch (err: unknown) {
      if (ctrl.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load incidents');
    } finally {
      if (!ctrl.signal.aborted) setIsLoading(false);
    }
  }, [filters, limit, offset]);

  useEffect(() => {
    loadList();
    return () => abortRef.current?.abort();
  }, [loadList]);

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      return;
    }
    const ctrl = new AbortController();
    setDetailLoading(true);
    fetchIncidentDetail(selectedId, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res.status === 'success' && res.data) {
          setDetail(res.data);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setDetail(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setDetailLoading(false);
      });
    return () => ctrl.abort();
  }, [selectedId]);

  const setFilters = useCallback((next: IncidentFiltersState) => {
    setOffsetState(0);
    setFiltersState(next);
  }, []);

  const changeStatus = useCallback(
    async (id: number, status: IncidentStatus) => {
      setUpdatingId(id);
      setError(null);
      try {
        const res = await updateIncidentStatusApi(id, status);
        if (res.status !== 'success' || !res.data) {
          throw new Error(res.message || 'Failed to update incident status');
        }
        const updated = res.data;
        setIncidents((prev) => prev.map((inc) => (inc.id === id ? updated : inc)));
        setDetail((prev) => (prev && prev.id === id ? { ...prev, status: updated.status, updatedAt: updated.updatedAt } : prev));
        void loadList();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to update incident status');
      } finally {
        setUpdatingId(null);
      }
    },
    [loadList],
  );

  return {
    incidents,
    counts,
    pagination,
    filters,
    setFilters,
    setOffset: setOffsetState,
    selectedId,
    setSelectedId,
    detail,
    isLoading,
    detailLoading,
    updatingId,
    error,
    changeStatus,
    refresh: () => void loadList(),
  };
}
