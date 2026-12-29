/**
 * watchlistEvents.ts — Pure transition engine for watchlist notifications.
 *
 * Given the previous tracker state and the latest aircraft snapshot, it
 * returns edge-triggered events (takeoff, landing, zone entry/exit, …)
 * plus the next tracker state. No React, no storage, no timers — the
 * WatchlistProvider feeds it one evaluation per data poll.
 *
 * Anti-spam rules:
 * - First-ever sighting of a watched aircraft is a silent baseline
 *   (no "appeared" event) so pinning an aircraft already in the feed,
 *   or starting the app, never fires a burst of notifications.
 * - "Lost contact" requires ABSENT_POLLS_BEFORE_LOST consecutive absent
 *   polls, so a single flickery poll does not alarm. A return after a
 *   lost-contact event fires "appeared"; a return within the grace
 *   window fires nothing.
 * - Every event type has a per-aircraft cooldown (per zone for zone
 *   events) so boundary flapping cannot spam.
 * - Demo data never generates events and never mutates the tracker, so
 *   a backend outage falling back to simulated traffic cannot produce
 *   false transitions when real data returns.
 */

import type { MonitoringZone } from '@/types/analytics';
import { isPointInZone } from './zoneStorage';

export type WatchEventType =
  | 'appeared'
  | 'lost'
  | 'takeoff'
  | 'landing'
  | 'zone-enter'
  | 'zone-exit'
  | 'altitude';

export interface WatchEvent {
  type: WatchEventType;
  icao24: string;
  callsign: string;
  message: string;
  /** Zone name for zone-enter / zone-exit events. */
  zoneName?: string;
  createdAt: number;
}

/** Minimal aircraft shape the engine needs (subset of AircraftDisplay). */
export interface WatchedSnapshot {
  icao24: string;
  callsign: string;
  onGround: boolean;
  altitudeFt: number | null;
  latitude: number | null;
  longitude: number | null;
}

interface PresentRecord {
  callsign: string;
  onGround: boolean;
  altitudeBaselineFt: number | null;
  zoneIds: string[];
}

export interface WatchTrackerState {
  present: Record<string, PresentRecord>;
  absentCounts: Record<string, number>;
  /** ICAOs for which a lost-contact event has fired and not yet returned. */
  lost: string[];
  /** Cooldown key (`icao:type` or `icao:type:zoneId`) → last fired epoch ms. */
  lastEventAt: Record<string, number>;
}

export const EMPTY_TRACKER: WatchTrackerState = {
  present: {},
  absentCounts: {},
  lost: [],
  lastEventAt: {},
};

/** Consecutive absent polls before "lost contact" fires. */
export const ABSENT_POLLS_BEFORE_LOST = 2;
/** Altitude change from baseline (ft) that fires an altitude event. */
export const ALTITUDE_EVENT_THRESHOLD_FT = 5_000;
/** Minimum gap between repeat events of the same type for one aircraft. */
export const EVENT_COOLDOWN_MS = 60_000;
/** Altitude events are rarer by design. */
export const ALTITUDE_COOLDOWN_MS = 5 * 60_000;

export interface EvaluateInput {
  /** Watched entries (icao24 may be any case; normalised internally). */
  watched: Array<{ icao24: string; callsign: string }>;
  /** Latest aircraft snapshot from the feed. */
  aircraft: WatchedSnapshot[];
  zones: MonitoringZone[];
  now: number;
  /** True when the snapshot is simulated demo data — engine stays silent. */
  isDemo: boolean;
}

function zoneIdsFor(
  ac: WatchedSnapshot,
  zones: MonitoringZone[],
  fallback: string[],
): string[] {
  if (ac.latitude === null || ac.longitude === null) return fallback;
  return zones
    .filter((z) => z.enabled && isPointInZone(ac.latitude!, ac.longitude!, z))
    .map((z) => z.id);
}

