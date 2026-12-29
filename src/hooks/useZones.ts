'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import type { MonitoringZone } from '@/types/analytics';
import {
  loadZones,
  saveZones,
  createZone,
  updateZone,
  deleteZone,
  toggleZone,
} from '@/lib/zoneStorage';
import {
  fetchZonesApi,
  syncZonesApi,
  createZoneApi,
  updateZoneApi,
  deleteZoneApi,
} from '@/lib/api';

const SYNC_FLAG_KEY = 'skygrid:zones:synced:v1';

export interface UseZonesReturn {
  zones: MonitoringZone[];
  isSyncing: boolean;
  syncError: string | null;
  addZone: (partial: Omit<MonitoringZone, 'id' | 'enabled' | 'createdAt'>) => MonitoringZone;
  removeZone: (id: string) => void;
  toggle: (id: string) => void;
  renameZone: (id: string, name: string) => void;
}

export function useZones(): UseZonesReturn {
  const [zones, setZones] = useState<MonitoringZone[]>(() => loadZones());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const didSyncRef = useRef(false);

  // Sync existing localStorage zones to backend SQLite on mount, then treat backend as canonical
  useEffect(() => {
    if (didSyncRef.current) return;
    didSyncRef.current = true;

    const controller = new AbortController();

    async function reconcile() {
      const localZones = loadZones();
      const alreadyMigrated =
        typeof window !== 'undefined' && localStorage.getItem(SYNC_FLAG_KEY) === 'true';

      setIsSyncing(true);
      setSyncError(null);

      try {
        if (!alreadyMigrated && localZones.length > 0) {
          const res = await syncZonesApi(localZones, controller.signal);
          if (controller.signal.aborted) return;
          if (res.status === 'success' && Array.isArray(res.data)) {
            saveZones(res.data);
            setZones(res.data);
            localStorage.setItem(SYNC_FLAG_KEY, 'true');
          }
        } else {
          const res = await fetchZonesApi(controller.signal);
          if (controller.signal.aborted) return;
          if (res.status === 'success' && Array.isArray(res.data)) {
            saveZones(res.data);
            setZones(res.data);
            localStorage.setItem(SYNC_FLAG_KEY, 'true');
          }
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        // Backend offline or unavailable: keep localStorage zones safely intact
        setSyncError(err instanceof Error ? err.message : 'Unable to sync zones with backend');
      } finally {
        if (!controller.signal.aborted) setIsSyncing(false);
      }
    }

    reconcile();
    return () => controller.abort();
  }, []);

  // Keep state in sync if another tab changes localStorage
  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key === 'skygrid:zones:v1') {
        setZones(loadZones());
      }
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const addZone = useCallback(
    (partial: Omit<MonitoringZone, 'id' | 'enabled' | 'createdAt'>) => {
      const zone = createZone(partial);
      setZones(loadZones());
      createZoneApi(zone).catch((err: unknown) => {
        if (typeof window !== 'undefined') localStorage.removeItem(SYNC_FLAG_KEY);
        setSyncError(err instanceof Error ? err.message : 'Failed to save zone to backend');
      });
      return zone;
    },
    [],
  );

  const removeZone = useCallback((id: string) => {
    deleteZone(id);
    setZones(loadZones());
    deleteZoneApi(id).catch((err: unknown) => {
      setSyncError(err instanceof Error ? err.message : 'Failed to delete zone on backend');
    });
  }, []);

  const toggle = useCallback((id: string) => {
    const updated = toggleZone(id);
    setZones(loadZones());
    if (updated) {
      updateZoneApi(id, { enabled: updated.enabled }).catch((err: unknown) => {
        if (typeof window !== 'undefined') localStorage.removeItem(SYNC_FLAG_KEY);
        setSyncError(err instanceof Error ? err.message : 'Failed to update zone on backend');
      });
    }
  }, []);

  const renameZone = useCallback((id: string, name: string) => {
    const updated = updateZone(id, { name });
    setZones(loadZones());
    if (updated) {
      updateZoneApi(id, { name: updated.name }).catch((err: unknown) => {
        if (typeof window !== 'undefined') localStorage.removeItem(SYNC_FLAG_KEY);
        setSyncError(err instanceof Error ? err.message : 'Failed to rename zone on backend');
      });
    }
  }, []);

  return { zones, isSyncing, syncError, addZone, removeZone, toggle, renameZone };
}
