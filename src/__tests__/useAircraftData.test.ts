import { describe, it, expect } from 'vitest';
import { evaluateAircraftState, FRESHNESS_THRESHOLD_MS } from '@/hooks/useAircraftData';
import { ApiAircraftResponse } from '@/lib/api';

describe('evaluateAircraftState state machine', () => {
  const baseLiveResponse: ApiAircraftResponse = {
    status: 'success',
    source: 'live',
    upstreamStatus: 'ok',
    cacheAgeMs: 0,
    count: 1,
    data: [],
    fetchedAt: 1700000000000,
    upstreamTimestamp: 1700000000000,
    timestamp: 1700000000000,
  };

  it('sets LIVE when upstreamStatus is ok and observation is within freshness threshold (source=live)', () => {
    const now = 1700000010000; // 10s old observation <= 60s threshold
    const result = evaluateAircraftState({
      response: {
        ...baseLiveResponse,
        fetchedAt: now,
        upstreamTimestamp: now - 10_000,
      },
      hasRealData: true,
      now,
    });

    expect(result.connectionState).toBe('LIVE');
    expect(result.backendConnected).toBe(true);
    expect(result.isDemo).toBe(false);
    expect(result.upstreamStatus).toBe('ok');
    expect(result.isRateLimited).toBe(false);
  });

  it('labels a fresh cached response as LIVE if upstreamStatus=ok and observation is within threshold', () => {
    // Fresh cache hit: OpenSky was called 10s ago, cache served to the frontend.
    // The data is only 10s old — this is operationally live.
    const now = 1700000010000;
    const result = evaluateAircraftState({
      response: {
        ...baseLiveResponse,
        source: 'cached', // cache hit — this is now allowed to be LIVE if data is fresh
        upstreamStatus: 'ok',
        cacheAgeMs: 10_000,
        fetchedAt: now - 10_000,
        upstreamTimestamp: now - 10_000, // 10s old — within 60s threshold
      },
      hasRealData: true,
      now,
    });

    // Rule: LIVE is based on data age + upstream success, not HTTP response source.
    expect(result.connectionState).toBe('LIVE');
    expect(result.backendConnected).toBe(true);
    expect(result.isDemo).toBe(false);
  });

  it('labels a stale cached response as STALE even if upstreamStatus=ok', () => {
    // Stale cache hit: OpenSky was called 120s ago — data is old.
    const now = 1700000120000;
    const result = evaluateAircraftState({
      response: {
        ...baseLiveResponse,
        source: 'cached',
        upstreamStatus: 'ok',
        cacheAgeMs: 120_000,
        fetchedAt: now - 120_000,
        upstreamTimestamp: now - 120_000, // 120s old — exceeds 60s threshold
      },
      hasRealData: true,
      now,
    });

    expect(result.connectionState).toBe('STALE');
    expect(result.backendConnected).toBe(true);
    expect(result.isDemo).toBe(false);
  });

  it('marks live response as STALE if observation age exceeds the freshness threshold', () => {
    const now = 1700000100000;
    const oldObsTime = now - (FRESHNESS_THRESHOLD_MS + 5_000); // 65s old observation
    const result = evaluateAircraftState({
      response: {
        ...baseLiveResponse,
        source: 'live',
        upstreamStatus: 'ok',
        fetchedAt: now,
        upstreamTimestamp: oldObsTime,
      },
      hasRealData: true,
      now,
    });

    expect(result.connectionState).toBe('STALE');
    expect(result.backendConnected).toBe(true);
  });

  it('marks response as STALE when upstream is rate limited', () => {
    const now = 1700000010000;
    const result = evaluateAircraftState({
      response: {
        ...baseLiveResponse,
        source: 'cached',
        upstreamStatus: 'rate_limited',
        rateLimited: true,
        retryAfterMs: 60000,
      },
      hasRealData: true,
      now,
    });

    expect(result.connectionState).toBe('STALE');
    expect(result.isRateLimited).toBe(true);
    expect(result.upstreamStatus).toBe('rate_limited');
    expect(result.backendConnected).toBe(true);
  });

  it('marks response as STALE when upstream status is error', () => {
    const now = 1700000010000;
    const result = evaluateAircraftState({
      response: {
        ...baseLiveResponse,
        source: 'cached',
        upstreamStatus: 'error',
      },
      hasRealData: true,
      now,
    });

    expect(result.connectionState).toBe('STALE');
    expect(result.upstreamStatus).toBe('error');
    expect(result.backendConnected).toBe(true);
  });

  it('retains real data on warm disconnect, marking STALE with backendConnected=false', () => {
    const now = 1700000020000;
    const result = evaluateAircraftState({
      response: undefined, // backend request failed
      hasRealData: true,   // previous real data exists
      now,
    });

    expect(result.connectionState).toBe('STALE');
    expect(result.backendConnected).toBe(false);
    expect(result.isDemo).toBe(false);
  });

  it('falls back to DEMO with DISCONNECTED on cold start failure', () => {
    const now = 1700000020000;
    const result = evaluateAircraftState({
      response: undefined, // backend request failed
      hasRealData: false,  // no prior real data
      now,
    });

    expect(result.connectionState).toBe('DISCONNECTED');
    expect(result.backendConnected).toBe(false);
    expect(result.isDemo).toBe(true);
  });

  it('recovers to LIVE when fresh upstream data arrives after a disconnect', () => {
    const now = 1700000030000;
    // 1. First state: disconnected
    const disconnected = evaluateAircraftState({
      response: undefined,
      hasRealData: false,
      now,
    });
    expect(disconnected.connectionState).toBe('DISCONNECTED');

    // 2. Recovery: fresh live response
    const recovered = evaluateAircraftState({
      response: {
        ...baseLiveResponse,
        source: 'live',
        upstreamStatus: 'ok',
        fetchedAt: now + 5000,
        upstreamTimestamp: now + 5000,
      },
      hasRealData: true,
      now: now + 5000,
    });

    expect(recovered.connectionState).toBe('LIVE');
    expect(recovered.backendConnected).toBe(true);
    expect(recovered.isDemo).toBe(false);
  });
});
