'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Star, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSettings } from '@/lib/settings';
import { useWatchlist } from '@/lib/watchlist';
import { WATCHLIST_MAX_ENTRIES } from '@/lib/watchlistStorage';
import {
  formatAltitude,
  formatHeading,
  formatLastContact,
  formatSpeed,
} from '@/lib/units';

function formatAdded(epochMs: number): string {
  if (!epochMs) return '—';
  return new Date(epochMs).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatTime(epochMs: number): string {
  return (
    new Date(epochMs).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'UTC',
    }) + ' UTC'
  );
}

export function WatchlistDashboard() {
  const {
    entries,
    hydrated,
    removeWatch,
    notifications,
    unreadCount,
    markAllRead,
    clearNotifications,
    liveAircraft,
    connectionState,
    isDemo,
  } = useWatchlist();
  const { settings } = useSettings();
  const metric = settings.metricUnits;

  const liveByIcao = useMemo(
    () => new Map(liveAircraft.map((a) => [a.icao24.toUpperCase(), a])),
    [liveAircraft],
  );

  const inFeed = entries.filter((e) => liveByIcao.has(e.icao24)).length;
  const airborne = entries.filter((e) => {
    const live = liveByIcao.get(e.icao24);
    return live !== undefined && !live.onGround;
  }).length;

  const thClass =
    'px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground whitespace-nowrap bg-card';
  const tdClass = 'px-3 py-2 text-xs font-mono tabular-nums text-foreground';

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-8">
      <div className="mb-6 border-b border-border pb-4">
        <h2 className="text-base font-semibold tracking-wide text-foreground">
          Watchlist
        </h2>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
          Pinned aircraft are monitored while SKYGRID is open. You will be
          notified here, by toast, and in the bell menu when one takes off,
          lands, enters or exits a monitoring zone, changes altitude by
          5,000 ft or more, or drops out of the feed. Notifications are
          stored in this browser only.
        </p>
      </div>

      {/* Summary strip */}
      <div className="mb-4 grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-4">
        {[
          {
            label: 'Watched',
            value: `${entries.length} / ${WATCHLIST_MAX_ENTRIES}`,
          },
          { label: 'In feed', value: String(inFeed) },
          { label: 'Airborne', value: String(airborne) },
          { label: 'Unread alerts', value: String(unreadCount) },
        ].map((cell) => (
          <div key={cell.label} className="bg-card px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {cell.label}
            </p>
            <p className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums">
              {cell.value}
            </p>
          </div>
        ))}
      </div>

      {isDemo && (
        <p className="mb-4 border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
          Demo data is active ({connectionState}) — watchlist notifications
          are paused so simulated traffic cannot trigger false alerts.
        </p>
      )}

      {hydrated && entries.length === 0 ? (
        <div className="border border-border bg-card px-6 py-12 text-center">
          <Star className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden />
          <p className="mt-3 text-sm font-medium text-foreground">
            No aircraft on your watchlist yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
            Open the dashboard and click the star next to any aircraft in the
            table, or the Watch button in its detail panel. Pinned aircraft
            will be tracked here with live status.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block rounded-[3px] border border-primary/60 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/20"
          >
            Go to dashboard
          </Link>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[3px] border border-border bg-card">
          <table className="w-full border-collapse" aria-label="Watchlist aircraft">
            <thead className="border-b border-border bg-card">
              <tr>
                <th className={thClass}>Callsign</th>
                <th className={thClass}>Feed</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Altitude</th>
                <th className={thClass}>Speed</th>
                <th className={thClass}>HDG</th>
                <th className={thClass}>Last contact</th>
                <th className={thClass}>Pinned</th>
                <th className={cn(thClass, 'text-center')}>
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const live = liveByIcao.get(entry.icao24);
                return (
                  <tr
                    key={entry.icao24}
                    className="border-b border-border/50 transition-colors hover:bg-muted/50"
                  >
                    <td className={cn(tdClass, 'font-semibold tracking-wide')}>
                      <span className="flex items-center gap-1.5">
                        <Star
                          className="h-3.5 w-3.5 shrink-0 text-primary"
                          fill="currentColor"
                          aria-hidden
                        />
                        {live?.callsign ?? entry.callsign}
                      </span>
                      <span className="mt-0.5 block pl-5 text-[10px] font-normal text-muted-foreground">
                        {entry.icao24}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </span>
                    </td>
                    <td className={tdClass}>
                      <span
                        className={cn(
                          'rounded-[2px] border px-1.5 py-px text-[10px] font-semibold tracking-wider',
                          live
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'border-amber-500/40 bg-amber-500/10 text-amber-400',
                        )}
                      >
                        {live ? 'IN FEED' : 'NOT IN FEED'}
                      </span>
                    </td>
                    <td className={tdClass}>
                      {live ? (
                        <span
                          className={cn(
                            'rounded-[2px] border px-1.5 py-px text-[10px] font-semibold tracking-wider',
                            live.onGround
                              ? 'border-border bg-muted text-muted-foreground'
                              : 'border-primary/40 bg-primary/10 text-primary',
                          )}
                        >
                          {live.onGround ? 'GND' : 'AIR'}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={tdClass}>
                      {live ? formatAltitude(live.altitudeFt, metric) : '—'}
                    </td>
                    <td className={tdClass}>
                      {live ? formatSpeed(live.speedKnots, metric) : '—'}
                    </td>
                    <td className={tdClass}>
                      {live ? formatHeading(live.headingDeg) : '—'}
                    </td>
                    <td className={tdClass}>
                      {live ? formatLastContact(live.lastContact) : '—'}
                    </td>
                    <td className={tdClass}>{formatAdded(entry.addedAt)}</td>
                    <td className={cn(tdClass, 'text-center')}>
                      <button
                        type="button"
                        aria-label={`Remove ${entry.callsign} from watchlist`}
                        title="Remove from watchlist"
                        onClick={() => removeWatch(entry.icao24)}
                        className="cursor-pointer rounded-[3px] border border-border p-1.5 text-muted-foreground transition-colors hover:border-amber-500/50 hover:text-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Notification history */}
      <section className="mt-6 border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Notification history
          </h3>
          <span className="flex items-center gap-3">
            <button
              type="button"
              onClick={markAllRead}
              className="cursor-pointer text-[11px] text-muted-foreground transition-colors hover:text-primary"
            >
              Mark all read
            </button>
            <button
              type="button"
              onClick={clearNotifications}
              className="cursor-pointer text-[11px] text-muted-foreground transition-colors hover:text-primary"
            >
              Clear history
            </button>
          </span>
        </div>
        {notifications.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">
            No watchlist events recorded yet.
          </p>
        ) : (
          <ul>
            {notifications.map((n) => (
              <li
                key={n.id}
                className={cn(
                  'flex items-baseline justify-between gap-4 border-b border-l-2 border-border/50 px-4 py-2 last:border-b-0',
                  n.type === 'lost' ? 'border-l-amber-500' : 'border-l-primary',
                  n.read && 'opacity-60',
                )}
              >
                <span className="text-xs leading-relaxed text-foreground">
                  {n.message}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                  {n.icao24} · {formatTime(n.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
