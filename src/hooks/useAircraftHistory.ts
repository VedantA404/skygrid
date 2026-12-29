'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { AircraftHistoryPoint } from '@/types/aircraft';
import { fetchAircraftHistory } from '@/lib/api';

export interface AircraftHistoryState {
  history: AircraftHistoryPoint[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useAircraftHistory(
  icao24: string | null,
  windowSeconds: number = 3600,
): AircraftHistoryState {
  const [history, setHistory] = useState<AircraftHistoryPoint[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeIcaoRef = useRef<string | null>(icao24);

  const loadHistory = useCallback(async () => {
    activeIcaoRef.current = icao24;

    if (!icao24) {
      setHistory([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    // Immediately clear history to prevent previous aircraft's data from showing
    setHistory([]);
    abortRef.current?.abort();
    abortRef.current = new AbortController();

    setIsLoading(true);
    setError(null);

    const targetIcao = icao24;

    try {
      const response = await fetchAircraftHistory(
        targetIcao,
        windowSeconds,
        abortRef.current.signal,
      );

      // Only apply if this request is still the active aircraft
      if (activeIcaoRef.current === targetIcao) {
        if (response.status === 'success' && Array.isArray(response.data)) {
          setHistory(response.data);
        } else {
          setHistory([]);
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (activeIcaoRef.current === targetIcao) {
        console.warn(`[useAircraftHistory] Failed to fetch history for ${targetIcao}:`, err);
        setError(err?.message || 'Failed to fetch aircraft history');
        setHistory([]);
      }
    } finally {
      if (activeIcaoRef.current === targetIcao) {
        setIsLoading(false);
      }
    }
  }, [icao24, windowSeconds]);

  useEffect(() => {
    loadHistory();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadHistory]);

  return {
    history,
    isLoading,
    error,
    refetch: loadHistory,
  };
}
