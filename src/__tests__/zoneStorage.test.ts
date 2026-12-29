// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  loadZones,
  createZone,
  updateZone,
  deleteZone,
  toggleZone,
  isPointInZone,
} from '@/lib/zoneStorage';
import type { MonitoringZone } from '@/types/analytics';

// Use jsdom's real localStorage (cleared before each test).
// Stub crypto.randomUUID for deterministic UUIDs.

beforeEach(() => {
  localStorage.clear();
  let counter = 0;
  vi.stubGlobal('crypto', {
    randomUUID: vi.fn().mockImplementation(() => `test-uuid-${counter++}`),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

// ── loadZones ────────────────────────────────────────────────────────────────

describe('loadZones', () => {
  it('returns empty array when storage is empty', () => {
    expect(loadZones()).toEqual([]);
  });

  it('returns empty array for malformed JSON', () => {
    localStorage.setItem('skygrid:zones:v1', 'not valid json {{{{');
    expect(loadZones()).toEqual([]);
  });

  it('returns empty array for wrong schema version', () => {
    localStorage.setItem('skygrid:zones:v1', JSON.stringify({ version: 2, zones: [] }));
    expect(loadZones()).toEqual([]);
  });

  it('returns empty array if zones is not an array', () => {
    localStorage.setItem('skygrid:zones:v1', JSON.stringify({ version: 1, zones: 'wrong' }));
    expect(loadZones()).toEqual([]);
  });

  it('returns saved zones correctly', () => {
    const zone: MonitoringZone = {
      id: 'test-id',
      name: 'Mumbai TMA',
      south: 18.0,
      west: 72.0,
      north: 20.0,
      east: 74.0,
      enabled: true,
      createdAt: 1700000000000,
    };
    localStorage.setItem('skygrid:zones:v1', JSON.stringify({ version: 1, zones: [zone] }));
    const result = loadZones();
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(zone);
  });
});

// ── createZone ───────────────────────────────────────────────────────────────

describe('createZone', () => {
  it('creates a zone with enabled=true and a generated id', () => {
    const zone = createZone({ name: 'Test', south: 0, west: 0, north: 1, east: 1 });
    expect(zone.enabled).toBe(true);
    expect(zone.id).toBeTruthy();
    expect(zone.name).toBe('Test');
  });

  it('persists the zone to localStorage', () => {
    createZone({ name: 'Z1', south: 0, west: 0, north: 1, east: 1 });
    const zones = loadZones();
    expect(zones).toHaveLength(1);
    expect(zones[0]?.name).toBe('Z1');
  });

  it('appends to existing zones', () => {
    createZone({ name: 'Z1', south: 0, west: 0, north: 1, east: 1 });
    createZone({ name: 'Z2', south: 2, west: 2, north: 3, east: 3 });
    expect(loadZones()).toHaveLength(2);
  });
});

// ── updateZone ───────────────────────────────────────────────────────────────

describe('updateZone', () => {
  it('updates fields of an existing zone', () => {
    const zone = createZone({ name: 'Old', south: 0, west: 0, north: 1, east: 1 });
    const updated = updateZone(zone.id, { name: 'New' });
    expect(updated?.name).toBe('New');
    expect(loadZones()[0]?.name).toBe('New');
  });

  it('returns null for non-existent id', () => {
    expect(updateZone('missing-id', { name: 'x' })).toBeNull();
  });
});

// ── deleteZone ───────────────────────────────────────────────────────────────

describe('deleteZone', () => {
  it('removes the zone from storage', () => {
    const zone = createZone({ name: 'ToDelete', south: 0, west: 0, north: 1, east: 1 });
    expect(deleteZone(zone.id)).toBe(true);
    expect(loadZones()).toHaveLength(0);
  });

  it('returns false for non-existent id', () => {
    expect(deleteZone('not-there')).toBe(false);
  });

  it('does not remove other zones', () => {
    const z1 = createZone({ name: 'Z1', south: 0, west: 0, north: 1, east: 1 });
    const z2 = createZone({ name: 'Z2', south: 2, west: 2, north: 3, east: 3 });
    deleteZone(z1.id);
    const remaining = loadZones();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe(z2.id);
  });
});

// ── toggleZone ───────────────────────────────────────────────────────────────

describe('toggleZone', () => {
  it('toggles enabled status from true to false', () => {
    const zone = createZone({ name: 'T', south: 0, west: 0, north: 1, east: 1 });
    expect(zone.enabled).toBe(true);
    const toggled = toggleZone(zone.id);
    expect(toggled?.enabled).toBe(false);
  });

  it('toggles enabled status from false to true', () => {
    const zone = createZone({ name: 'T', south: 0, west: 0, north: 1, east: 1 });
    toggleZone(zone.id); // → false
    const toggled = toggleZone(zone.id); // → true
    expect(toggled?.enabled).toBe(true);
  });

  it('returns null for non-existent id', () => {
    expect(toggleZone('missing')).toBeNull();
  });
});

// ── isPointInZone ─────────────────────────────────────────────────────────────

describe('isPointInZone', () => {
  const zone: MonitoringZone = {
    id: 'z1',
    name: 'Mumbai',
    south: 18.5,
    west: 72.0,
    north: 20.0,
    east: 73.5,
    enabled: true,
    createdAt: 0,
  };

  it('returns true for a point inside the zone', () => {
    expect(isPointInZone(19.0, 72.8, zone)).toBe(true);
  });

  it('returns true at boundary (inclusive)', () => {
    expect(isPointInZone(18.5, 72.0, zone)).toBe(true); // south-west corner
    expect(isPointInZone(20.0, 73.5, zone)).toBe(true); // north-east corner
  });

  it('returns false for latitude south of zone', () => {
    expect(isPointInZone(18.0, 72.5, zone)).toBe(false);
  });

  it('returns false for latitude north of zone', () => {
    expect(isPointInZone(21.0, 72.5, zone)).toBe(false);
  });

  it('returns false for longitude west of zone', () => {
    expect(isPointInZone(19.0, 71.9, zone)).toBe(false);
  });

  it('returns false for longitude east of zone', () => {
    expect(isPointInZone(19.0, 74.0, zone)).toBe(false);
  });
});
