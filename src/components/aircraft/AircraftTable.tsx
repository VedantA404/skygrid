'use client';

import { useState, useMemo } from 'react';
import { AircraftDisplay } from '@/types/aircraft';
import { formatAltitude, formatSpeed, formatHeading } from '@/lib/units';
import { useSettings } from '@/lib/settings';
import { Input } from '@/components/ui/input';
import { WatchToggleButton } from '@/components/watchlist/WatchToggleButton';
import { cn } from '@/lib/utils';
import { ArrowUp, ArrowDown, Minus } from 'lucide-react';

interface AircraftTableProps {
  aircraft: AircraftDisplay[];
  selectedIcao: string | null;
  onSelect: (icao: string) => void;
}

type SortKey = 'callsign' | 'altitudeFt' | 'speedKnots' | 'originCountry';

function VrIndicator({ fpm }: { fpm: number | null }) {
  if (fpm === null) return <Minus className="h-3 w-3 text-slate-600" />;
  if (fpm > 100) return <ArrowUp className="h-3 w-3 text-emerald-400" />;
  if (fpm < -100) return <ArrowDown className="h-3 w-3 text-red-400" />;
  return <Minus className="h-3 w-3 text-slate-500" />;
}

export function AircraftTable({ aircraft, selectedIcao, onSelect }: AircraftTableProps) {
  const { settings } = useSettings();
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('callsign');
  const [sortAsc, setSortAsc] = useState(true);
  const [filterGround, setFilterGround] = useState(false);

  const filtered = useMemo(() => {
    let result = aircraft;
    if (query) {
      const q = query.toLowerCase();
      result = result.filter(
        (a) =>
          a.callsign.toLowerCase().includes(q) ||
          a.icao24.toLowerCase().includes(q) ||
          a.originCountry.toLowerCase().includes(q)
      );
    }
    if (filterGround) {
      result = result.filter((a) => !a.onGround);
    }
    return [...result].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortAsc ? av - bv : bv - av;
      }
      return 0;
    });
  }, [aircraft, query, sortKey, sortAsc, filterGround]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else { setSortKey(key); setSortAsc(true); }
  };

  const thClass = 'px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground cursor-pointer hover:text-foreground select-none whitespace-nowrap bg-card';
  const tdClass = 'px-3 py-[7px] text-xs font-mono tabular-nums text-foreground';

  return (
    <div className="flex flex-col gap-3 h-full">
      <div className="flex items-center gap-2 px-1">
        <Input
          placeholder="Search callsign, ICAO or country…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-8 flex-1 bg-input/50 border-border text-xs focus-visible:ring-primary"
          aria-label="Search aircraft"
        />
        <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs text-muted-foreground hover:text-foreground transition-colors">
          <input
            type="checkbox"
            checked={filterGround}
            onChange={(e) => setFilterGround(e.target.checked)}
            className="accent-primary h-3.5 w-3.5 rounded border-border"
            aria-label="Hide aircraft on ground"
          />
          Airborne
        </label>
      </div>

      <div className="flex-1 overflow-auto rounded-[3px] border border-border bg-card">
        <table className="w-full border-collapse" aria-label="Aircraft list">
          <thead className="sticky top-0 border-b border-border z-10 bg-card">
            <tr>
              <th className={cn(thClass, 'w-10 text-center')} aria-label="Watchlist">Watch</th>
              <th className={thClass} onClick={() => handleSort('callsign')} aria-sort={sortKey === 'callsign' ? (sortAsc ? 'ascending' : 'descending') : 'none'}>Callsign</th>
              <th className={thClass} onClick={() => handleSort('originCountry')} aria-sort={sortKey === 'originCountry' ? (sortAsc ? 'ascending' : 'descending') : 'none'}>Country</th>
              <th className={thClass} onClick={() => handleSort('altitudeFt')} aria-sort={sortKey === 'altitudeFt' ? (sortAsc ? 'ascending' : 'descending') : 'none'}>Altitude</th>
              <th className={thClass} onClick={() => handleSort('speedKnots')} aria-sort={sortKey === 'speedKnots' ? (sortAsc ? 'ascending' : 'descending') : 'none'}>Speed</th>
              <th className={cn(thClass, 'text-center')}>HDG</th>
              <th className={cn(thClass, 'text-center')}>V/S</th>
              <th className={cn(thClass, 'text-center')}>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-xs text-muted-foreground">
                  No aircraft match the current filter.
                </td>
              </tr>
            )}
            {filtered.map((a) => (
              <tr
                key={a.icao24}
                onClick={() => onSelect(a.icao24)}
                className={cn(
                  'cursor-pointer border-b border-border/50 transition-colors',
                  a.icao24 === selectedIcao
                    ? 'bg-primary/10 text-primary'
                    : 'hover:bg-muted/50'
                )}
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onSelect(a.icao24); }}
                role="row"
                aria-selected={a.icao24 === selectedIcao}
              >
                <td className={cn(tdClass, 'text-center')}>
                  <WatchToggleButton icao24={a.icao24} callsign={a.callsign} />
                </td>
                <td className={cn(tdClass, 'font-semibold tracking-wide')}>{a.callsign}</td>
                <td className={tdClass}>{a.originCountry}</td>
                <td className={tdClass}>
                  {formatAltitude(a.altitudeFt, settings.metricUnits)}
                  {a.altitudeType === 'GEO' && (
                    <span className="ml-1 rounded-[2px] border border-amber-500/40 bg-amber-500/10 px-1 py-px text-[9px] text-amber-400 font-sans" title="Geometric (GPS) altitude fallback">GPS</span>
                  )}
                </td>
                <td className={tdClass}>{formatSpeed(a.speedKnots, settings.metricUnits)}</td>
                <td className={cn(tdClass, 'text-center')}>{formatHeading(a.headingDeg)}</td>
                <td className={cn(tdClass, 'text-center')}>
                  <VrIndicator fpm={a.verticalRateFpm} />
                </td>
                <td className={cn(tdClass, 'text-center')}>
                  <span className={cn(
                    'rounded-[2px] border px-1.5 py-px text-[10px] font-semibold tracking-wider',
                    a.onGround ? 'border-border bg-muted text-muted-foreground' : 'border-primary/40 bg-primary/10 text-primary'
                  )}>
                    {a.onGround ? 'GND' : 'AIR'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-right text-[10px] text-muted-foreground">
        {filtered.length} of {aircraft.length} aircraft
      </p>
    </div>
  );
}
