'use client';

/**
 * watchlist.tsx — Watchlist + notifications provider for SKYGRID.
 *
 * Frontend-only: entries, notification history, and prefs persist in
 * localStorage (see watchlistStorage.ts) and sync across tabs. The
 * provider runs its own aircraft poll (backend responses are cached, so
 * this does not add upstream OpenSky load) and feeds each new snapshot
 * through the pure transition engine in watchlistEvents.ts. Events
 * become persisted notifications, in-app toasts, and — only if the user
 * explicitly opted in and granted permission — browser notifications.
 *
 * Notifications fire on transitions observed while the app is open.
 * There is no background push when the tab is closed.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAircraftData } from '@/hooks/useAircraftData';
import { normalizeAircraft } from '@/lib/normalize';
import { loadZones } from '@/lib/zoneStorage';
import type { AircraftDisplay, AppMode } from '@/types/aircraft';
import {
  EMPTY_TRACKER,
  evaluateWatchlist,
  type WatchTrackerState,
} from './watchlistEvents';
import {
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATIONS_MAX,
  NOTIFICATIONS_STORAGE_KEY,
  NOTIFICATION_PREFS_STORAGE_KEY,
  WATCHLIST_MAX_ENTRIES,
  WATCHLIST_STORAGE_KEY,
  loadNotificationPrefs,
  loadNotifications,
  loadWatchlist,
  parseNotificationPrefs,
  parseNotifications,
  parseWatchlist,
  saveNotificationPrefs,
  saveNotifications,
  saveWatchlist,
  type NotificationPrefs,
  type WatchEntry,
  type WatchNotification,
} from './watchlistStorage';

export type { WatchEntry, WatchNotification, NotificationPrefs };

export interface WatchlistContextValue {
  entries: WatchEntry[];
  /** False until localStorage hydration completes (SSR-safe first render). */
  hydrated: boolean;
  isWatched: (icao24: string) => boolean;
  /**
   * Pin/unpin an aircraft. Returns false when the watchlist is full
   * (WATCHLIST_MAX_ENTRIES) and the aircraft could not be added.
   */
  toggleWatch: (aircraft: { icao24: string; callsign: string }) => boolean;
  removeWatch: (icao24: string) => void;
  notifications: WatchNotification[];
  unreadCount: number;
  markAllRead: () => void;
  clearNotifications: () => void;
  prefs: NotificationPrefs;
  /**
   * Enable/disable browser notifications. Enabling requests permission
   * (must be called from a user gesture); resolves to the resulting
   * enabled state — false if permission was denied/unavailable.
   */
  setBrowserNotifications: (enabled: boolean) => Promise<boolean>;
  setToastsEnabled: (enabled: boolean) => void;
  /** Toasts currently on screen (subset of notifications). */
  toasts: WatchNotification[];
  dismissToast: (id: string) => void;
  /** Latest feed snapshot, normalised for display (shared poll). */
  liveAircraft: AircraftDisplay[];
  connectionState: AppMode;
  isDemo: boolean;
  lastUpdated: Date | null;
}

const WatchlistContext = createContext<WatchlistContextValue>({
  entries: [],
  hydrated: false,
  isWatched: () => false,
  toggleWatch: () => false,
  removeWatch: () => {},
  notifications: [],
  unreadCount: 0,
  markAllRead: () => {},
  clearNotifications: () => {},
  prefs: DEFAULT_NOTIFICATION_PREFS,
  setBrowserNotifications: async () => false,
  setToastsEnabled: () => {},
  toasts: [],
  dismissToast: () => {},
  liveAircraft: [],
  connectionState: 'DISCONNECTED',
  isDemo: false,
  lastUpdated: null,
});

const MAX_TOASTS = 4;
/** Cross-tab dedupe window: same aircraft+type within this is one event. */
const DEDUPE_WINDOW_MS = 60_000;

