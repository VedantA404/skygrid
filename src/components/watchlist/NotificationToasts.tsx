'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useWatchlist, type WatchNotification } from '@/lib/watchlist';

const TOAST_LIFETIME_MS = 8_000;

function Toast({ notification }: { notification: WatchNotification }) {
  const { dismissToast } = useWatchlist();

  useEffect(() => {
    const id = setTimeout(
      () => dismissToast(notification.id),
      TOAST_LIFETIME_MS,
    );
    return () => clearTimeout(id);
  }, [notification.id, dismissToast]);

  const warning = notification.type === 'lost';
  const time = new Date(notification.createdAt).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
  });

  return (
    <div
      className={cn(
        'flex w-80 max-w-[calc(100vw-2rem)] items-start gap-2 border border-border bg-card px-3 py-2.5',
        warning ? 'border-l-2 border-l-amber-500' : 'border-l-2 border-l-primary',
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Watchlist · <span className="font-mono tabular-nums">{time} UTC</span>
        </p>
        <Link
          href="/watchlist"
          className="mt-0.5 block text-xs leading-relaxed text-foreground hover:text-primary"
          onClick={() => dismissToast(notification.id)}
        >
          {notification.message}
        </Link>
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dismissToast(notification.id)}
        className="shrink-0 rounded-[3px] p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}

/** Stacked in-app toasts for new watchlist events, bottom-right. */
export function NotificationToasts() {
  const { toasts } = useWatchlist();
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2"
    >
      {toasts.map((n) => (
        <Toast key={n.id} notification={n} />
      ))}
    </div>
  );
}
