'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchAnalytics } from '@/lib/api';
import type { AnalyticsData, ApiAnalyticsResponse } from '@/types/analytics';

const VALID_WINDOWS = [900, 3600, 21600, 86400] as const;
export type AnalyticsWindow = (typeof VALID_WINDOWS)[number];

interface UseAnalyticsOptions {
  /** Auto-refresh interval in ms. Set to 0 to disable. Default: 60_000 */
  refreshInterval?: number;
}

export interface UseAnalyticsReturn {
  data: AnalyticsData | null;
  isLoading: boolean;
  error: string | null;
  window: AnalyticsWindow;
  setWindow: (w: AnalyticsWindow) => void;
  refresh: () => void;
}

function parseResponse(res: ApiAnalyticsResponse): AnalyticsData | null {
  if (res.status !== 'success') return null;
  return {
    windowSeconds: res.windowSeconds ?? 3600,
    distinctAircraft: res.distinctAircraft ?? 0,
    totalObservations: res.totalObservations ?? 0,
    heatmapPoints: res.heatmapPoints ?? [],
    altitudeBands: res.altitudeBands ?? [],
    speedBands: res.speedBands ?? [],
    timeBuckets: res.timeBuckets ?? [],
  };
}

export function useAnalytics(options: UseAnalyticsOptions = {}): UseAnalyticsReturn {
  const { refreshInterval = 60_000 } = options;

  const [window, setWindow] = useState<AnalyticsWindow>(3600);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetch_ = useCallback(
    async (w: AnalyticsWindow) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setIsLoading(true);
      setError(null);

      try {
        const res = await fetchAnalytics(w, ctrl.signal);
        if (ctrl.signal.aborted) return;
        const parsed = parseResponse(res);
        setData(parsed);
        if (!parsed) setError('Invalid response from server');
      } catch (err: unknown) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load analytics');
      } finally {
        if (!ctrl.signal.aborted) setIsLoading(false);
      }
    },
    [],
  );

  // Fetch on mount and when window changes
  useEffect(() => {
    fetch_(window);
    return () => abortRef.current?.abort();
  }, [window, fetch_]);

  // Auto-refresh
  useEffect(() => {
    if (refreshInterval <= 0) return;
    const id = setInterval(() => fetch_(window), refreshInterval);
    return () => clearInterval(id);
  }, [window, refreshInterval, fetch_]);

  const handleSetWindow = useCallback(
    (w: AnalyticsWindow) => {
      setWindow(w);
    },
    [],
  );

  const refresh = useCallback(() => {
    fetch_(window);
  }, [window, fetch_]);

  return {
    data,
    isLoading,
    error,
    window,
    setWindow: handleSetWindow,
    refresh,
  };
}
