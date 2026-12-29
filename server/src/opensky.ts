import axios from 'axios';
import type { AircraftState } from './types.js';
import { getAircraftHistory, insertAircraftPositions } from './db.js';
import { processAircraftObservations } from './alertEngine.js';
import { detectFlightPatterns, recordPatternAlerts } from './patternIntelligence.js';
import {
  evaluateAirspaceProximity,
  persistConflictEvents,
} from './conflictIntelligence.js';

export interface FetchResult {
  data: AircraftState[];
  source: 'live' | 'cached';
  /** Age of the cache entry in milliseconds relative to when it was fetched upstream. 0 when source is 'live'. */
  cacheAgeMs: number;
  /** Health of the upstream OpenSky connection for this response */
  upstreamStatus: 'ok' | 'stale' | 'rate_limited' | 'error';
  /** True if currently in rate-limit backoff */
  rateLimited?: boolean;
  /** Milliseconds until the rate-limit backoff expires */
  retryAfterMs?: number;
  /** Unix millisecond timestamp when upstream OpenSky response was fetched */
  fetchedAt: number;
  /** Unix millisecond timestamp reported by OpenSky as the observation epoch */
  upstreamTimestamp: number;
}

interface CacheEntry {
  fetchedAt: number;
  upstreamTimestamp: number;
  data: AircraftState[];
}

let cache: CacheEntry | null = null;

// Rate-limiting backoff tracking
let backoffUntil: number = 0;
let consecutiveRateLimits: number = 0;
let cooldownUntil: number = 0;

/**
 * Normalizes an OpenSky state vector array into our typed AircraftState model.
 * OpenSky state vector format:
 * [0] icao24 (string)
 * [1] callsign (string)
 * [2] origin_country (string)
 * [3] time_position (int)
 * [4] last_contact (int)
 * [5] longitude (float)
 * [6] latitude (float)
 * [7] baro_altitude (float)
 * [8] on_ground (boolean)
 * [9] velocity (float)
 * [10] true_track (float)
 * [11] vertical_rate (float)
 * [12] sensors (int[])
 * [13] geo_altitude (float)
 * [14] squawk (string)
 * [15] spi (boolean)
 * [16] position_source (int)
 */
export function normalizeOpenskyState(state: any[]): AircraftState | null {
  // Must have a valid ICAO24
  if (!state[0] || typeof state[0] !== 'string') return null;

  const longitude = typeof state[5] === 'number' ? state[5] : null;
  const latitude = typeof state[6] === 'number' ? state[6] : null;

  // We require coordinates for our map-centric application
  if (longitude === null || latitude === null) return null;

  return {
    icao24: state[0],
    callsign: typeof state[1] === 'string' && state[1].trim() !== '' ? state[1].trim() : null,
    originCountry: typeof state[2] === 'string' ? state[2] : null,
    longitude,
    latitude,
    barometricAltitude: typeof state[7] === 'number' ? state[7] : null,
    geometricAltitude: typeof state[13] === 'number' ? state[13] : null,
    onGround: typeof state[8] === 'boolean' ? state[8] : false,
    velocity: typeof state[9] === 'number' ? state[9] : null,
    heading: typeof state[10] === 'number' ? state[10] : null,
    verticalRate: typeof state[11] === 'number' ? state[11] : null,
    lastContact: typeof state[4] === 'number' ? state[4] : Math.floor(Date.now() / 1000),
    isDemo: false,
  };
}

/** Parse Retry-After header (seconds or HTTP date) into millisecond delay */
function parseRetryAfter(headerVal: unknown): number | null {
  if (typeof headerVal === 'string' || typeof headerVal === 'number') {
    const sec = parseInt(String(headerVal), 10);
    if (!isNaN(sec) && sec > 0) {
      return sec * 1000;
    }
    const dateParsed = Date.parse(String(headerVal));
    if (!isNaN(dateParsed)) {
      const diff = dateParsed - Date.now();
      return diff > 0 ? diff : null;
    }
  }
  return null;
}

