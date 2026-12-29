'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { AircraftState, AppMode } from '@/types/aircraft';
import { MOCK_AIRCRAFT } from '@/data/mockAircraft';
import { fetchAircraft, ApiAircraftResponse } from '@/lib/api';

/**
 * Real-time observation freshness threshold.
 * An observation whose upstreamTimestamp (OpenSky collection epoch) is older than
 * this value is considered stale even if the backend is reachable.
 *
 * Anonymous OpenSky cache TTL is 240 s; authenticated is 10 s.
 * This threshold defines the window in which cached data is still called LIVE.
 * Aircraft positions change materially within 60 s, so 60 s is the right ceiling.
 */
export const FRESHNESS_THRESHOLD_MS = 60_000;

/** Default frontend polling interval in milliseconds */
const POLL_INTERVAL_MS = parseInt(
  process.env.NEXT_PUBLIC_POLL_INTERVAL_MS || '15000',
  10,
);

export interface StateEvaluationResult {
  connectionState: AppMode;
  backendConnected: boolean;
  isDemo: boolean;
  isRateLimited: boolean;
  upstreamStatus: 'ok' | 'stale' | 'rate_limited' | 'error' | null;
}

/**
 * Deterministically evaluates the aircraft state according to SKYGRID reliability rules:
 *
 * LIVE: upstream call succeeded (upstreamStatus === 'ok') AND the observation epoch
 *   (upstreamTimestamp) is within FRESHNESS_THRESHOLD_MS. Both a live response and a
 *   fresh cache hit can satisfy LIVE — what matters is data age, not response source.
 *   The `source` field is still propagated so the UI can label the response as cached
 *   if desired, without conflating cache-hit with stale data.
 *
 * STALE: upstream call failed/rate-limited, OR observation is older than FRESHNESS_THRESHOLD_MS,
 *   OR backend is unreachable while prior real data is retained.
 *
 * DISCONNECTED: backend unreachable with no prior real data → falls back to DEMO.
 */
export function evaluateAircraftState({
  response,
  hasRealData,
  now = Date.now(),
}: {
  response?: ApiAircraftResponse;
  hasRealData: boolean;
  now?: number;
}): StateEvaluationResult {
  if (response && response.status === 'success') {
    const upStatus = response.upstreamStatus ?? 'ok';
    const isRateLimited = Boolean(response.rateLimited);
    // Use upstreamTimestamp (OpenSky observation epoch) for freshness; fall back to fetchedAt.
    const obsTime = response.upstreamTimestamp ?? (response.fetchedAt ?? now);
    const observationAge = Math.max(0, now - obsTime);

    // LIVE: upstream call was successful AND the dataset is within the freshness window.
    // We intentionally do NOT require source === 'live' — a cache hit serving data that
    // is < 60 s old is genuinely live for operational purposes, while a 'live' response
    // where OpenSky's own observation epoch is > 60 s old is not.
    const isLive = upStatus === 'ok' && observationAge <= FRESHNESS_THRESHOLD_MS;

    return {
      connectionState: isLive ? 'LIVE' : 'STALE',
      backendConnected: true,
      isDemo: false,
      isRateLimited,
      upstreamStatus: upStatus,
    };
  }

  // Backend unreachable / error branch
  if (hasRealData) {
    return {
      connectionState: 'STALE',
      backendConnected: false,
      isDemo: false,
      isRateLimited: false,
      upstreamStatus: null,
    };
  }

  return {
    connectionState: 'DISCONNECTED',
    backendConnected: false,
    isDemo: true,
    isRateLimited: false,
    upstreamStatus: null,
  };
}

export interface AircraftDataState {
  /** Current aircraft list — live records, retained real records, or demo fallback */
  aircraft: AircraftState[];
  /** Derived connection & data freshness state: 'LIVE' | 'STALE' | 'DISCONNECTED' | 'DEMO' */
  connectionState: AppMode;
  /** True if the backend HTTP connection is currently reachable */
  backendConnected: boolean;
  /** Upstream OpenSky connection status */
  upstreamStatus: 'ok' | 'stale' | 'rate_limited' | 'error' | null;
  /** True if upstream OpenSky is currently in rate-limit backoff */
  isRateLimited: boolean;
  /** Unix timestamp when upstream data was fetched by the backend */
  fetchedAt: Date | null;
  /** Upstream observation epoch provided by OpenSky */
  upstreamTimestamp: Date | null;
  /** Timestamp when the frontend successfully received data from the backend */
  lastUpdated: Date | null;
  /** Age of the backend cache in ms */
  cacheAgeMs: number;
  /** True while the very first fetch is in flight */
  isLoading: boolean;
  /** Last error message from backend or network, if any */
  error: string | null;
  /** True if displaying simulated demo data */
  isDemo: boolean;
}

/**
 * Polls the backend API for aircraft data and manages state transitions:
 *
 * 1. LIVE: upstreamStatus === 'ok' AND observation epoch (upstreamTimestamp) is within
 *    FRESHNESS_THRESHOLD_MS (60 s). A fresh cache hit counts as LIVE; a stale cache hit
 *    (observation > 60 s old) shows STALE. The `source` field is informational only.
 * 2. STALE: upstreamStatus indicates failure/rate-limit, OR observation is > 60 s old,
 *    OR backend is unreachable while retaining prior real aircraft data.
 * 3. DISCONNECTED: Cold-start backend failure with no prior real data.
 *    Falls back to explicitly-labelled DEMO data.
 * 4. DEMO: Explicitly configured demo mode (NEXT_PUBLIC_APP_MODE=demo).
 */
