/**
 * watchlistStorage.ts — Versioned localStorage persistence for the
 * watchlist, notification history, and notification preferences.
 *
 * Keys (same convention as settings/zones):
 * - 'skygrid:watchlist:v1'           { version: 1, entries: WatchEntry[] }
 * - 'skygrid:notifications:v1'       { version: 1, notifications: WatchNotification[] }
 * - 'skygrid:notification-prefs:v1'  { version: 1, prefs: NotificationPrefs }
 *
 * All parsers are defensive: malformed or wrong-version data falls back
 * to empty/defaults and never throws.
 */

import type { WatchEventType } from './watchlistEvents';

export interface WatchEntry {
  /** ICAO 24-bit address, uppercase. */
  icao24: string;
  /** Callsign snapshot from when the aircraft was pinned. */
  callsign: string;
  /** Epoch ms when pinned. */
  addedAt: number;
  /** Optional free-text label. */
  note?: string;
}

export interface WatchNotification {
  id: string;
  type: WatchEventType;
  icao24: string;
  callsign: string;
  message: string;
  createdAt: number;
  read: boolean;
}

export interface NotificationPrefs {
  /** Also send OS/browser notifications (requires permission grant). */
  browserNotifications: boolean;
  /** Show in-app toasts for new events. */
  toastsEnabled: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  browserNotifications: false,
  toastsEnabled: true,
};

export const WATCHLIST_STORAGE_KEY = 'skygrid:watchlist:v1';
export const NOTIFICATIONS_STORAGE_KEY = 'skygrid:notifications:v1';
export const NOTIFICATION_PREFS_STORAGE_KEY = 'skygrid:notification-prefs:v1';
const SCHEMA_VERSION = 1 as const;

/** Maximum pinned aircraft. */
export const WATCHLIST_MAX_ENTRIES = 50;
/** Maximum retained notifications (newest kept). */
export const NOTIFICATIONS_MAX = 100;

function parseEnvelope(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const obj = parsed as Record<string, unknown>;
    if (obj['version'] !== SCHEMA_VERSION) return null;
    return obj;
  } catch {
    return null;
  }
}

// ── Watchlist entries ────────────────────────────────────────────────────────

export function parseWatchlist(raw: string | null): WatchEntry[] {
  const envelope = parseEnvelope(raw);
  if (!envelope || !Array.isArray(envelope['entries'])) return [];
  const seen = new Set<string>();
  const entries: WatchEntry[] = [];
  for (const item of envelope['entries']) {
    if (typeof item !== 'object' || item === null) continue;
    const e = item as Record<string, unknown>;
    if (typeof e['icao24'] !== 'string' || e['icao24'].trim() === '') continue;
    const icao24 = e['icao24'].trim().toUpperCase();
    if (seen.has(icao24)) continue;
    seen.add(icao24);
    entries.push({
      icao24,
      callsign: typeof e['callsign'] === 'string' && e['callsign'] ? e['callsign'] : icao24,
      addedAt: typeof e['addedAt'] === 'number' ? e['addedAt'] : 0,
      ...(typeof e['note'] === 'string' && e['note'] ? { note: e['note'] } : {}),
    });
    if (entries.length >= WATCHLIST_MAX_ENTRIES) break;
  }
  return entries;
}

export function loadWatchlist(): WatchEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    return parseWatchlist(window.localStorage.getItem(WATCHLIST_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveWatchlist(entries: WatchEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      WATCHLIST_STORAGE_KEY,
      JSON.stringify({ version: SCHEMA_VERSION, entries: entries.slice(0, WATCHLIST_MAX_ENTRIES) }),
    );
  } catch {
    // Storage full/blocked — watchlist just won't persist.
  }
}

// ── Notification history ─────────────────────────────────────────────────────

const EVENT_TYPES: WatchEventType[] = [
  'appeared',
  'lost',
  'takeoff',
  'landing',
  'zone-enter',
  'zone-exit',
  'altitude',
];

export function parseNotifications(raw: string | null): WatchNotification[] {
  const envelope = parseEnvelope(raw);
  if (!envelope || !Array.isArray(envelope['notifications'])) return [];
  const notifications: WatchNotification[] = [];
  for (const item of envelope['notifications']) {
    if (typeof item !== 'object' || item === null) continue;
    const n = item as Record<string, unknown>;
    if (
      typeof n['id'] !== 'string' ||
      typeof n['icao24'] !== 'string' ||
      typeof n['message'] !== 'string' ||
      typeof n['createdAt'] !== 'number' ||
      !EVENT_TYPES.includes(n['type'] as WatchEventType)
    ) {
      continue;
    }
    notifications.push({
      id: n['id'],
      type: n['type'] as WatchEventType,
      icao24: n['icao24'].toUpperCase(),
      callsign: typeof n['callsign'] === 'string' ? n['callsign'] : n['icao24'].toUpperCase(),
      message: n['message'],
      createdAt: n['createdAt'],
      read: n['read'] === true,
    });
    if (notifications.length >= NOTIFICATIONS_MAX) break;
  }
  return notifications;
}

export function loadNotifications(): WatchNotification[] {
  if (typeof window === 'undefined') return [];
  try {
    return parseNotifications(window.localStorage.getItem(NOTIFICATIONS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveNotifications(notifications: WatchNotification[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      NOTIFICATIONS_STORAGE_KEY,
      JSON.stringify({
        version: SCHEMA_VERSION,
        notifications: notifications.slice(0, NOTIFICATIONS_MAX),
      }),
    );
  } catch {
    // Storage full/blocked — history just won't persist.
  }
}

// ── Notification preferences ─────────────────────────────────────────────────

export function parseNotificationPrefs(raw: string | null): NotificationPrefs {
  const envelope = parseEnvelope(raw);
  const prefs = envelope?.['prefs'];
  if (typeof prefs !== 'object' || prefs === null) {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
  const p = prefs as Record<string, unknown>;
  return {
    browserNotifications:
      typeof p['browserNotifications'] === 'boolean'
        ? p['browserNotifications']
        : DEFAULT_NOTIFICATION_PREFS.browserNotifications,
    toastsEnabled:
      typeof p['toastsEnabled'] === 'boolean'
        ? p['toastsEnabled']
        : DEFAULT_NOTIFICATION_PREFS.toastsEnabled,
  };
}

export function loadNotificationPrefs(): NotificationPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    return parseNotificationPrefs(
      window.localStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY),
    );
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      NOTIFICATION_PREFS_STORAGE_KEY,
      JSON.stringify({ version: SCHEMA_VERSION, prefs }),
    );
  } catch {
    // Storage full/blocked — prefs just won't persist.
  }
}
