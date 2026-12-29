// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  EMPTY_TRACKER,
  evaluateWatchlist,
  type WatchedSnapshot,
  type WatchTrackerState,
} from '@/lib/watchlistEvents';
import {
  DEFAULT_NOTIFICATION_PREFS,
  WATCHLIST_MAX_ENTRIES,
  loadWatchlist,
  parseNotificationPrefs,
  parseNotifications,
  parseWatchlist,
  saveWatchlist,
} from '@/lib/watchlistStorage';
import type { MonitoringZone } from '@/types/analytics';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

// ── Storage parsing ──────────────────────────────────────────────────────────

describe('parseWatchlist', () => {
  it('returns empty for null and malformed input', () => {
    expect(parseWatchlist(null)).toEqual([]);
    expect(parseWatchlist('not json {{{')).toEqual([]);
    expect(parseWatchlist(JSON.stringify({ version: 2, entries: [] }))).toEqual([]);
  });

  it('normalises ICAO case, dedupes, and drops invalid entries', () => {
    const raw = JSON.stringify({
      version: 1,
      entries: [
        { icao24: 'abc123', callsign: 'BAW123', addedAt: 1000 },
        { icao24: 'ABC123', callsign: 'DUPE', addedAt: 2000 },
        { icao24: '', callsign: 'BAD', addedAt: 3000 },
        { callsign: 'NOICAO', addedAt: 4000 },
        { icao24: 'def456', addedAt: 'soon' },
      ],
    });
    expect(parseWatchlist(raw)).toEqual([
      { icao24: 'ABC123', callsign: 'BAW123', addedAt: 1000 },
      { icao24: 'DEF456', callsign: 'DEF456', addedAt: 0 },
    ]);
  });

  it('caps entries at the maximum', () => {
    const entries = Array.from({ length: WATCHLIST_MAX_ENTRIES + 10 }, (_, i) => ({
      icao24: `A${String(i).padStart(5, '0')}`,
      callsign: `CS${i}`,
      addedAt: i,
    }));
    const parsed = parseWatchlist(JSON.stringify({ version: 1, entries }));
    expect(parsed).toHaveLength(WATCHLIST_MAX_ENTRIES);
  });

  it('round-trips through localStorage', () => {
    const entries = [{ icao24: 'ABC123', callsign: 'BAW123', addedAt: 1234 }];
    saveWatchlist(entries);
    expect(loadWatchlist()).toEqual(entries);
  });
});

describe('parseNotifications / parseNotificationPrefs', () => {
  it('drops malformed notifications and keeps valid ones', () => {
    const raw = JSON.stringify({
      version: 1,
      notifications: [
        {
          id: '1',
          type: 'takeoff',
          icao24: 'abc123',
          callsign: 'BAW123',
          message: 'BAW123 has taken off',
          createdAt: 5000,
          read: false,
        },
        { id: '2', type: 'exploded', icao24: 'ABC123', message: 'x', createdAt: 1 },
        { id: '3', type: 'lost', message: 'missing icao', createdAt: 2 },
      ],
    });
    const parsed = parseNotifications(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ icao24: 'ABC123', type: 'takeoff', read: false });
  });

  it('falls back to default prefs and merges stored values', () => {
    expect(parseNotificationPrefs(null)).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(
      parseNotificationPrefs(
        JSON.stringify({ version: 1, prefs: { browserNotifications: true } }),
      ),
    ).toEqual({ browserNotifications: true, toastsEnabled: true });
    expect(
      parseNotificationPrefs(
        JSON.stringify({ version: 1, prefs: { toastsEnabled: 'yes' } }),
      ),
    ).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });
});

// ── Event engine ─────────────────────────────────────────────────────────────

const WATCHED = [{ icao24: 'ABC123', callsign: 'BAW123' }];

function snapshot(overrides: Partial<WatchedSnapshot> = {}): WatchedSnapshot {
  return {
    icao24: 'ABC123',
    callsign: 'BAW123',
    onGround: false,
    altitudeFt: 10_000,
    latitude: 51.47,
    longitude: -0.45,
    ...overrides,
  };
}

function evaluate(
  state: WatchTrackerState,
  aircraft: WatchedSnapshot[],
  now: number,
  zones: MonitoringZone[] = [],
  isDemo = false,
) {
  return evaluateWatchlist(state, {
    watched: WATCHED,
    aircraft,
    zones,
    now,
    isDemo,
  });
}

