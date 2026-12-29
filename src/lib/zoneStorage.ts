'use client';

/**
 * zoneStorage.ts — Versioned localStorage CRUD for monitoring zones.
 *
 * Storage key: 'skygrid:zones:v1'
 * Envelope: { version: 1, zones: MonitoringZone[] }
 */

import type { MonitoringZone, ZoneStorageEnvelope } from '@/types/analytics';

const STORAGE_KEY = 'skygrid:zones:v1';
const SCHEMA_VERSION = 1 as const;

// ── Read ────────────────────────────────────────────────────────────────────

export function loadZones(): MonitoringZone[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!isEnvelope(parsed)) return [];
    return parsed.zones;
  } catch {
    return [];
  }
}

function isEnvelope(v: unknown): v is ZoneStorageEnvelope {
  if (typeof v !== 'object' || v === null) return false;
  const obj = v as Record<string, unknown>;
  if (obj['version'] !== SCHEMA_VERSION) return false;
  if (!Array.isArray(obj['zones'])) return false;
  return true;
}

// ── Write ───────────────────────────────────────────────────────────────────

export function saveZones(zones: MonitoringZone[]): void {
  if (typeof window === 'undefined') return;
  const envelope: ZoneStorageEnvelope = { version: SCHEMA_VERSION, zones };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
}

// ── CRUD operations ─────────────────────────────────────────────────────────

export function createZone(
  partial: Omit<MonitoringZone, 'id' | 'enabled' | 'createdAt'>,
): MonitoringZone {
  const zone: MonitoringZone = {
    id: crypto.randomUUID(),
    enabled: true,
    createdAt: Date.now(),
    ...partial,
  };
  const zones = loadZones();
  zones.push(zone);
  saveZones(zones);
  return zone;
}

export function updateZone(id: string, patch: Partial<MonitoringZone>): MonitoringZone | null {
  const zones = loadZones();
  const idx = zones.findIndex((z) => z.id === id);
  if (idx === -1) return null;
  const updated = { ...zones[idx]!, ...patch, id };
  zones[idx] = updated;
  saveZones(zones);
  return updated;
}

export function deleteZone(id: string): boolean {
  const zones = loadZones();
  const filtered = zones.filter((z) => z.id !== id);
  if (filtered.length === zones.length) return false;
  saveZones(filtered);
  return true;
}

export function toggleZone(id: string): MonitoringZone | null {
  const zones = loadZones();
  const zone = zones.find((z) => z.id === id);
  if (!zone) return null;
  return updateZone(id, { enabled: !zone.enabled });
}

// ── Geometry ─────────────────────────────────────────────────────────────────

/**
 * Returns true if a (lat, lon) point is strictly inside the zone bounds.
 */
export function isPointInZone(
  lat: number,
  lon: number,
  zone: MonitoringZone,
): boolean {
  return (
    lat >= zone.south &&
    lat <= zone.north &&
    lon >= zone.west &&
    lon <= zone.east
  );
}
