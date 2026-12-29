'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useWatchlist } from '@/lib/watchlist';

function formatTime(epochMs: number): string {
  return (
    new Date(epochMs).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    }) + ' UTC'
  );
}

/** TopBar bell with unread count and a recent-notifications dropdown. */
export function NotificationBell() {
  const { notifications, unreadCount, markAllRead, clearNotifications } =
    useWatchlist();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={
          unreadCount > 0
            ? `Watchlist notifications, ${unreadCount} unread`
            : 'Watchlist notifications'
        }
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'relative flex cursor-pointer items-center rounded-[3px] border p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          open
            ? 'border-primary/60 bg-primary/10 text-primary'
            : 'border-border text-muted-foreground hover:border-primary/50 hover:text-foreground',
        )}
      >
        <Bell className="h-3.5 w-3.5" aria-hidden />
        {unreadCount > 0 && (
          <span
            className="absolute -right-1.5 -top-1.5 border border-primary/60 bg-background px-1 font-mono text-[9px] font-semibold leading-tight text-primary tabular-nums"
            aria-hidden
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-80 max-w-[calc(100vw-2rem)] border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Watchlist notifications
            </span>
            <span className="flex items-center gap-2">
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
                Clear
              </button>
            </span>
          </div>

          {notifications.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs leading-relaxed text-muted-foreground">
              No notifications yet. Pin an aircraft with the star button and
              takeoffs, landings, zone entries, and lost contact will appear
              here.
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto">
              {notifications.slice(0, 20).map((n) => (
                <li key={n.id} className="border-b border-border/50 last:border-b-0">
                  <Link
                    href="/watchlist"
                    onClick={() => setOpen(false)}
                    className={cn(
                      'block border-l-2 px-3 py-2 transition-colors hover:bg-muted/50',
                      n.type === 'lost'
                        ? 'border-l-amber-500'
                        : 'border-l-primary',
                      n.read && 'opacity-60',
                    )}
                  >
                    <span className="block text-xs leading-relaxed text-foreground">
                      {n.message}
                    </span>
                    <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground tabular-nums">
                      {n.icao24} · {formatTime(n.createdAt)}
                      {!n.read && ' · UNREAD'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <Link
            href="/watchlist"
            onClick={() => setOpen(false)}
            className="block border-t border-border px-3 py-2 text-center text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
          >
            Open watchlist
          </Link>
        </div>
      )}
    </div>
  );
}
