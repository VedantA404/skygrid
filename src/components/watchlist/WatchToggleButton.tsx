'use client';

import { useState } from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useWatchlist } from '@/lib/watchlist';
import { WATCHLIST_MAX_ENTRIES } from '@/lib/watchlistStorage';

interface WatchToggleButtonProps {
  icao24: string;
  callsign: string;
  /** Show a text label next to the star (detail panel / watchlist page). */
  showLabel?: boolean;
  className?: string;
}

/**
 * Pin/unpin an aircraft on the watchlist. Squared, flat, steel-cyan
 * when active — matches the ops-console design system.
 */
export function WatchToggleButton({
  icao24,
  callsign,
  showLabel = false,
  className,
}: WatchToggleButtonProps) {
  const { entries, isWatched, toggleWatch } = useWatchlist();
  const [full, setFull] = useState(false);
  const watched = isWatched(icao24);
  const atCap = !watched && entries.length >= WATCHLIST_MAX_ENTRIES;

  return (
    <button
      type="button"
      aria-pressed={watched}
      aria-label={
        watched
          ? `Remove ${callsign} from watchlist`
          : `Add ${callsign} to watchlist`
      }
      title={
        full || atCap
          ? `Watchlist full (${WATCHLIST_MAX_ENTRIES} aircraft)`
          : watched
            ? 'Watching — click to remove'
            : 'Add to watchlist'
      }
      onClick={(e) => {
        e.stopPropagation();
        const ok = toggleWatch({ icao24, callsign });
        setFull(!ok);
      }}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[3px] border px-1.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        watched
          ? 'border-primary/60 bg-primary/10 text-primary'
          : 'border-border bg-transparent text-muted-foreground hover:border-primary/50 hover:text-foreground',
        className,
      )}
    >
      <Star
        className="h-3.5 w-3.5"
        fill={watched ? 'currentColor' : 'none'}
        aria-hidden
      />
      {showLabel && <span>{watched ? 'Watching' : 'Watch'}</span>}
    </button>
  );
}