export function evaluateWatchlist(
  prev: WatchTrackerState,
  input: EvaluateInput,
): { events: WatchEvent[]; state: WatchTrackerState } {
  if (input.isDemo) return { events: [], state: prev };

  const { now } = input;
  const events: WatchEvent[] = [];
  const present: Record<string, PresentRecord> = {};
  const absentCounts: Record<string, number> = {};
  const lost = new Set(prev.lost);
  const lastEventAt: Record<string, number> = { ...prev.lastEventAt };

  const byIcao = new Map<string, WatchedSnapshot>();
  for (const ac of input.aircraft) byIcao.set(ac.icao24.toUpperCase(), ac);
  const zoneById = new Map(input.zones.map((z) => [z.id, z]));

  const cooledDown = (key: string, cooldownMs: number): boolean => {
    const last = lastEventAt[key];
    return last === undefined || now - last >= cooldownMs;
  };
  const fire = (event: WatchEvent, key: string) => {
    events.push(event);
    lastEventAt[key] = now;
  };

  for (const entry of input.watched) {
    const icao = entry.icao24.toUpperCase();
    const ac = byIcao.get(icao);
    const prevRecord = prev.present[icao];

    if (!ac) {
      if (prevRecord) {
        const count = (prev.absentCounts[icao] ?? 0) + 1;
        if (count >= ABSENT_POLLS_BEFORE_LOST) {
          if (!lost.has(icao)) {
            lost.add(icao);
            fire(
              {
                type: 'lost',
                icao24: icao,
                callsign: prevRecord.callsign,
                message: `${prevRecord.callsign} lost contact — no longer in the feed`,
                createdAt: now,
              },
              `${icao}:lost`,
            );
          }
          // Drop the present record; a later return is an "appeared".
        } else {
          absentCounts[icao] = count;
          present[icao] = prevRecord;
        }
      } else if (lost.has(icao)) {
        // Still absent after a lost event — stay quiet.
      }
      continue;
    }

    // Aircraft is in the feed.
    const callsign = ac.callsign || entry.callsign || icao;
    const zoneIds = zoneIdsFor(ac, input.zones, prevRecord?.zoneIds ?? []);

    if (!prevRecord) {
      if (lost.has(icao)) {
        lost.delete(icao);
        if (cooledDown(`${icao}:appeared`, EVENT_COOLDOWN_MS)) {
          fire(
            {
              type: 'appeared',
              icao24: icao,
              callsign,
              message: `${callsign} is back in the feed`,
              createdAt: now,
            },
            `${icao}:appeared`,
          );
        }
      }
      // First-ever sighting: silent baseline.
      present[icao] = {
        callsign,
        onGround: ac.onGround,
        altitudeBaselineFt: ac.altitudeFt,
        zoneIds,
      };
      continue;
    }

    // Returning within the absent-grace window: no appeared/lost pair.
    let altitudeBaselineFt = prevRecord.altitudeBaselineFt;

    if (prevRecord.onGround && !ac.onGround) {
      if (cooledDown(`${icao}:takeoff`, EVENT_COOLDOWN_MS)) {
        fire(
          {
            type: 'takeoff',
            icao24: icao,
            callsign,
            message: `${callsign} has taken off`,
            createdAt: now,
          },
          `${icao}:takeoff`,
        );
      }
      altitudeBaselineFt = ac.altitudeFt;
    } else if (!prevRecord.onGround && ac.onGround) {
      if (cooledDown(`${icao}:landing`, EVENT_COOLDOWN_MS)) {
        fire(
          {
            type: 'landing',
            icao24: icao,
            callsign,
            message: `${callsign} has landed`,
            createdAt: now,
          },
          `${icao}:landing`,
        );
      }
      altitudeBaselineFt = ac.altitudeFt;
    }

    for (const zoneId of zoneIds) {
      if (!prevRecord.zoneIds.includes(zoneId)) {
        const zone = zoneById.get(zoneId);
        const key = `${icao}:zone-enter:${zoneId}`;
        if (zone && cooledDown(key, EVENT_COOLDOWN_MS)) {
          fire(
            {
              type: 'zone-enter',
              icao24: icao,
              callsign,
              message: `${callsign} entered zone ${zone.name}`,
              zoneName: zone.name,
              createdAt: now,
            },
            key,
          );
        }
      }
    }
    for (const zoneId of prevRecord.zoneIds) {
      if (!zoneIds.includes(zoneId)) {
        const zone = zoneById.get(zoneId);
        const key = `${icao}:zone-exit:${zoneId}`;
        if (zone && cooledDown(key, EVENT_COOLDOWN_MS)) {
          fire(
            {
              type: 'zone-exit',
              icao24: icao,
              callsign,
              message: `${callsign} exited zone ${zone.name}`,
              zoneName: zone.name,
              createdAt: now,
            },
            key,
          );
        }
      }
    }

    if (
      !ac.onGround &&
      ac.altitudeFt !== null &&
      altitudeBaselineFt !== null &&
      Math.abs(ac.altitudeFt - altitudeBaselineFt) >= ALTITUDE_EVENT_THRESHOLD_FT &&
      cooledDown(`${icao}:altitude`, ALTITUDE_COOLDOWN_MS)
    ) {
      const climbing = ac.altitudeFt > altitudeBaselineFt;
      fire(
        {
          type: 'altitude',
          icao24: icao,
          callsign,
          message: `${callsign} ${climbing ? 'climbed' : 'descended'} to ${ac.altitudeFt.toLocaleString()} ft`,
          createdAt: now,
        },
        `${icao}:altitude`,
      );
      altitudeBaselineFt = ac.altitudeFt;
    } else if (altitudeBaselineFt === null) {
      altitudeBaselineFt = ac.altitudeFt;
    }

    present[icao] = { callsign, onGround: ac.onGround, altitudeBaselineFt, zoneIds };
  }

  // Prune stale cooldown entries so the map cannot grow unbounded.
  for (const [key, at] of Object.entries(lastEventAt)) {
    if (now - at > ALTITUDE_COOLDOWN_MS) delete lastEventAt[key];
  }

  return {
    events,
    state: { present, absentCounts, lost: [...lost], lastEventAt },
  };
}
