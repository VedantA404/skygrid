import { cn } from '@/lib/utils';

interface MetricCardProps {
  label: string;
  value: string | number;
  sub?: string;
  accent?: boolean;
  className?: string;
}

export function MetricCard({ label, value, sub, accent, className }: MetricCardProps) {
  return (
    <div
      className={cn(
        'flex flex-col justify-center gap-0.5 border border-border bg-card px-4 py-2.5',
        className
      )}
    >
      <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">{label}</span>
      <span className={cn('font-mono text-xl font-semibold leading-tight tabular-nums', accent ? 'text-primary' : 'text-card-foreground')}>
        {value}
      </span>
      {sub && <span className="font-mono text-[10px] text-muted-foreground">{sub}</span>}
    </div>
  );
}
