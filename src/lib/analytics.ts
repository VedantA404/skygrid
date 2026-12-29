/**
 * analytics.ts — helpers for computing display-ready analytics values.
 *
 * All pure functions; no side effects.
 */

import type { BandCount, TimeBucket } from '@/types/analytics';

/**
 * Returns the maximum count from a band array (used to scale bar charts).
 * Returns 1 if all bands are zero to avoid division by zero.
 */
export function maxBandCount(bands: BandCount[]): number {
  const m = Math.max(...bands.map((b) => b.count), 0);
  return m === 0 ? 1 : m;
}

/**
 * Given time buckets and a total window in seconds, fills missing buckets
 * so that the rendered chart has no gaps.
 *
 * Returns a complete, monotone array from (now - window) to now.
 */
export function fillTimeBuckets(
  buckets: TimeBucket[],
  windowSeconds: number,
  bucketSize: number,
): TimeBucket[] {
  if (buckets.length === 0) {
    // Nothing to fill — return an empty sparse array
    return [];
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = Math.floor((nowSec - windowSeconds) / bucketSize) * bucketSize;

  const map = new Map<number, number>();
  for (const b of buckets) {
    map.set(b.t, b.count);
  }

  const filled: TimeBucket[] = [];
  for (let t = startSec; t <= nowSec; t += bucketSize) {
    filled.push({ t, count: map.get(t) ?? 0 });
  }
  return filled;
}

/**
 * Choose an appropriate bucket size in seconds for the given window,
 * matching the server-side selection logic.
 */
export function bucketSizeForWindow(windowSeconds: number): number {
  if (windowSeconds <= 900) return 60;
  if (windowSeconds <= 3600) return 300;
  if (windowSeconds <= 21600) return 900;
  if (windowSeconds <= 86400) return 3600;
  return 21600;
}

/**
 * Formats a Unix-second timestamp to a short time label.
 * Uses the local browser timezone.
 */
export function formatBucketTime(
  unixSec: number,
  windowSeconds: number,
): string {
  const date = new Date(unixSec * 1000);
  if (windowSeconds <= 3600) {
    // Show HH:MM
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  if (windowSeconds <= 86400) {
    // Show HH:00
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  // Show date + hour
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
    ' ' +
    date.toLocaleTimeString(undefined, { hour: '2-digit', hour12: false });
}

/**
 * Formats a large number compactly: e.g. 1234 → "1.2 K".
 */
export function fmtCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} K`;
  return String(n);
}