export function WatchlistProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<WatchEntry[]>([]);
  const [notifications, setNotifications] = useState<WatchNotification[]>([]);
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [toasts, setToasts] = useState<WatchNotification[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const trackerRef = useRef<WatchTrackerState>(EMPTY_TRACKER);
  const lastEvaluatedAtRef = useRef<number | null>(null);

  const { aircraft, connectionState, isDemo, isLoading, lastUpdated } =
    useAircraftData();

  const liveAircraft = useMemo(
    () => aircraft.map(normalizeAircraft),
    [aircraft],
  );

  // Hydrate from localStorage after mount (SSR-safe).
  useEffect(() => {
    setEntries(loadWatchlist());
    setNotifications(loadNotifications());
    setPrefs(loadNotificationPrefs());
    setHydrated(true);
  }, []);

  // Keep tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === WATCHLIST_STORAGE_KEY) {
        setEntries(parseWatchlist(e.newValue));
      } else if (e.key === NOTIFICATIONS_STORAGE_KEY) {
        setNotifications(parseNotifications(e.newValue));
      } else if (e.key === NOTIFICATION_PREFS_STORAGE_KEY) {
        setPrefs(parseNotificationPrefs(e.newValue));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const isWatched = useCallback(
    (icao24: string) =>
      entriesRef.current.some((e) => e.icao24 === icao24.toUpperCase()),
    [],
  );

  const toggleWatch = useCallback(
    (aircraftToPin: { icao24: string; callsign: string }): boolean => {
      const icao24 = aircraftToPin.icao24.toUpperCase();
      const current = entriesRef.current;
      if (current.some((e) => e.icao24 === icao24)) {
        const next = current.filter((e) => e.icao24 !== icao24);
        entriesRef.current = next;
        setEntries(next);
        saveWatchlist(next);
        return true;
      }
      if (current.length >= WATCHLIST_MAX_ENTRIES) return false;
      const next = [
        ...current,
        {
          icao24,
          callsign: aircraftToPin.callsign || icao24,
          addedAt: Date.now(),
        },
      ];
      entriesRef.current = next;
      setEntries(next);
      saveWatchlist(next);
      return true;
    },
    [],
  );

  const removeWatch = useCallback((icao24: string) => {
    const next = entriesRef.current.filter(
      (e) => e.icao24 !== icao24.toUpperCase(),
    );
    entriesRef.current = next;
    setEntries(next);
    saveWatchlist(next);
  }, []);

  const markAllRead = useCallback(() => {
    if (!notificationsRef.current.some((n) => !n.read)) return;
    const next = notificationsRef.current.map((n) => ({ ...n, read: true }));
    notificationsRef.current = next;
    setNotifications(next);
    saveNotifications(next);
  }, []);

  const clearNotifications = useCallback(() => {
    notificationsRef.current = [];
    setNotifications([]);
    setToasts([]);
    saveNotifications([]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const updatePrefs = useCallback((patch: Partial<NotificationPrefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    setPrefs(next);
    saveNotificationPrefs(next);
    return next;
  }, []);

  const setBrowserNotifications = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      if (!enabled) {
        updatePrefs({ browserNotifications: false });
        return false;
      }
      if (typeof window === 'undefined' || !('Notification' in window)) {
        return false;
      }
      try {
        const permission =
          Notification.permission === 'granted'
            ? 'granted'
            : await Notification.requestPermission();
        if (permission !== 'granted') {
          updatePrefs({ browserNotifications: false });
          return false;
        }
      } catch {
        return false;
      }
      updatePrefs({ browserNotifications: true });
      return true;
    },
    [updatePrefs],
  );

  const setToastsEnabled = useCallback(
    (enabled: boolean) => {
      updatePrefs({ toastsEnabled: enabled });
      if (!enabled) setToasts([]);
    },
    [updatePrefs],
  );

  // Feed each new poll snapshot through the transition engine.
  useEffect(() => {
    if (!hydrated || isLoading || !lastUpdated) return;
    const pollAt = lastUpdated.getTime();
    if (lastEvaluatedAtRef.current === pollAt) return;
    lastEvaluatedAtRef.current = pollAt;

    const watched = entriesRef.current;
    if (watched.length === 0) {
      trackerRef.current = EMPTY_TRACKER;
      return;
    }

    const { events, state } = evaluateWatchlist(trackerRef.current, {
      watched,
      aircraft: liveAircraft,
      zones: loadZones(),
      now: pollAt,
      isDemo,
    });
    trackerRef.current = state;
    if (events.length === 0) return;

    const existing = notificationsRef.current;
    const fresh: WatchNotification[] = [];
    for (const event of events) {
      // Dedupe against history (also covers the same event firing in
      // another open tab a moment earlier).
      const duplicate = [...fresh, ...existing].some(
        (n) =>
          n.icao24 === event.icao24 &&
          n.type === event.type &&
          Math.abs(n.createdAt - event.createdAt) < DEDUPE_WINDOW_MS,
      );
      if (duplicate) continue;
      fresh.push({
        id: `${event.icao24}-${event.type}-${event.createdAt}`,
        type: event.type,
        icao24: event.icao24,
        callsign: event.callsign,
        message: event.message,
        createdAt: event.createdAt,
        read: false,
      });
    }
    if (fresh.length === 0) return;

    const next = [...fresh, ...existing].slice(0, NOTIFICATIONS_MAX);
    notificationsRef.current = next;
    setNotifications(next);
    saveNotifications(next);

    if (prefsRef.current.toastsEnabled) {
      setToasts((current) => [...fresh, ...current].slice(0, MAX_TOASTS));
    }
    if (
      prefsRef.current.browserNotifications &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      for (const n of fresh) {
        try {
          new Notification('SKYGRID watchlist', { body: n.message, tag: n.id });
        } catch {
          // Browser notification failed — in-app history already recorded it.
        }
      }
    }
  }, [hydrated, isLoading, lastUpdated, liveAircraft, isDemo]);

  const value = useMemo<WatchlistContextValue>(
    () => ({
      entries,
      hydrated,
      isWatched,
      toggleWatch,
      removeWatch,
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
      markAllRead,
      clearNotifications,
      prefs,
      setBrowserNotifications,
      setToastsEnabled,
      toasts,
      dismissToast,
      liveAircraft,
      connectionState,
      isDemo,
      lastUpdated,
    }),
    [
      entries,
      hydrated,
      isWatched,
      toggleWatch,
      removeWatch,
      notifications,
      markAllRead,
      clearNotifications,
      prefs,
      setBrowserNotifications,
      setToastsEnabled,
      toasts,
      dismissToast,
      liveAircraft,
      connectionState,
      isDemo,
      lastUpdated,
    ],
  );

  return (
    <WatchlistContext.Provider value={value}>{children}</WatchlistContext.Provider>
  );
}

export function useWatchlist(): WatchlistContextValue {
  return useContext(WatchlistContext);
}
