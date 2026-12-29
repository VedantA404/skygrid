'use client';

import { useEffect, useState } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { NotificationBell } from '@/components/watchlist/NotificationBell';
import { AppMode } from '@/types/aircraft';

interface TopBarProps {
  mode: AppMode;
  title?: string;
  lastUpdated?: Date | null;
}

export function TopBar({ mode, title, lastUpdated }: TopBarProps) {
  const [utcStr, setUtcStr] = useState<string>('');

  useEffect(() => {
    const fmt = () =>
      new Date().toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZone: 'UTC',
      });

    setUtcStr(fmt());
    const id = setInterval(() => setUtcStr(fmt()), 1000);
    return () => clearInterval(id);
  }, []);

  const lastUpdatedStr = lastUpdated
    ? lastUpdated.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZone: 'UTC',
      }) + ' UTC'
    : null;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-background px-4 z-20">
      <div className="flex items-center gap-3">
        <h1 className="text-sm font-semibold tracking-wide text-foreground">
          {title || 'SKYGRID'}
        </h1>
      </div>
      <div className="flex items-center gap-4">
        {/* Last data update */}
        {lastUpdatedStr && (
          <span
            className="hidden sm:block font-mono text-[10px] tracking-wider text-muted-foreground"
            title="Time of last successful data fetch"
          >
            DATA {lastUpdatedStr}
          </span>
        )}
        {/* UTC wall clock */}
        <span className="border-l border-border pl-4 font-mono text-xs text-muted-foreground tabular-nums">
          {utcStr}
        </span>
        <NotificationBell />
        <StatusBadge mode={mode} />
      </div>
    </header>
  );
}
