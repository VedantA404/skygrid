import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { normalizeOpenskyState, fetchAircraftData, clearCache, getCache } from '../opensky';

// ---------------------------------------------------------------------------
// normalizeOpenskyState
// ---------------------------------------------------------------------------

describe('normalizeOpenskyState', () => {
  it('normalizes a valid OpenSky state vector', () => {
    const raw = [
      'aa1001',       // icao24
      'AIC101  ',     // callsign (trailing spaces)
      'India',        // origin_country
      1700000000,     // time_position
      1700000000,     // last_contact
      72.8777,        // longitude
      19.076,         // latitude
      10000,          // baro_altitude
      false,          // on_ground
      200.5,          // velocity
      45.5,           // true_track
      2.5,            // vertical_rate
      [0],            // sensors
      10100,          // geo_altitude
      '1234',         // squawk
      false,          // spi
      0,              // position_source
    ];

    const result = normalizeOpenskyState(raw);

    expect(result).not.toBeNull();
    expect(result?.icao24).toBe('aa1001');
    expect(result?.callsign).toBe('AIC101');
    expect(result?.originCountry).toBe('India');
    expect(result?.longitude).toBe(72.8777);
    expect(result?.latitude).toBe(19.076);
    expect(result?.barometricAltitude).toBe(10000);
    expect(result?.geometricAltitude).toBe(10100);
    expect(result?.onGround).toBe(false);
    expect(result?.velocity).toBe(200.5);
    expect(result?.heading).toBe(45.5);
    expect(result?.verticalRate).toBe(2.5);
    expect(result?.lastContact).toBe(1700000000);
    expect(result?.isDemo).toBe(false);
  });

  it('returns null if coordinates are missing', () => {
    const raw = [
      'aa1001', 'AIC101', 'India', 1700000000, 1700000000,
      null, null, // missing coords
      10000, false, 200.5, 45.5, 2.5, [0], 10100, '1234', false, 0,
    ];
    expect(normalizeOpenskyState(raw)).toBeNull();
  });

  it('returns null if only longitude is missing', () => {
    const raw = [
      'aa1001', 'AIC101', 'India', 1700000000, 1700000000,
      null, 19.076,
      10000, false, 200.5, 45.5, 2.5, [0], 10100, '1234', false, 0,
    ];
    expect(normalizeOpenskyState(raw)).toBeNull();
  });

  it('returns null if only latitude is missing', () => {
    const raw = [
      'aa1001', 'AIC101', 'India', 1700000000, 1700000000,
      72.8777, null,
      10000, false, 200.5, 45.5, 2.5, [0], 10100, '1234', false, 0,
    ];
    expect(normalizeOpenskyState(raw)).toBeNull();
  });

  it('handles null callsigns gracefully', () => {
    const raw = [
      'aa1001', null, 'India', 1700000000, 1700000000,
      72.8777, 19.076,
      10000, false, 200.5, 45.5, 2.5, [0], 10100, '1234', false, 0,
    ];
    const result = normalizeOpenskyState(raw);
    expect(result?.callsign).toBeNull();
  });

  it('handles whitespace-only callsigns as null', () => {
    const raw = [
      'aa1001', '   ', 'India', 1700000000, 1700000000,
      72.8777, 19.076,
      10000, false, 200.5, 45.5, 2.5, [0], 10100, '1234', false, 0,
    ];
    const result = normalizeOpenskyState(raw);
    expect(result?.callsign).toBeNull();
  });

  it('returns null if icao24 is missing or not a string', () => {
    expect(normalizeOpenskyState([null, 'CS', 'US', 0, 0, 72, 19, 100, false, 100, 45, 0, [], 100, '1234', false, 0])).toBeNull();
    expect(normalizeOpenskyState([123, 'CS', 'US', 0, 0, 72, 19, 100, false, 100, 45, 0, [], 100, '1234', false, 0])).toBeNull();
  });

  it('never sets isDemo=true on a live record', () => {
    const raw = [
      'aa1001', 'AIC101', 'India', 1700000000, 1700000000,
      72.8777, 19.076,
      10000, false, 200.5, 45.5, 2.5, [0], 10100, '1234', false, 0,
    ];
    const result = normalizeOpenskyState(raw);
    expect(result?.isDemo).toBe(false);
  });

  it('handles null optional numeric fields gracefully', () => {
    const raw = [
      'aa1001', null, 'India', null, null,
      72.8777, 19.076,
      null, false, null, null, null, null, null, null, false, 0,
    ];
    const result = normalizeOpenskyState(raw);
    expect(result).not.toBeNull();
    expect(result?.barometricAltitude).toBeNull();
    expect(result?.velocity).toBeNull();
    expect(result?.heading).toBeNull();
    expect(result?.verticalRate).toBeNull();
    expect(result?.geometricAltitude).toBeNull();
    // lastContact falls back to current time when null
    expect(typeof result?.lastContact).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// fetchAircraftData — caching and upstream-failure behaviour
// ---------------------------------------------------------------------------

describe('fetchAircraftData', () => {
  beforeEach(() => {
    clearCache();
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns live data and populates cache on successful fetch', async () => {
    const mockStates = [
      ['aa1001', 'AIC101', 'India', 1700000000, 1700000000, 72.8777, 19.076, 10000, false, 200, 45, 2, [], 10100, '1234', false, 0],
    ];

    const mockAxios = await import('axios');
    vi.spyOn(mockAxios.default, 'get').mockResolvedValueOnce({
      data: { states: mockStates, time: Math.floor(Date.now() / 1000) },
    });

    const result = await fetchAircraftData();

    expect(result.source).toBe('live');
    expect(result.cacheAgeMs).toBe(0);
    expect(result.data).toHaveLength(1);
    expect(result.data[0].icao24).toBe('aa1001');
    expect(result.data[0].isDemo).toBe(false);
  });

  it('returns cached data on second call within TTL without hitting upstream', async () => {
    const mockStates = [
      ['aa2001', 'IGO422', 'India', 1700000000, 1700000000, 73.1, 19.3, 7620, false, 198, 270, -5, [], 7680, '5678', false, 0],
    ];

    const mockAxios = await import('axios');
    const getSpy = vi.spyOn(mockAxios.default, 'get').mockResolvedValue({
      data: { states: mockStates, time: Math.floor(Date.now() / 1000) },
    });

    // First call populates cache
    await fetchAircraftData();
    // Second call should use cache
    const result = await fetchAircraftData();

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(result.source).toBe('cached');
    expect(result.data).toHaveLength(1);
  });

  it('serves stale cache when upstream request fails after successful populate', async () => {
    // We need fine-grained control over the cache timestamp, so we'll
    // manually exercise the module: first populate cache, then mutate
    // its timestamp to simulate TTL expiry, then mock a failure.

    const mockStates = [
      ['aa3001', 'UAE024', 'UAE', 1700000000, 1700000000, 72.5, 19.4, 12192, false, 252, 90, 0, [], 12240, '9999', false, 0],
    ];

    const mockAxios = await import('axios');

    // Step 1: Populate cache with a successful response
    vi.spyOn(mockAxios.default, 'get').mockResolvedValueOnce({
      data: { states: mockStates, time: 0 },
    });
    await fetchAircraftData();

    // Step 2: Force TTL expiry on the in-memory cache
    const entry = getCache();
    expect(entry).not.toBeNull();
    if (entry) {
      (entry as any).fetchedAt = Date.now() - 300_000; // 300s > any TTL
    }

    // Step 3: Mock upstream failure that looks like an Axios error
    const axiosError = new Error('Network Error') as any;
    axiosError.isAxiosError = true;
    axiosError.response = undefined;
    vi.spyOn(mockAxios.default, 'get').mockRejectedValueOnce(axiosError);
    vi.spyOn(mockAxios.default, 'isAxiosError').mockImplementation((e) => !!(e as any)?.isAxiosError);

    // Step 4: Expect cached data to be returned
    const result = await fetchAircraftData();
    expect(result.source).toBe('cached');
    expect(result.data.length).toBeGreaterThan(0);
  });

  it('throws when upstream fails and cache is empty', async () => {
    const mockAxios = await import('axios');
    const axiosError = Object.assign(new Error('Network Error'), {
      isAxiosError: true,
      response: undefined,
    });
    vi.spyOn(mockAxios.default, 'get').mockRejectedValueOnce(axiosError);
    vi.spyOn(mockAxios.default, 'isAxiosError').mockReturnValue(true);

    await expect(fetchAircraftData()).rejects.toThrow('OpenSky API error');
  });

  it('handles HTTP 429 with Retry-After header and activates backoff window', async () => {
    const mockStates = [
      ['aa4001', 'AIC401', 'India', 1700000000, 1700000000, 72.8, 19.1, 8000, false, 210, 180, 0, [], 8100, '3333', false, 0],
    ];

    const mockAxios = await import('axios');
    // First call succeeds and populates cache
    vi.spyOn(mockAxios.default, 'get').mockResolvedValueOnce({
      data: { states: mockStates, time: 1700000000 },
    });
    await fetchAircraftData();

    // Expire cache
    const entry = getCache();
    if (entry) (entry as any).fetchedAt = Date.now() - 300_000;

    // Second call triggers 429 with Retry-After: 90
    const err429 = Object.assign(new Error('Too Many Requests'), {
      isAxiosError: true,
      response: {
        status: 429,
        headers: { 'retry-after': '90' },
      },
    });
    const getSpy = vi.spyOn(mockAxios.default, 'get').mockRejectedValueOnce(err429);
    vi.spyOn(mockAxios.default, 'isAxiosError').mockReturnValue(true);

    const result = await fetchAircraftData();
    expect(result.source).toBe('cached');
    expect(result.upstreamStatus).toBe('rate_limited');
    expect(result.rateLimited).toBe(true);
    expect(result.retryAfterMs).toBeGreaterThan(80_000);

    // Third call while backoff is active: MUST NOT invoke axios at all
    getSpy.mockClear();
    const resultDuringBackoff = await fetchAircraftData();
    expect(getSpy).not.toHaveBeenCalled();
    expect(resultDuringBackoff.source).toBe('cached');
    expect(resultDuringBackoff.rateLimited).toBe(true);
  });

  it('preserves semantic observation timestamp on cache hits without resetting fetchedAt', async () => {
    const mockStates = [
      ['aa5001', 'SEJ101', 'India', 1700000000, 1700000000, 72.9, 19.2, 5000, false, 180, 90, 0, [], 5100, '4444', false, 0],
    ];

    const mockAxios = await import('axios');
    vi.spyOn(mockAxios.default, 'get').mockResolvedValueOnce({
      data: { states: mockStates, time: 1699999990 },
    });

    const liveResult = await fetchAircraftData();
    expect(liveResult.source).toBe('live');
    expect(liveResult.upstreamTimestamp).toBe(1699999990 * 1000);
    const initialFetchedAt = liveResult.fetchedAt;

    // Cache hit
    const cachedResult = await fetchAircraftData();
    expect(cachedResult.source).toBe('cached');
    expect(cachedResult.upstreamTimestamp).toBe(1699999990 * 1000);
    expect(cachedResult.fetchedAt).toBe(initialFetchedAt);
  });

  it('handles empty states array from API', async () => {
    const mockAxios = await import('axios');
    vi.spyOn(mockAxios.default, 'get').mockResolvedValueOnce({
      data: { states: [], time: 0 },
    });

    const result = await fetchAircraftData();
    expect(result.source).toBe('live');
    expect(result.data).toHaveLength(0);
  });

  it('handles null states from API (empty airspace response)', async () => {
    const mockAxios = await import('axios');
    vi.spyOn(mockAxios.default, 'get').mockResolvedValueOnce({
      data: { states: null, time: 0 },
    });

    const result = await fetchAircraftData();
    expect(result.data).toHaveLength(0);
  });

  it('filters out states with invalid coordinates', async () => {
    const mockAxios = await import('axios');
    vi.spyOn(mockAxios.default, 'get').mockResolvedValueOnce({
      data: {
        states: [
          ['aa1001', 'AIC101', 'India', 0, 0, null, null, 10000, false, 200, 45, 2, [], 10100, '1234', false, 0], // no coords
          ['aa1002', 'IGO422', 'India', 0, 0, 73.1, 19.3, 7620, false, 198, 270, -5, [], 7680, '5678', false, 0], // valid
        ],
        time: 0,
      },
    });

    const result = await fetchAircraftData();
    expect(result.data).toHaveLength(1);
    expect(result.data[0].icao24).toBe('aa1002');
  });
});
