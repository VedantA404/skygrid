'use client';

import {
  CheckCircle2,
  CircleDot,
  LogIn,
  LogOut,
  MapPin,
  Clock,
  Loader2,
  Check,
  Plane,
  TrendingUp,
  TrendingDown,
  Gauge,
  ArrowUpToLine,
  ArrowDownToLine,
  RefreshCw,
  Route,
  Activity,
  Radar,
} from 'lucide-react';
import type { AlertRecord, AlertSeverity, AlertType } from '@/types/alerts';
import { AddToInvestigationButton } from '@/components/investigations/AddToInvestigationButton';

interface AlertCardProps {
  alert: AlertRecord;
  isAcknowledging?: boolean;
  onAcknowledge: (id: number) => void;
}

const SEVERITY_STYLES: Record<AlertSeverity, string> = {
  INFO: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  WARNING: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  CRITICAL: 'border-red-500/40 bg-red-500/15 text-red-300',
};

const BORDER_ACCENT: Record<AlertSeverity, string> = {
  INFO: 'border-l-cyan-400/70',
  WARNING: 'border-l-amber-400',
  CRITICAL: 'border-l-red-500',
};

const TYPE_META: Record<
  AlertType,
  { label: string; badgeClass: string; Icon: React.ElementType }
> = {
  ZONE_ENTRY: {
    label: 'ZONE ENTRY',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    Icon: LogIn,
  },
  ZONE_EXIT: {
    label: 'ZONE EXIT',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
    Icon: LogOut,
  },
  HIGH_ALTITUDE: {
    label: 'HIGH ALTITUDE',
    badgeClass: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
    Icon: ArrowUpToLine,
  },
  LOW_ALTITUDE: {
    label: 'LOW ALTITUDE',
    badgeClass: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
    Icon: ArrowDownToLine,
  },
  HIGH_GROUND_SPEED: {
    label: 'HIGH SPEED',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    Icon: Gauge,
  },
  HIGH_CLIMB_RATE: {
    label: 'HIGH CLIMB',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    Icon: TrendingUp,
  },
  HIGH_DESCENT_RATE: {
    label: 'HIGH DESCENT',
    badgeClass: 'border-red-500/30 bg-red-500/10 text-red-300',
    Icon: TrendingDown,
  },
  LOITERING: {
    label: 'LOITERING',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    Icon: RefreshCw,
  },
  UNUSUAL_ALTITUDE_CHANGE: {
    label: 'ALTITUDE SWING',
    badgeClass: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
    Icon: Activity,
  },
  IRREGULAR_SPEED: {
    label: 'IRREGULAR SPEED',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    Icon: Gauge,
  },
  ROUTE_DEVIATION: {
    label: 'ROUTE DEVIATION',
    badgeClass: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
    Icon: Route,
  },
  SUSTAINED_CLIMB_DESCENT: {
    label: 'SUSTAINED V/S',
    badgeClass: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
    Icon: TrendingUp,
  },
  PROXIMITY_CONFLICT: {
    label: 'PROXIMITY (EXP)',
    badgeClass: 'border-red-500/40 bg-red-500/15 text-red-300',
    Icon: Radar,
  },
};

function formatUtcTimestamp(ms: number): string {
  const date = new Date(ms);
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} UTC`;
}

function formatCoord(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${latDir}, ${Math.abs(lon).toFixed(4)}°${lonDir}`;
}