describe('evaluateWatchlist', () => {
  it('baselines the first sighting silently', () => {
    const { events, state } = evaluate(EMPTY_TRACKER, [snapshot()], 1_000);
    expect(events).toEqual([]);
    expect(state.present['ABC123']).toBeDefined();
  });

  it('fires takeoff and landing on ground-state edges only', () => {
    let result = evaluate(EMPTY_TRACKER, [snapshot({ onGround: true })], 1_000);
    result = evaluate(result.state, [snapshot({ onGround: false })], 20_000);
    expect(result.events.map((e) => e.type)).toEqual(['takeoff']);

    // Still airborne next poll — no repeat.
    result = evaluate(result.state, [snapshot({ onGround: false })], 40_000);
    expect(result.events).toEqual([]);

    result = evaluate(result.state, [snapshot({ onGround: true })], 200_000);
    expect(result.events.map((e) => e.type)).toEqual(['landing']);
  });

  it('requires two absent polls before lost contact, then fires appeared on return', () => {
    let result = evaluate(EMPTY_TRACKER, [snapshot()], 1_000);

    result = evaluate(result.state, [], 20_000);
    expect(result.events).toEqual([]); // grace poll

    result = evaluate(result.state, [], 40_000);
    expect(result.events.map((e) => e.type)).toEqual(['lost']);

    // Still absent — quiet.
    result = evaluate(result.state, [], 60_000);
    expect(result.events).toEqual([]);

    result = evaluate(result.state, [snapshot()], 80_000);
    expect(result.events.map((e) => e.type)).toEqual(['appeared']);
  });

  it('does not fire lost/appeared when absence is within the grace window', () => {
    let result = evaluate(EMPTY_TRACKER, [snapshot()], 1_000);
    result = evaluate(result.state, [], 20_000);
    result = evaluate(result.state, [snapshot()], 40_000);
    expect(result.events).toEqual([]);
  });

  it('fires zone enter and exit for enabled bounding-box zones', () => {
    const zone: MonitoringZone = {
      id: 'z1',
      name: 'Heathrow',
      south: 51.4,
      west: -0.6,
      north: 51.55,
      east: -0.3,
      enabled: true,
      createdAt: 0,
    };
    // Baseline outside the zone.
    let result = evaluate(
      EMPTY_TRACKER,
      [snapshot({ latitude: 52.0, longitude: -0.45 })],
      1_000,
      [zone],
    );
    expect(result.events).toEqual([]);

    result = evaluate(result.state, [snapshot()], 20_000, [zone]);
    expect(result.events.map((e) => e.type)).toEqual(['zone-enter']);
    expect(result.events[0]?.zoneName).toBe('Heathrow');

    result = evaluate(
      result.state,
      [snapshot({ latitude: 52.0, longitude: -0.45 })],
      200_000,
      [zone],
    );
    expect(result.events.map((e) => e.type)).toEqual(['zone-exit']);
  });

  it('fires altitude events at 5,000 ft from baseline with cooldown', () => {
    let result = evaluate(EMPTY_TRACKER, [snapshot({ altitudeFt: 10_000 })], 1_000);

    result = evaluate(result.state, [snapshot({ altitudeFt: 14_000 })], 20_000);
    expect(result.events).toEqual([]); // below threshold

    result = evaluate(result.state, [snapshot({ altitudeFt: 16_000 })], 40_000);
    expect(result.events.map((e) => e.type)).toEqual(['altitude']);
    expect(result.events[0]?.message).toContain('climbed to 16,000 ft');

    // Another 5,000 ft within the 5-minute cooldown — suppressed, and
    // the baseline does not move, so it can fire once cooldown expires.
    result = evaluate(result.state, [snapshot({ altitudeFt: 21_500 })], 60_000);
    expect(result.events).toEqual([]);

    result = evaluate(result.state, [snapshot({ altitudeFt: 21_500 })], 400_000);
    expect(result.events.map((e) => e.type)).toEqual(['altitude']);
  });

  it('never fires or mutates state for demo data', () => {
    const baseline = evaluate(EMPTY_TRACKER, [snapshot({ onGround: true })], 1_000);
    const demo = evaluate(
      baseline.state,
      [snapshot({ onGround: false })],
      20_000,
      [],
      true,
    );
    expect(demo.events).toEqual([]);
    expect(demo.state).toBe(baseline.state);
  });

  it('ignores aircraft that are not watched', () => {
    const { events } = evaluate(
      EMPTY_TRACKER,
      [snapshot({ icao24: 'ZZZ999', callsign: 'OTHER1' })],
      1_000,
    );
    expect(events).toEqual([]);
  });
});
