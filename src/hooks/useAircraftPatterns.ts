'use client';

import { useState, useEffect } from 'react';
import { fetchAircraftPatterns } from '@/lib/api';
import type { ApiPatternIntelligenceResponse } from '@/types/alerts';

export interface UseAircraftPatternsResult {
  data: ApiPatternIntelligenceResponse | null;
  isLoading: boolean;
  error: string | null;
}

export function useAircraftPatterns(
  icao24: string | null,
  windowSeconds = 3600,
  isDemo = false,
): UseAircraftPatternsResult {
  const [data, setData] = useState<ApiPatternIntelligenceResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!icao24 || isDemo) {
      setData(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    const ctrl = new AbortController();
    setIsLoading(true);
    setError(null);

    fetchAircraftPatterns(icao24, windowSeconds, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res.status !== 'success') {
          setError(res.message || 'Invalid pattern response');
          setData(null);
          return;
        }
        setData(res);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load patterns');
        setData(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setIsLoading(false);
      });

    return () => ctrl.abort();
  }, [icao24, windowSeconds, isDemo]);

  return { data, isLoading, error };
}
