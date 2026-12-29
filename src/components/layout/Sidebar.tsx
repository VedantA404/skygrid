'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Map,
  AlertTriangle,
  RotateCcw,
  Settings,
  ChevronLeft,
  ChevronRight,
  Radar,
  BarChart3,
  ShieldAlert,
  FileText,
  Star,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUnacknowledgedAlertCount } from '@/hooks/useAlerts';
import { useWatchlist } from '@/lib/watchlist';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/airspace', label: 'Airspace', icon: Map },
  { href: '/watchlist', label: 'Watchlist', icon: Star },
  { href: '/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/alerts', label: 'Alerts', icon: AlertTriangle },
  { href: '/incidents', label: 'Incidents', icon: ShieldAlert },
  { href: '/conflicts', label: 'Conflicts', icon: Radar },
  { href: '/investigations', label: 'Investigations', icon: FileText },
  { href: '/replay', label: 'Replay', icon: RotateCcw },
  { href: '/settings', label: 'Settings', icon: Settings },
];

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const pathname = usePathname();
  const unacknowledgedCount = useUnacknowledgedAlertCount(30_000);
  const { entries: watchlistEntries } = useWatchlist();
  const watchlistCount = watchlistEntries.length;

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 z-30',
        collapsed ? 'w-14' : 'w-14 md:w-56'
      )}
      aria-label="Primary navigation"
    >
      {/* Branding */}
      <div className="flex h-12 items-center border-b border-border px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center border border-primary/60 text-primary" aria-hidden>
            <Radar className="h-3.5 w-3.5" />
          </span>
          {!collapsed && (
            <span className="hidden whitespace-nowrap text-[13px] font-semibold tracking-[0.18em] text-foreground md:inline">
              SKYGRID
            </span>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-2" aria-label="Site navigation">
        <ul>
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <li key={href}>
                <Link
                  href={href}
                  className={cn(
                    'relative flex items-center gap-3 border-l-2 px-4 py-2 text-[13px] transition-colors',
                    active
                      ? 'border-primary bg-accent font-medium text-foreground'
                      : 'border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                  )}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? label : undefined}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', active && 'text-primary')} aria-hidden />
                  {!collapsed && <span className="hidden flex-1 md:inline">{label}</span>}
                  {href === '/alerts' && unacknowledgedCount > 0 && (
                    <span
                      className={cn(
                        'border border-amber-500/40 bg-amber-500/10 font-mono text-[10px] font-semibold text-amber-400 tabular-nums',
                        collapsed
                          ? 'absolute right-1 top-1 px-1 py-0 leading-tight'
                          : 'px-1.5 py-px',
                      )}
                      aria-label={`${unacknowledgedCount} unacknowledged alerts`}
                    >
                      {unacknowledgedCount > 99 ? '99+' : unacknowledgedCount}
                    </span>
                  )}
                  {href === '/watchlist' && watchlistCount > 0 && (
                    <span
                      className={cn(
                        'border border-primary/40 bg-primary/10 font-mono text-[10px] font-semibold text-primary tabular-nums',
                        collapsed
                          ? 'absolute right-1 top-1 px-1 py-0 leading-tight'
                          : 'px-1.5 py-px',
                      )}
                      aria-label={`${watchlistCount} watched aircraft`}
                    >
                      {watchlistCount > 99 ? '99+' : watchlistCount}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Toggle */}
      <div className="border-t border-border">
        <button
          onClick={onToggle}
          className="flex w-full items-center justify-center p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}
