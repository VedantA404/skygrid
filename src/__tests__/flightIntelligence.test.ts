import { describe, it, expect } from 'vitest';
import {
  haversineDistanceNm,
  calculateTrackedDistance,
  classifyFlightBehavior,
  computeFlightIntelligence,
  formatTrackedDuration,
} from '@/lib/flightIntelligence';
import type { AircraftHistoryPoint } from '@/types/aircraft';

describe('flightIntelligence module', () => {
  describe('haversineDistanceNm', () => {
    it('calculates zero distance for identical coordinates', () => {
      const d = haversineDistanceNm(19.076, 72.8777, 19.076, 72.8777);
      expect(d).toBe(0);
    });

    it('calculates accurate distance between known city coordinates (Mumbai to Pune)', () => {
      // Mumbai: 19.0760, 72.8777 | Pune: 18.5204, 73.8567
      // Great circle distance is ~120.15 km ≈ 64.88 Nautical Miles
      const d = haversineDistanceNm(19.076, 72.8777, 18.5204, 73.8567);
      expect(d).toBeGreaterThan(64.0);
      expect(d).toBeLessThan(65.5);
    });


    it('returns NaN for null, undefined, or non-finite coordinates', () => {
      expect(Number.isNaN(haversineDistanceNm(null, 72.8, 19.0, 72.9))).toBe(true);
      expect(Number.isNaN(haversineDistanceNm(19.0, undefined, 19.0, 72.9))).toBe(true);
      expect(Number.isNaN(haversineDistanceNm(NaN, 72.8, 19.0, 72.9))).toBe(true);
      expect(Number.isNaN(haversineDistanceNm(19.0, Infinity, 19.0, 72.9))).toBe(true);
    });

    it('returns NaN for out-of-bounds latitude or longitude', () => {
      expect(Number.isNaN(haversineDistanceNm(95, 72.8, 19.0, 72.9))).toBe(true);
      expect(Number.isNaN(haversineDistanceNm(19.0, 190, 19.0, 72.9))).toBe(true);
    });
  });

  describe('calculateTrackedDistance', () => {
    it('returns null and 0 segments for fewer than 2 points', () => {
      const res = calculateTrackedDistance([]);
      expect(res.distanceNm).toBeNull();
      expect(res.validSegments).toBe(0);

      const res1 = calculateTrackedDistance([
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.8,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
      ]);
      expect(res1.distanceNm).toBeNull();
      expect(res1.validSegments).toBe(0);
    });

    it('sums distance across multiple valid continuous segments', () => {
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1060, // 60s later (< 300s)
          recordedAt: 1060000,
          latitude: 19.0,
          longitude: 72.1,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1120, // 60s later (< 300s)
          recordedAt: 1120000,
          latitude: 19.0,
          longitude: 72.2,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
      ];

      const res = calculateTrackedDistance(points);
      expect(res.validSegments).toBe(2);
      expect(res.excludedGapSegments).toBe(0);
      expect(res.distanceNm).toBeGreaterThan(11);
      expect(res.distanceNm).toBeLessThan(12);
    });

    it('excludes segments where elapsed time gap exceeds maxSegmentGapSec (300s)', () => {
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1500, // 500s later (> 300s gap!)
          recordedAt: 1500000,
          latitude: 19.0,
          longitude: 73.0,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1560, // 60s later (< 300s)
          recordedAt: 1560000,
          latitude: 19.0,
          longitude: 73.1,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
      ];

      const res = calculateTrackedDistance(points, 300);
      expect(res.validSegments).toBe(1);
      expect(res.excludedGapSegments).toBe(1);
      // Only the segment from 73.0 to 73.1 is counted (~5.7 NM), not the 72.0 -> 73.0 gap
      expect(res.distanceNm).toBeLessThan(10);
    });

    it('skips invalid coordinates and does not bridge across corrupted points', () => {
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1060,
          recordedAt: 1060000,
          latitude: NaN,
          longitude: null as any,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1120,
          recordedAt: 1120000,
          latitude: 19.0,
          longitude: 72.1,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 90,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
      ];

      const res = calculateTrackedDistance(points);
      expect(res.invalidCoordinatePoints).toBe(1);
      // Broken segment means 0 continuous pairs
      expect(res.validSegments).toBe(0);
      expect(res.distanceNm).toBeNull();
    });
  });

  describe('classifyFlightBehavior', () => {
    it('classifies On ground when explicitly reported on ground', () => {
      const pt: AircraftHistoryPoint = {
        timestamp: 1000,
        recordedAt: 1000000,
        latitude: 19.0,
        longitude: 72.0,
        altitude: 0,
        barometricAltitude: 0,
        geometricAltitude: null,
        altitudeType: 'BARO',
        heading: 0,
        velocity: 0,
        verticalRate: 0,
        onGround: true,
        callsign: 'GND1',
        originCountry: 'India',
      };

      const res = classifyFlightBehavior([pt]);
      expect(res.behavior).toBe('On ground');
      expect(res.basis).toContain('Reported on ground');
    });

    it('classifies Climbing when observed vertical rate exceeds +300 fpm', () => {
      // 3.0 m/s * 196.85 ≈ 590 fpm (> 300 fpm)
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 3000,
          barometricAltitude: 3000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 150,
          verticalRate: 3.0,
          onGround: false,
          callsign: 'CLM1',
          originCountry: 'India',
        },
        {
          timestamp: 1060,
          recordedAt: 1060000,
          latitude: 19.05,
          longitude: 72.0,
          altitude: 3180,
          barometricAltitude: 3180,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 150,
          verticalRate: 3.0,
          onGround: false,
          callsign: 'CLM1',
          originCountry: 'India',
        },
      ];

      const res = classifyFlightBehavior(points);
      expect(res.behavior).toBe('Climbing');
      expect(res.basis).toContain('observed vertical rate');
    });

    it('classifies Descending when observed vertical rate is below -300 fpm', () => {
      // -2.5 m/s * 196.85 ≈ -492 fpm (< -300 fpm)
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 5000,
          barometricAltitude: 5000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 180,
          verticalRate: -2.5,
          onGround: false,
          callsign: 'DSC1',
          originCountry: 'India',
        },
        {
          timestamp: 1060,
          recordedAt: 1060000,
          latitude: 19.05,
          longitude: 72.0,
          altitude: 4850,
          barometricAltitude: 4850,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 180,
          verticalRate: -2.5,
          onGround: false,
          callsign: 'DSC1',
          originCountry: 'India',
        },
      ];

      const res = classifyFlightBehavior(points);
      expect(res.behavior).toBe('Descending');
      expect(res.basis).toContain('observed vertical rate');
    });

    it('classifies Level flight when vertical rate is within ±300 fpm', () => {
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 10000,
          barometricAltitude: 10000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 240,
          verticalRate: 0.2, // ~39 fpm
          onGround: false,
          callsign: 'LVL1',
          originCountry: 'India',
        },
        {
          timestamp: 1060,
          recordedAt: 1060000,
          latitude: 19.05,
          longitude: 72.0,
          altitude: 10010,
          barometricAltitude: 10010,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 240,
          verticalRate: 0.1,
          onGround: false,
          callsign: 'LVL1',
          originCountry: 'India',
        },
      ];

      const res = classifyFlightBehavior(points);
      expect(res.behavior).toBe('Level flight');
      expect(res.basis).toContain('observed vertical rate');
    });

    it('estimates rate from altitude history when observed vertical rate is null', () => {
      // Climb 100m (~328 ft) in 40s -> ~492 fpm (> 300 fpm)
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 3000, // 3000m
          barometricAltitude: 3000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 150,
          verticalRate: null, // missing observed rate
          onGround: false,
          callsign: 'EST1',
          originCountry: 'India',
        },
        {
          timestamp: 1040, // 40s span (>= 30s)
          recordedAt: 1040000,
          latitude: 19.05,
          longitude: 72.0,
          altitude: 3100, // +100m
          barometricAltitude: 3100,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 150,
          verticalRate: null,
          onGround: false,
          callsign: 'EST1',
          originCountry: 'India',
        },
      ];

      const res = classifyFlightBehavior(points);
      expect(res.behavior).toBe('Climbing');
      expect(res.basis).toContain('Estimated from altitude history');
    });

    it('returns Insufficient data when observations are sparse or time interval is < 30s without vertical rate', () => {
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 3000,
          barometricAltitude: 3000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 150,
          verticalRate: null,
          onGround: false,
          callsign: 'SHRT1',
          originCountry: 'India',
        },
        {
          timestamp: 1010, // only 10s span (< 30s)
          recordedAt: 1010000,
          latitude: 19.01,
          longitude: 72.0,
          altitude: 3005,
          barometricAltitude: 3005,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 150,
          verticalRate: null,
          onGround: false,
          callsign: 'SHRT1',
          originCountry: 'India',
        },
      ];

      const res = classifyFlightBehavior(points);
      expect(res.behavior).toBe('Insufficient data');
      expect(res.basis).toContain('Time interval too short');
    });
  });

  describe('computeFlightIntelligence', () => {
    it('handles empty history gracefully', () => {
      const res = computeFlightIntelligence([]);
      expect(res.usableObservationsCount).toBe(0);
      expect(res.approxTrackedDistanceNm).toBeNull();
      expect(res.minAltitudeFt).toBeNull();
      expect(res.maxAltitudeFt).toBeNull();
      expect(res.altitudeChangeFt).toBeNull();
      expect(res.avgSpeedKnots).toBeNull();
      expect(res.maxSpeedKnots).toBeNull();
      expect(res.trackedDurationSec).toBeNull();
      expect(res.behavior).toBe('Insufficient data');
    });

    it('computes accurate duration, altitude min/max/change, and speed metrics', () => {
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1700000000,
          recordedAt: 1700000000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 3048, // 10,000 ft
          barometricAltitude: 3048,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 45,
          velocity: 200, // ~389 kt
          verticalRate: 2.0,
          onGround: false,
          callsign: 'AIC101',
          originCountry: 'India',
        },
        {
          timestamp: 1700000120, // 2 minutes later
          recordedAt: 1700000120000,
          latitude: 19.1,
          longitude: 72.1,
          altitude: 3658, // 12,000 ft
          barometricAltitude: 3658,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 45,
          velocity: 220, // ~428 kt
          verticalRate: 5.0,
          onGround: false,
          callsign: 'AIC101',
          originCountry: 'India',
        },
      ];

      const res = computeFlightIntelligence(points);
      expect(res.usableObservationsCount).toBe(2);
      expect(res.trackedDurationSec).toBe(120);
      expect(res.minAltitudeFt).toBe(10000);
      expect(res.maxAltitudeFt).toBe(12001);
      expect(res.altitudeChangeFt).toBe(2001);

      expect(res.avgSpeedKnots).toBeGreaterThan(400);
      expect(res.maxSpeedKnots).toBeGreaterThan(420);
      expect(res.validSegmentsCount).toBe(1);
      expect(res.behavior).toBe('Climbing');
      expect(res.altitudeSource).toBe('BARO');
    });

    it('deduplicates identical timestamps and sorts out-of-order points', () => {
      const points: AircraftHistoryPoint[] = [
        {
          timestamp: 1060, // out of order
          recordedAt: 1060000,
          latitude: 19.1,
          longitude: 72.1,
          altitude: 2000,
          barometricAltitude: 2000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1000,
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
        {
          timestamp: 1000, // duplicate timestamp!
          recordedAt: 1000000,
          latitude: 19.0,
          longitude: 72.0,
          altitude: 1000,
          barometricAltitude: 1000,
          geometricAltitude: null,
          altitudeType: 'BARO',
          heading: 0,
          velocity: 100,
          verticalRate: 0,
          onGround: false,
          callsign: 'T1',
          originCountry: 'India',
        },
      ];

      const res = computeFlightIntelligence(points);
      expect(res.usableObservationsCount).toBe(2);
      expect(res.trackedDurationSec).toBe(60);
      expect(res.altitudeChangeFt).toBeGreaterThan(0);
    });
  });

  describe('formatTrackedDuration', () => {
    it('formats seconds, minutes, and hours properly', () => {
      expect(formatTrackedDuration(null)).toBe('—');
      expect(formatTrackedDuration(45)).toBe('45s');
      expect(formatTrackedDuration(120)).toBe('2 min');
      expect(formatTrackedDuration(150)).toBe('2m 30s');
      expect(formatTrackedDuration(3600)).toBe('1h');
      expect(formatTrackedDuration(5400)).toBe('1h 30m');
    });
  });
});
