// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  parseSettings,
  loadSettings,
  saveSettings,
} from '@/lib/settings';
import {
  formatAltitude,
  formatAltitudeWithType,
  formatSpeed,
  formatVr,
} from '@/lib/units';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

// ── parseSettings ────────────────────────────────────────────────────────────

describe('parseSettings', () => {
  it('returns defaults for null input', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('returns defaults for malformed JSON', () => {
    expect(parseSettings('not valid json {{{{')).toEqual(DEFAULT_SETTINGS);
  });

  it('returns defaults for wrong schema version', () => {
    const raw = JSON.stringify({ version: 2, settings: { metricUnits: true } });
    expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it('merges stored values over defaults', () => {
    const raw = JSON.stringify({
      version: 1,
      settings: { metricUnits: true, darkMap: false },
    });
    expect(parseSettings(raw)).toEqual({
      metricUnits: true,
      darkMap: false,
      showLabels: true,
      showGroundTraffic: true,
    });
  });

  it('ignores non-boolean values and unknown keys', () => {
    const raw = JSON.stringify({
      version: 1,
      settings: { metricUnits: 'yes', showLabels: false, somethingElse: 42 },
    });
    expect(parseSettings(raw)).toEqual({
      ...DEFAULT_SETTINGS,
      showLabels: false,
    });
  });
});

// ── loadSettings / saveSettings ──────────────────────────────────────────────

describe('settings persistence', () => {
  it('returns defaults when storage is empty', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips saved settings through localStorage', () => {
    const custom = {
      metricUnits: true,
      darkMap: false,
      showLabels: false,
      showGroundTraffic: false,
    };
    saveSettings(custom);
    expect(localStorage.getItem(SETTINGS_STORAGE_KEY)).toContain('"version":1');
    expect(loadSettings()).toEqual(custom);
  });
});

// ── Metric formatting (imperial defaults must stay backward compatible) ─────

describe('unit formatting', () => {
  it('keeps imperial formatting by default', () => {
    expect(formatAltitude(35000)).toBe('35,000 ft');
    expect(formatSpeed(450)).toBe('450 kt');
    expect(formatVr(1200)).toBe('+1,200 fpm');
    expect(formatAltitudeWithType(10000, 'GEO')).toBe('10,000 ft (GPS)');
  });

  it('formats metric altitude in metres', () => {
    expect(formatAltitude(35000, true)).toBe('10,668 m');
    expect(formatAltitudeWithType(10000, 'GEO', true)).toBe('3,048 m (GPS)');
    expect(formatAltitudeWithType(10000, 'BARO', true)).toBe('3,048 m');
  });

  it('formats metric speed in km/h', () => {
    expect(formatSpeed(450, true)).toBe('833 km/h');
  });

  it('formats metric vertical rate in m/s', () => {
    expect(formatVr(1969, true)).toBe('+10 m/s');
    expect(formatVr(-984, true)).toBe('-5 m/s');
  });

  it('still renders an em dash for missing values in both systems', () => {
    expect(formatAltitude(null, true)).toBe('—');
    expect(formatSpeed(null, true)).toBe('—');
    expect(formatVr(null, true)).toBe('—');
  });
});
