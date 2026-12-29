import { describe, it, expect } from 'vitest';
import {
  maxBandCount,
  fillTimeBuckets,
  bucketSizeForWindow,
  fmtCount,
} from '@/lib/analytics';
import type { BandCount, TimeBucket } from '@/types/analytics';

describe('analytics utility functions', () => {
  // ── maxBandCount ────────────────────────────────────────────────────────────

  describe('maxBandCount', () => {
    it('returns the maximum count from bands', () => {
      const bands: BandCount[] = [
        { label: 'A', count: 10 },
        { label: 'B', count: 50 },
        { label: 'C', count: 5 },
      ];
      expect(maxBandCount(bands)).toBe(50);
    });

    it('returns 1 for empty bands to avoid division by zero', () => {
      expect(maxBandCount([])).toBe(1);
    });

    it('returns 1 when all counts are zero', () => {
      const bands: BandCount[] = [
        { label: 'A', count: 0 },
        { label: 'B', count: 0 },
      ];
      expect(maxBandCount(bands)).toBe(1);
    });
  });

  // ── bucketSizeForWindow ─────────────────────────────────────────────────────

  describe('bucketSizeForWindow', () => {
    it('returns 60s for 15-minute window', () => {
      expect(bucketSizeForWindow(900)).toBe(60);
    });

    it('returns 300s for 1-hour window', () => {
      expect(bucketSizeForWindow(3600)).toBe(300);
    });

    it('returns 900s for 6-hour window', () => {
      expect(bucketSizeForWindow(21600)).toBe(900);
    });

    it('returns 3600s for 24-hour window', () => {
      expect(bucketSizeForWindow(86400)).toBe(3600);
    });

    it('returns 21600s for windows longer than 1 day', () => {
      expect(bucketSizeForWindow(7 * 86400)).toBe(21600);
    });
  });

  // ── fillTimeBuckets ─────────────────────────────────────────────────────────

  describe('fillTimeBuckets', () => {
    it('returns empty array for empty input', () => {
      const result = fillTimeBuckets([], 3600, 300);
      expect(result).toHaveLength(0);
    });

    it('fills gaps between sparse buckets', () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const bucketSize = 300;
      // Produce two buckets far apart — the fill should bridge the gap
      const startBucket = Math.floor((nowSec - 3600) / bucketSize) * bucketSize;
      const endBucket = Math.floor(nowSec / bucketSize) * bucketSize;

      const sparse: TimeBucket[] = [
        { t: startBucket, count: 5 },
        { t: endBucket, count: 3 },
      ];

      const filled = fillTimeBuckets(sparse, 3600, bucketSize);
      expect(filled.length).toBeGreaterThan(2); // gaps were filled
      // Original counts preserved
      const found5 = filled.find((b) => b.t === startBucket);
      const found3 = filled.find((b) => b.t === endBucket);
      expect(found5?.count).toBe(5);
      expect(found3?.count).toBe(3);
    });

    it('inserts 0-count buckets for missing timestamps', () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const bucketSize = 3600;
      const startBucket = Math.floor((nowSec - 86400) / bucketSize) * bucketSize;
      const sparse: TimeBucket[] = [{ t: startBucket, count: 10 }];

      const filled = fillTimeBuckets(sparse, 86400, bucketSize);
      // Expect multiple zero-count buckets after the first
      const zeros = filled.filter((b) => b.count === 0);
      expect(zeros.length).toBeGreaterThan(0);
    });
  });

  // ── fmtCount ────────────────────────────────────────────────────────────────

  describe('fmtCount', () => {
    it('returns plain string for small numbers', () => {
      expect(fmtCount(0)).toBe('0');
      expect(fmtCount(999)).toBe('999');
    });

    it('formats thousands with K suffix', () => {
      expect(fmtCount(1000)).toBe('1.0 K');
      expect(fmtCount(1500)).toBe('1.5 K');
    });

    it('formats millions with M suffix', () => {
      expect(fmtCount(1_000_000)).toBe('1.0 M');
      expect(fmtCount(2_500_000)).toBe('2.5 M');
    });
  });
});