export function AlertCard({ alert, isAcknowledging = false, onAcknowledge }: AlertCardProps) {
  const meta = TYPE_META[alert.type];
  const TypeIcon = meta.Icon;
  const isThresholdAlert =
    alert.observedValue !== undefined &&
    alert.observedValue !== null &&
    alert.thresholdValue !== undefined &&
    alert.thresholdValue !== null;
  const icaoDisplay = alert.aircraftIcao24.toUpperCase();
  const primaryLabel = alert.callsign ? alert.callsign : icaoDisplay;

  return (
    <article
      className={[
        'flex flex-col gap-3 rounded-[3px] border border-slate-700/60 border-l-4 bg-[#171918] p-4 transition-colors',
        BORDER_ACCENT[alert.severity],
        alert.acknowledged ? 'opacity-70' : 'hover:border-slate-600/80',
      ].join(' ')}
      aria-label={`${alert.type} alert for ${primaryLabel}`}
    >
      {/* Top row: badges + ack action */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Alert type badge */}
          <span
            className={[
              'inline-flex items-center gap-1 rounded-[3px] border px-2 py-0.5 font-mono text-[11px] font-semibold',
              meta.badgeClass,
            ].join(' ')}
          >
            <TypeIcon className="h-3 w-3" aria-hidden />
            {meta.label}
          </span>

          {/* Severity badge */}
          <span
            className={[
              'inline-flex items-center rounded-[3px] border px-2 py-0.5 font-mono text-[11px] font-semibold',
              SEVERITY_STYLES[alert.severity],
            ].join(' ')}
          >
            {alert.severity}
          </span>

          {/* Acknowledgement status */}
          {alert.acknowledged ? (
            <span className="inline-flex items-center gap-1 rounded-[3px] border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
              <CheckCircle2 className="h-3 w-3" aria-hidden />
              Acknowledged
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-[3px] border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
              <CircleDot className="h-3 w-3 text-amber-400" aria-hidden />
              Unacknowledged
            </span>
          )}
        </div>

        {/* Action */}
        {!alert.acknowledged && (
          <button
            type="button"
            onClick={() => onAcknowledge(alert.id)}
            disabled={isAcknowledging}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 transition-colors"
            aria-label={`Acknowledge alert ${alert.id}`}
          >
            {isAcknowledging ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Check className="h-3.5 w-3.5" aria-hidden />
            )}
            Acknowledge
          </button>
        )}
      </div>

      {/* Message */}
      <p className="text-sm font-medium text-slate-100">{alert.message}</p>

      {/* Observed vs Threshold callout for threshold alerts */}
      {isThresholdAlert && (
        <div className="flex flex-wrap items-center gap-4 rounded-[3px] border border-slate-800 bg-slate-900/60 px-3 py-2 font-mono text-xs">
          <div>
            <span className="text-slate-500">OBSERVED </span>
            <span className="font-semibold text-amber-300">
              {alert.observedValue!.toLocaleString('en-US')} {alert.unit ?? ''}
            </span>
          </div>
          <span className="text-slate-600">vs</span>
          <div>
            <span className="text-slate-500">THRESHOLD </span>
            <span className="font-semibold text-slate-200">
              {alert.thresholdValue!.toLocaleString('en-US')} {alert.unit ?? ''}
            </span>
          </div>
        </div>
      )}

      {/* Telemetry metadata grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="flex items-center gap-1.5 text-slate-400">
          <Plane className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
          <span className="font-mono text-slate-200">{primaryLabel}</span>
          {alert.callsign && (
            <span className="font-mono text-[11px] text-slate-500">({icaoDisplay})</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-slate-400">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
          <span className="truncate text-slate-200">
            {isThresholdAlert ? 'Threshold Rule' : (alert.zoneName ?? 'Unknown zone')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-slate-400 font-mono text-[11px]">
          <span className="text-slate-500">POS</span>
          <span className="text-slate-300">{formatCoord(alert.latitude, alert.longitude)}</span>
        </div>

        <div className="flex items-center gap-1.5 text-slate-400 font-mono text-[11px]">
          <Clock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
          <span className="text-slate-300">{formatUtcTimestamp(alert.occurredAt)}</span>
        </div>
      </div>

      {alert.acknowledged && alert.acknowledgedAt && (
        <p className="font-mono text-[10px] text-slate-500">
          Acknowledged at {formatUtcTimestamp(alert.acknowledgedAt)}
        </p>
      )}

      <div className="pt-1">
        <AddToInvestigationButton
          defaultCaseTitle={`Alert #${alert.id}: ${primaryLabel}`}
          evidence={{
            evidenceType: 'ALERT',
            sourceRef: String(alert.id),
            aircraftIcao24: alert.aircraftIcao24,
            observedAt: alert.occurredAt,
            description: alert.message,
          }}
        />
      </div>
    </article>
  );
}
