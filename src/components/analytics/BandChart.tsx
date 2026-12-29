'use client';

import type { BandCount } from '@/types/analytics';
import { maxBandCount } from '@/lib/analytics';

interface BandChartProps {
  bands: BandCount[];
  label: string;
  colorClass?: string;
}

/**
 * Horizontal bar chart for altitude/speed band distributions.
 */
export function BandChart({ bands, label, colorClass = 'bg-cyan-500' }: BandChartProps) {
  const max = maxBandCount(bands);
  const total = bands.reduce((s, b) => s + b.count, 0);

  if (total === 0) {
    return (
      <div className="text-center py-6 text-slate-500 text-xs">
        No {label.toLowerCase()} data in this window
      </div>
    );
  }

  return (
    <div className="space-y-2" role="table" aria-label={label}>
      {bands.map((band) => {
        const pct = max === 0 ? 0 : (band.count / max) * 100;
        const sharePct = total === 0 ? 0 : Math.round((band.count / total) * 100);
        return (
          <div key={band.label} className="group" role="row">
            <div className="flex items-center justify-between mb-0.5" role="rowheader">
              <span className="text-[11px] text-slate-400 font-mono">{band.label}</span>
              <span className="text-[11px] text-slate-300 font-mono tabular-nums">
                {band.count.toLocaleString()}
                <span className="text-slate-500 ml-1">({sharePct}%)</span>
              </span>
            </div>
            <div className="h-2.5 w-full rounded-[3px] bg-slate-800 overflow-hidden" role="cell">
              <div
                className={`h-full rounded-[3px] transition-all duration-500 ${colorClass}`}
                style={{ width: `${pct}%` }}
                aria-label={`${band.label}: ${band.count}`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
