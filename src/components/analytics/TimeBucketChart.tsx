'use client';

import type { TimeBucket } from '@/types/analytics';
import { fillTimeBuckets, bucketSizeForWindow, formatBucketTime } from '@/lib/analytics';

interface TimeBucketChartProps {
  buckets: TimeBucket[];
  windowSeconds: number;
}

/**
 * Vertical bar chart for observations over time.
 * Fills gaps to produce a continuous timeline.
 */
export function TimeBucketChart({ buckets, windowSeconds }: TimeBucketChartProps) {
  const bucketSize = bucketSizeForWindow(windowSeconds);
  const filled = fillTimeBuckets(buckets, windowSeconds, bucketSize);

  if (filled.length === 0) {
    return (
      <div className="text-center py-8 text-slate-500 text-xs">
        No traffic data in this time window
      </div>
    );
  }

  const max = Math.max(...filled.map((b) => b.count), 1);

  // Limit to last 48 bars for readability
  const visible = filled.length > 48 ? filled.slice(-48) : filled;

  return (
    <div className="w-full">
      {/* Bars */}
      <div
        className="flex items-end gap-px h-24 w-full"
        role="img"
        aria-label="Traffic observations over time"
      >
        {visible.map((b) => {
          const heightPct = Math.max((b.count / max) * 100, b.count > 0 ? 4 : 0);
          return (
            <div
              key={b.t}
              className="flex-1 min-w-0 relative group"
              style={{ height: '100%', display: 'flex', alignItems: 'flex-end' }}
            >
              <div
                className="w-full rounded-t bg-cyan-500/70 group-hover:bg-cyan-400 transition-colors"
                style={{ height: `${heightPct}%` }}
                title={`${formatBucketTime(b.t, windowSeconds)}: ${b.count}`}
              />
            </div>
          );
        })}
      </div>

      {/* X-axis labels: first, middle, last */}
      <div className="flex justify-between mt-1 text-[9px] font-mono text-slate-500">
        <span>{visible[0] ? formatBucketTime(visible[0].t, windowSeconds) : ''}</span>
        {visible.length > 2 && (
          <span>
            {formatBucketTime(visible[Math.floor(visible.length / 2)]!.t, windowSeconds)}
          </span>
        )}
        <span>
          {visible[visible.length - 1]
            ? formatBucketTime(visible[visible.length - 1]!.t, windowSeconds)
            : ''}
        </span>
      </div>
    </div>
  );
}
