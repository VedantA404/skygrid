'use client';

/**
 * settings.tsx — App-wide user preferences for SKYGRID.
 *
 * Persisted to localStorage under 'skygrid:settings:v1' as a versioned
 * envelope: { version: 1, settings: SkygridSettings }.
 * (Same convention as zoneStorage's 'skygrid:zones:v1'.)
 *
 * SSR-safe: the provider renders with DEFAULT_SETTINGS first and hydrates
 * from localStorage in an effect, so server and first client render match.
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

export interface SkygridSettings {
  /** Display altitudes in metres and speeds in km/h instead of ft/kt. */
  metricUnits: boolean;
  /** Use the dark basemap style for the airspace map. */
  darkMap: boolean;
  /** Show callsign labels on map markers by default. */
  showLabels: boolean;
  /** Show aircraft on the ground on the map by default. */
  showGroundTraffic: boolean;
}

export const DEFAULT_SETTINGS: SkygridSettings = {
  metricUnits: false,
  darkMap: true,
  showLabels: true,
  showGroundTraffic: true,
};

export const SETTINGS_STORAGE_KEY = 'skygrid:settings:v1';
const SCHEMA_VERSION = 1 as const;

interface SettingsEnvelope {
  version: typeof SCHEMA_VERSION;
  settings: Partial<SkygridSettings>;
}

/**
 * Parse a raw localStorage value into a complete settings object.
 * Unknown keys are ignored, non-boolean values fall back to defaults,
 * and malformed input returns DEFAULT_SETTINGS. Never throws.
 */
export function parseSettings(raw: string | null): SkygridSettings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_SETTINGS };
    }
    const envelope = parsed as Partial<SettingsEnvelope>;
    if (envelope.version !== SCHEMA_VERSION) return { ...DEFAULT_SETTINGS };
    const stored = envelope.settings;
    if (typeof stored !== 'object' || stored === null) {
      return { ...DEFAULT_SETTINGS };
    }
    const pick = (key: keyof SkygridSettings): boolean =>
      typeof stored[key] === 'boolean' ? (stored[key] as boolean) : DEFAULT_SETTINGS[key];
    return {
      metricUnits: pick('metricUnits'),
      darkMap: pick('darkMap'),
      showLabels: pick('showLabels'),
      showGroundTraffic: pick('showGroundTraffic'),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Load settings from localStorage. Returns defaults on the server. */
export function loadSettings(): SkygridSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    return parseSettings(window.localStorage.getItem(SETTINGS_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Persist settings to localStorage. No-op on the server. */
export function saveSettings(settings: SkygridSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const envelope: SettingsEnvelope = { version: SCHEMA_VERSION, settings };
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Storage full or blocked (private mode) — settings just won't persist.
  }
}

export interface SettingsContextValue {
  settings: SkygridSettings;
  updateSettings: (patch: Partial<SkygridSettings>) => void;
  resetSettings: () => void;
}

/**
 * Default context value (no provider mounted): defaults with no-op setters.
 * This keeps components that read settings renderable in isolation
 * (e.g. unit tests) without crashing; the real provider is mounted in
 * the root layout.
 */
const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_SETTINGS,
  updateSettings: () => {},
  resetSettings: () => {},
});

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<SkygridSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Hydrate from localStorage after mount (SSR-safe).
  useEffect(() => {
    setSettings(loadSettings());
  }, []);

  // Keep tabs in sync when settings change in another tab.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === SETTINGS_STORAGE_KEY) {
        setSettings(parseSettings(e.newValue));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const updateSettings = useCallback((patch: Partial<SkygridSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }, []);

  const resetSettings = useCallback(() => {
    const next = { ...DEFAULT_SETTINGS };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({ settings, updateSettings, resetSettings }),
    [settings, updateSettings, resetSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  return useContext(SettingsContext);
}