export async function fetchAircraftData(): Promise<FetchResult> {
  const username = process.env.OPENSKY_USERNAME;
  const password = process.env.OPENSKY_PASSWORD;
  const hasAuth = !!(username && password);

  // Conservative refresh interval:
  // Anonymous quota: 400 req/day ≈ 1 req / 216s. Default 240s (360 req/day).
  // Authenticated quota: 4000 req/day ≈ 1 req / 21.6s. Default 10s.
  const cacheTTL = parseInt(process.env.CACHE_TTL_MS || '', 10) ||
    (hasAuth ? 10_000 : 240_000);
  const staleThreshold = parseInt(process.env.STALE_THRESHOLD_MS || '', 10) || 600_000; // 10 min

  const now = Date.now();

  // 1. Check if currently active rate-limit backoff prevents upstream requests
  if (now < backoffUntil) {
    const remainingMs = backoffUntil - now;
    if (cache) {
      const age = now - cache.fetchedAt;
      return {
        data: cache.data,
        source: 'cached',
        cacheAgeMs: age,
        upstreamStatus: 'rate_limited',
        rateLimited: true,
        retryAfterMs: remainingMs,
        fetchedAt: cache.fetchedAt,
        upstreamTimestamp: cache.upstreamTimestamp,
      };
    }
    throw new Error(`OpenSky API rate limit backoff active. Retry after ${Math.ceil(remainingMs / 1000)}s.`);
  }

  // 2. Check if general error cooldown is active and we have cached data
  if (now < cooldownUntil && cache) {
    const age = now - cache.fetchedAt;
    return {
      data: cache.data,
      source: 'cached',
      cacheAgeMs: age,
      upstreamStatus: 'error',
      fetchedAt: cache.fetchedAt,
      upstreamTimestamp: cache.upstreamTimestamp,
    };
  }

  // 3. Serve from cache if fresh enough and within cacheTTL
  if (cache && (now - cache.fetchedAt < cacheTTL)) {
    return {
      data: cache.data,
      source: 'cached',
      cacheAgeMs: now - cache.fetchedAt,
      upstreamStatus: 'ok',
      fetchedAt: cache.fetchedAt,
      upstreamTimestamp: cache.upstreamTimestamp,
    };
  }

  // 4. Perform upstream request to OpenSky
  const lamin = parseFloat(process.env.BBOX_LAMIN || '18.0');
  const lomin = parseFloat(process.env.BBOX_LOMIN || '72.0');
  const lamax = parseFloat(process.env.BBOX_LAMAX || '20.0');
  const lomax = parseFloat(process.env.BBOX_LOMAX || '74.0');

  const config: any = {
    params: { lamin, lomin, lamax, lomax },
    timeout: 15_000, // 15s timeout
  };

  if (hasAuth) {
    config.auth = { username, password };
  }

  try {
    const response = await axios.get('https://opensky-network.org/api/states/all', config);

    // Reset rate-limit / error counters on success
    consecutiveRateLimits = 0;
    backoffUntil = 0;
    cooldownUntil = 0;

    const upstreamEpochSec = typeof response.data?.time === 'number' ? response.data.time : Math.floor(now / 1000);
    const upstreamTimestamp = upstreamEpochSec * 1000;

    if (!response.data || !Array.isArray(response.data.states)) {
      const data: AircraftState[] = [];
      cache = { fetchedAt: now, upstreamTimestamp, data };
      return {
        data,
        source: 'live',
        cacheAgeMs: 0,
        upstreamStatus: 'ok',
        fetchedAt: now,
        upstreamTimestamp,
      };
    }

    const normalizedData: AircraftState[] = [];
    for (const state of response.data.states) {
      const normalized = normalizeOpenskyState(state);
      if (normalized) {
        normalizedData.push(normalized);
      }
    }

    cache = { fetchedAt: now, upstreamTimestamp, data: normalizedData };

    try {
      insertAircraftPositions(normalizedData, now);
    } catch (dbErr) {
      console.error('[opensky] Failed to persist aircraft positions to database:', dbErr);
    }

    try {
      processAircraftObservations(normalizedData, {
        source: 'live',
        upstreamStatus: 'ok',
        now,
      });
    } catch (alertErr) {
      console.error('[opensky] Failed to evaluate zone alerts:', alertErr);
    }

    try {
      for (const ac of normalizedData) {
        if (ac.isDemo) continue;
        const history = getAircraftHistory(ac.icao24, { windowSeconds: 3600, limit: 200 });
        if (history.length < 4) continue;
        const analysis = detectFlightPatterns(history);
        if (analysis.patterns.length > 0) {
          recordPatternAlerts(ac.icao24, ac.callsign, analysis.patterns, 30 * 60 * 1000, now);
        }
      }
    } catch (patternErr) {
      console.error('[opensky] Failed to evaluate pattern intelligence:', patternErr);
    }

    try {
      const conflictSummary = evaluateAirspaceProximity(normalizedData, {
        source: 'live',
        upstreamStatus: 'ok',
        nowSec: Math.floor(now / 1000),
      });
      persistConflictEvents(conflictSummary, { nowMs: now });
    } catch (conflictErr) {
      console.error('[opensky] Failed to evaluate proximity conflicts:', conflictErr);
    }

    return {
      data: normalizedData,

      source: 'live',
      cacheAgeMs: 0,
      upstreamStatus: 'ok',
      fetchedAt: now,
      upstreamTimestamp,
    };
  } catch (error) {
    if (axios.isAxiosError(error)) {
      if (error.response?.status === 429) {
        consecutiveRateLimits += 1;
        const retryHeader = error.response.headers?.['retry-after'];
        const parsedMs = parseRetryAfter(retryHeader);
        // Stepped backoff: 60s, 120s, 240s, max 300s
        const defaultBackoff = Math.min(300_000, 60_000 * Math.pow(2, consecutiveRateLimits - 1));
        const backoffDuration = parsedMs || defaultBackoff;
        backoffUntil = now + backoffDuration;

        console.warn(`[opensky] HTTP 429 received. Backing off for ${backoffDuration / 1000}s until ${new Date(backoffUntil).toISOString()}`);

        if (cache) {
          const age = now - cache.fetchedAt;
          return {
            data: cache.data,
            source: 'cached',
            cacheAgeMs: age,
            upstreamStatus: 'rate_limited',
            rateLimited: true,
            retryAfterMs: backoffDuration,
            fetchedAt: cache.fetchedAt,
            upstreamTimestamp: cache.upstreamTimestamp,
          };
        }

        throw new Error(`OpenSky API rate limit exceeded. Retry after ${Math.ceil(backoffDuration / 1000)}s. No cached data available.`);
      }

      // 5xx / timeout / network failure: set 30s cooldown
      cooldownUntil = now + 30_000;

      if (cache) {
        const age = now - cache.fetchedAt;
        const isPastStaleThreshold = age > staleThreshold;
        console.warn(`[opensky] Upstream error, serving cache (age ${age}ms, stale=${isPastStaleThreshold}): ${error.message}`);
        return {
          data: cache.data,
          source: 'cached',
          cacheAgeMs: age,
          upstreamStatus: isPastStaleThreshold ? 'stale' : 'error',
          fetchedAt: cache.fetchedAt,
          upstreamTimestamp: cache.upstreamTimestamp,
        };
      }

      throw new Error(`OpenSky API error: ${error.message}`);
    }

    // Non-Axios error: cooldown 30s
    cooldownUntil = now + 30_000;
    if (cache) {
      const age = now - cache.fetchedAt;
      console.warn(`[opensky] Unexpected error, serving cache (age ${age}ms):`, error);
      return {
        data: cache.data,
        source: 'cached',
        cacheAgeMs: age,
        upstreamStatus: 'error',
        fetchedAt: cache.fetchedAt,
        upstreamTimestamp: cache.upstreamTimestamp,
      };
    }
    throw error;
  }
}

/** Exposed for testing and reset purposes */
export function clearCache() {
  cache = null;
  backoffUntil = 0;
  consecutiveRateLimits = 0;
  cooldownUntil = 0;
}

/** Exposed for testing purposes only. */
export function getCache(): CacheEntry | null {
  return cache;
}

/** Exposed for testing purposes only. */
export function getBackoffUntil(): number {
  return backoffUntil;
}