export function useAircraftData(): AircraftDataState {
  const isExplicitDemo = process.env.NEXT_PUBLIC_APP_MODE === 'demo' && Boolean(process.env.NEXT_PUBLIC_API_BASE_URL === '');
  const hasBackend = !isExplicitDemo;

  const [aircraft, setAircraft] = useState<AircraftState[]>([]);
  const [connectionState, setConnectionState] = useState<AppMode>(
    hasBackend ? 'DISCONNECTED' : 'DEMO',
  );
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [upstreamStatus, setUpstreamStatus] = useState<'ok' | 'stale' | 'rate_limited' | 'error' | null>(null);
  const [isRateLimited, setIsRateLimited] = useState<boolean>(false);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [upstreamTimestamp, setUpstreamTimestamp] = useState<Date | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [cacheAgeMs, setCacheAgeMs] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(hasBackend);
  const [error, setError] = useState<string | null>(null);
  const [isDemo, setIsDemo] = useState<boolean>(!hasBackend);

  // Track if we have ever received real data
  const hasRealDataRef = useRef<boolean>(false);
  /**
   * The upstreamTimestamp (ms) of the most recent successful backend response.
   * Used by the periodic staleness check to decay LIVE → STALE based on data age,
   * not time-since-last-poll. This ensures the badge reflects the actual age of
   * the aircraft positions, not the age of the HTTP exchange.
   */
  const lastUpstreamTimestampRef = useRef<number | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);

  const poll = useCallback(async () => {
    if (!hasBackend) return;
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    abortRef.current = new AbortController();

    try {
      const response = await fetchAircraft(abortRef.current.signal);

      if (response.status === 'success' && Array.isArray(response.data)) {
        const now = Date.now();
        hasRealDataRef.current = true;

        // Record the upstream observation epoch for the periodic staleness decay check.
        // Fall back to fetchedAt then now if upstreamTimestamp is absent.
        const obsTs = response.upstreamTimestamp ?? response.fetchedAt ?? now;
        lastUpstreamTimestampRef.current = obsTs;

        const liveData = response.data;
        setAircraft(liveData);
        setError(null);
        setLastUpdated(new Date(now));

        // Semantically correct timestamps
        if (response.fetchedAt) setFetchedAt(new Date(response.fetchedAt));
        if (response.upstreamTimestamp) setUpstreamTimestamp(new Date(response.upstreamTimestamp));

        const age = response.cacheAgeMs ?? 0;
        setCacheAgeMs(age);

        // Evaluate state strictly via evaluateAircraftState
        const evaluated = evaluateAircraftState({
          response,
          hasRealData: true,
          now,
        });

        setConnectionState(evaluated.connectionState);
        setBackendConnected(evaluated.backendConnected);
        setIsDemo(evaluated.isDemo);
        setIsRateLimited(evaluated.isRateLimited);
        setUpstreamStatus(evaluated.upstreamStatus);
      } else {
        throw new Error(response.message || 'Invalid server response');
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;

      const message = err?.message || 'Failed to reach backend';
      setError(message);

      const evaluated = evaluateAircraftState({
        response: undefined,
        hasRealData: hasRealDataRef.current,
        now: Date.now(),
      });

      setConnectionState(evaluated.connectionState);
      setBackendConnected(evaluated.backendConnected);
      setIsDemo(evaluated.isDemo);
      setIsRateLimited(evaluated.isRateLimited);
      setUpstreamStatus(evaluated.upstreamStatus);

      if (!hasRealDataRef.current) {
        // Cold start disconnect: fallback to DEMO data
        setAircraft(MOCK_AIRCRAFT);
      }
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  }, [hasBackend]);

  // Periodic staleness decay: continuously track the age of the upstream observation.
  // When the observation epoch (upstreamTimestamp) crosses FRESHNESS_THRESHOLD_MS,
  // downgrade LIVE → STALE without waiting for the next poll cycle.
  // This ensures the badge accurately reflects data age between polls.
  useEffect(() => {
    if (!hasBackend) return;
    const intervalId = setInterval(() => {
      if (connectionState === 'LIVE' && lastUpstreamTimestampRef.current !== null) {
        const dataAge = Date.now() - lastUpstreamTimestampRef.current;
        if (dataAge > FRESHNESS_THRESHOLD_MS) {
          setConnectionState('STALE');
        }
      }
    }, 5_000);
    return () => clearInterval(intervalId);
  }, [hasBackend, connectionState]);

  // Main polling lifecycle
  useEffect(() => {
    if (!hasBackend) {
      setConnectionState('DEMO');
      setAircraft(MOCK_AIRCRAFT);
      setIsDemo(true);
      setIsLoading(false);
      return;
    }

    // Immediate first poll
    poll();

    const intervalId = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
      abortRef.current?.abort();
      inFlightRef.current = false;
    };
  }, [hasBackend, poll]);

  return {
    aircraft,
    connectionState,
    backendConnected,
    upstreamStatus,
    isRateLimited,
    fetchedAt,
    upstreamTimestamp,
    lastUpdated,
    cacheAgeMs,
    isLoading,
    error,
    isDemo,
  };
}
