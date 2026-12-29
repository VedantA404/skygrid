import { AppMode } from '@/types/aircraft';
import { cn } from '@/lib/utils';

interface StatusBadgeProps {
  mode: AppMode;
  className?: string;
}

const modeConfig: Record<AppMode, { label: string; dot: string; border: string; bg: string; text: string }> = {
  LIVE: {
    label: 'LIVE',
    dot: 'bg-emerald-400 animate-pulse',
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/10',
    text: 'text-emerald-400',
  },
  DEMO: {
    label: 'DEMO',
    dot: 'bg-amber-400',
    border: 'border-amber-500/30',
    bg: 'bg-amber-500/10',
    text: 'text-amber-400',
  },
  STALE: {
    label: 'STALE',
    dot: 'bg-orange-400 animate-pulse',
    border: 'border-orange-500/30',
    bg: 'bg-orange-500/10',
    text: 'text-orange-400',
  },
  DISCONNECTED: {
    label: 'DISCONNECTED',
    dot: 'bg-red-500',
    border: 'border-red-500/30',
    bg: 'bg-red-500/10',
    text: 'text-red-400',
  },
};

export function StatusBadge({ mode, className }: StatusBadgeProps) {
  const cfg = modeConfig[mode];
  return (
    <div
      className={cn(
        'inline-flex items-center gap-2 rounded-[2px] px-2 py-1 text-[11px] font-mono font-semibold tracking-widest border bg-transparent',
        cfg.border,
        cfg.bg,
        cfg.text,
        className,
      )}
      role="status"
      aria-label={`Application status: ${cfg.label}`}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', cfg.dot)} aria-hidden />
      <span>{cfg.label}</span>
    </div>
  );
}
