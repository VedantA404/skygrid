import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchAircraft, fetchAircraftHistory, checkHealth, getApiBaseUrl, ApiAircraftResponse } from '@/lib/api';

describe('api module', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  describe('getApiBaseUrl', () => {
    it('defaults to http://localhost:3001 when env variable is not set', () => {
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
      expect(getApiBaseUrl()).toBe('http://localhost:3001');
    });

    it('uses NEXT_PUBLIC_API_BASE_URL when provided', () => {
      process.env.NEXT_PUBLIC_API_BASE_URL = 'http://api.skygrid.internal:8080/';
      expect(getApiBaseUrl()).toBe('http://api.skygrid.internal:8080/');
    });
  });

  describe('fetchAircraft', () => {
    it('parses successful live response format correctly', async () => {
      const mockResponse: ApiAircraftResponse = {
        status: 'success',
        source: 'live',
        cacheAgeMs: 0,
        count: 2,
        data: [
          {
            icao24: '800b12',
            callsign: 'AIC683',
            originCountry: 'India',
            longitude: 72.877,
            latitude: 19.076,
            barometricAltitude: 10668,
            geometricAltitude: 10900,
            onGround: false,
            velocity: 240,
            heading: 180,
            verticalRate: 0,
            lastContact: 1700000000,
            isDemo: false,
          },
        ],
        timestamp: 1700000000000,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockResponse,
      } as Response);

      const result = await fetchAircraft();
      expect(result.status).toBe('success');
      expect(result.source).toBe('live');
      expect(result.data).toHaveLength(1);
      expect(result.data![0]?.callsign).toBe('AIC683');
      expect(result.data![0]?.isDemo).toBe(false);
    });

    it('parses cached response format with cacheAgeMs', async () => {
      const mockResponse: ApiAircraftResponse = {
        status: 'success',
        source: 'cached',
        cacheAgeMs: 15000,
        count: 1,
        data: [],
        timestamp: 1700000000000,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockResponse,
      } as Response);

      const result = await fetchAircraft();
      expect(result.status).toBe('success');
      expect(result.source).toBe('cached');
      expect(result.cacheAgeMs).toBe(15000);
    });

    it('parses upstreamStatus, rateLimited, retryAfterMs, and semantic timestamps', async () => {
      const mockResponse: ApiAircraftResponse = {
        status: 'success',
        source: 'cached',
        cacheAgeMs: 120000,
        upstreamStatus: 'rate_limited',
        rateLimited: true,
        retryAfterMs: 60000,
        fetchedAt: 1700000000000,
        upstreamTimestamp: 1699999990000,
        count: 0,
        data: [],
        timestamp: 1700000120000,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockResponse,
      } as Response);

      const result = await fetchAircraft();
      expect(result.upstreamStatus).toBe('rate_limited');
      expect(result.rateLimited).toBe(true);
      expect(result.retryAfterMs).toBe(60000);
      expect(result.fetchedAt).toBe(1700000000000);
      expect(result.upstreamTimestamp).toBe(1699999990000);
    });

    it('throws error message when HTTP response is not ok', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ status: 'error', message: 'OpenSky API rate limit exceeded' }),
      } as Response);

      await expect(fetchAircraft()).rejects.toThrow('OpenSky API rate limit exceeded');
    });
  });

  describe('checkHealth', () => {
    it('returns true when health endpoint responds ok', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: 'ok' }),
      } as Response);

      const isOk = await checkHealth();
      expect(isOk).toBe(true);
    });

    it('returns false when health endpoint fails or errors', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

      const isOk = await checkHealth();
      expect(isOk).toBe(false);
    });
  });

  describe('fetchAircraftHistory', () => {
    it('fetches history points for a given icao24', async () => {
      const mockHistory = {
        status: 'success',
        icao24: 'aa1001',
        count: 2,
        windowSeconds: 3600,
        data: [
          {
            timestamp: 1700000000,
            recordedAt: 1700000005000,
            latitude: 19.076,
            longitude: 72.877,
            altitude: 10000,
            altitudeType: 'BARO',
            heading: 45,
            velocity: 200,
            verticalRate: 0,
            onGround: false,
            callsign: 'AIC101',
            originCountry: 'India',
          },
          {
            timestamp: 1700000060,
            recordedAt: 1700000065000,
            latitude: 19.10,
            longitude: 72.90,
            altitude: 10200,
            altitudeType: 'BARO',
            heading: 50,
            velocity: 210,
            verticalRate: 3,
            onGround: false,
            callsign: 'AIC101',
            originCountry: 'India',
          },
        ],
        timestamp: 1700000070000,
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockHistory,
      } as Response);

      const result = await fetchAircraftHistory('aa1001', 3600);
      expect(result.status).toBe('success');
      expect(result.icao24).toBe('aa1001');
      expect(result.count).toBe(2);
      expect(result.data).toHaveLength(2);
      expect(result.data![0]?.latitude).toBe(19.076);
      expect(global.fetch).toHaveBeenCalledWith(
        'http://localhost:3001/api/aircraft/aa1001/history?window=3600',
        expect.anything()
      );
    });

    it('handles error response when history fetch fails', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ status: 'error', message: 'Database connection failed' }),
      } as Response);

      await expect(fetchAircraftHistory('aa1001')).rejects.toThrow('Database connection failed');
    });
  });
});

