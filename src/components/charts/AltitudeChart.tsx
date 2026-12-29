'use client';

import React, { useState, useMemo, useRef } from 'react';
import { AircraftHistoryPoint } from '@/types/aircraft';
import { metresToFeet } from '@/lib/units';
import { cn } from '@/lib/utils';

interface AltitudeChartProps {
  points: AircraftHistoryPoint[];
  isLoading?: boolean;
  className?: string;
}

interface ProcessedPoint {
  index: number;
  timeSec: number;
  timeStr: string;
  altitudeFt: number;
  altitudeType: 'BARO' | 'GEO' | null;
  x: number;
  y: number;
}

export function AltitudeChart({ points, isLoading, className }: AltitudeChartProps) {
  const [hoveredPoint, setHoveredPoint] = useState<ProcessedPoint | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Filter and normalize valid altitude points
  const validPoints = useMemo(() => {
    return points
      .filter((p) => typeof p.altitude === 'number' && Number.isFinite(p.altitude))
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [points]);

  // Chart layout dimensions
  const width = 360;
  const height = 120;
  const padLeft = 45;
  const padRight = 15;
  const padTop = 16;
  const padBottom = 22;

  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const { processedPoints, minAlt, maxAlt, minTime, maxTime, pathD, areaD } = useMemo(() => {
    if (validPoints.length === 0) {
      return {
        processedPoints: [],
        minAlt: 0,
        maxAlt: 0,
        minTime: 0,
        maxTime: 0,
        pathD: '',
        areaD: '',
      };
    }

    const alts = validPoints.map((p) => metresToFeet(p.altitude!));
    let rawMinAlt = Math.min(...alts);
    let rawMaxAlt = Math.max(...alts);

    // Provide margin if flat
    if (rawMinAlt === rawMaxAlt) {
      rawMinAlt = Math.max(0, rawMinAlt - 1000);
      rawMaxAlt = rawMaxAlt + 1000;
    } else {
      const altPadding = Math.max(500, (rawMaxAlt - rawMinAlt) * 0.1);
      rawMinAlt = Math.max(0, Math.floor((rawMinAlt - altPadding) / 500) * 500);
      rawMaxAlt = Math.ceil((rawMaxAlt + altPadding) / 500) * 500;
    }

    const minT = validPoints[0]!.timestamp;
    const maxT = validPoints[validPoints.length - 1]!.timestamp;
    const timeSpan = Math.max(1, maxT - minT);
    const altSpan = Math.max(1, rawMaxAlt - rawMinAlt);

    const pts: ProcessedPoint[] = validPoints.map((p, idx) => {
      const altFt = metresToFeet(p.altitude!);
      const x =
        validPoints.length === 1
          ? padLeft + chartW / 2
          : padLeft + ((p.timestamp - minT) / timeSpan) * chartW;
      const y = padTop + chartH - ((altFt - rawMinAlt) / altSpan) * chartH;

      const d = new Date(p.timestamp * 1000);
      const timeStr = d.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZone: 'UTC',
      }) + ' UTC';

      return {
        index: idx,
        timeSec: p.timestamp,
        timeStr,
        altitudeFt: altFt,
        altitudeType: p.altitudeType,
        x,
        y,
      };
    });

    if (pts.length === 1) {
      return {
        processedPoints: pts,
        minAlt: rawMinAlt,
        maxAlt: rawMaxAlt,
        minTime: minT,
        maxTime: maxT,
        pathD: '',
        areaD: '',
      };
    }

    // Build line path and area path
    let line = `M ${pts[0]!.x} ${pts[0]!.y}`;
    for (let i = 1; i < pts.length; i++) {
      line += ` L ${pts[i]!.x} ${pts[i]!.y}`;
    }

    const bottomY = padTop + chartH;
    const area = `${line} L ${pts[pts.length - 1]!.x} ${bottomY} L ${pts[0]!.x} ${bottomY} Z`;

    return {
      processedPoints: pts,
      minAlt: rawMinAlt,
      maxAlt: rawMaxAlt,
      minTime: minT,
      maxTime: maxT,
      pathD: line,
      areaD: area,
    };
  }, [validPoints, chartW, chartH]);

  const formatShortTime = (sec: number) => {
    const d = new Date(sec * 1000);
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  };

  const hasGeoPoints = useMemo(() => {
    return validPoints.some((p) => p.altitudeType === 'GEO');
  }, [validPoints]);

  if (isLoading) {
    return (
      <div className={cn('h-36 rounded border border-border/50 bg-card/40 p-3 flex flex-col justify-center items-center', className)}>
        <div className="h-4 w-4 animate-spin rounded-[3px] border-2 border-primary border-t-transparent" />
        <span className="mt-2 font-mono text-[10px] text-muted-foreground">Loading altitude history…</span>
      </div>
    );
  }

  if (validPoints.length === 0) {
    return (
      <div className={cn('h-28 rounded border border-dashed border-border/60 bg-card/20 p-3 flex flex-col justify-center items-center text-center', className)}>
        <span className="font-mono text-[10px] text-muted-foreground">No altitude readings recorded in this window</span>
      </div>
    );
  }

  return (
    <div className={cn('relative rounded-[3px] border border-border/60 bg-card/50 p-2.5', className)}>
      {/* Chart Header */}
      <div className="flex items-center justify-between mb-1.5 px-0.5">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Altitude Profile
          </span>
          {hasGeoPoints && (
            <span className="rounded bg-amber-500/10 px-1 py-0.2 text-[8px] text-amber-400 font-sans" title="Includes GPS geometric altitude fallback">
              GPS Fallback
            </span>
          )}
        </div>
        <div className="font-mono text-[10px] text-primary">
          {validPoints.length > 0 && `${metresToFeet(validPoints[validPoints.length - 1]!.altitude!).toLocaleString()} ft`}
        </div>
      </div>

      {/* Responsive SVG Chart */}
      <div ref={containerRef} className="relative w-full overflow-hidden select-none">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          onMouseLeave={() => setHoveredPoint(null)}
        >
          <defs>
            <linearGradient id="altitudeGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#57B7C7" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#57B7C7" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          <line
            x1={padLeft}
            y1={padTop}
            x2={width - padRight}
            y2={padTop}
            stroke="#2A2C2B"
            strokeWidth="1"
            strokeDasharray="2,2"
          />
          <line
            x1={padLeft}
            y1={padTop + chartH / 2}
            x2={width - padRight}
            y2={padTop + chartH / 2}
            stroke="#2A2C2B"
            strokeWidth="1"
            strokeDasharray="2,2"
          />
          <line
            x1={padLeft}
            y1={padTop + chartH}
            x2={width - padRight}
            y2={padTop + chartH}
            stroke="#2A2C2B"
            strokeWidth="1"
          />

          {/* Y-axis Labels */}
          <text
            x={padLeft - 6}
            y={padTop + 3}
            textAnchor="end"
            className="fill-muted-foreground text-[8px] font-mono"
          >
            {maxAlt >= 1000 ? `${Math.round(maxAlt / 1000)}k` : maxAlt}
          </text>
          <text
            x={padLeft - 6}
            y={padTop + chartH / 2 + 3}
            textAnchor="end"
            className="fill-muted-foreground text-[8px] font-mono"
          >
            {Math.round((maxAlt + minAlt) / 2000)}k
          </text>
          <text
            x={padLeft - 6}
            y={padTop + chartH + 3}
            textAnchor="end"
            className="fill-muted-foreground text-[8px] font-mono"
          >
            {minAlt >= 1000 ? `${Math.round(minAlt / 1000)}k` : minAlt}
          </text>

          {/* X-axis Labels */}
          {minTime !== maxTime && (
            <>
              <text
                x={padLeft}
                y={height - 4}
                textAnchor="start"
                className="fill-muted-foreground text-[8px] font-mono"
              >
                {formatShortTime(minTime)}
              </text>
              <text
                x={width - padRight}
                y={height - 4}
                textAnchor="end"
                className="fill-muted-foreground text-[8px] font-mono"
              >
                {formatShortTime(maxTime)}
              </text>
            </>
          )}

          {/* Filled Area */}
          {areaD && <path d={areaD} fill="url(#altitudeGradient)" />}

          {/* Main Stroke Path */}
          {pathD && (
            <path
              d={pathD}
              fill="none"
              stroke="#57B7C7"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Hover Crosshair line */}
          {hoveredPoint && (
            <line
              x1={hoveredPoint.x}
              y1={padTop}
              x2={hoveredPoint.x}
              y2={padTop + chartH}
              stroke="#57B7C7"
              strokeWidth="1"
              strokeDasharray="2,2"
              opacity="0.7"
            />
          )}

          {/* Interactive Data Point Markers */}
          {processedPoints.map((p) => {
            const isHovered = hoveredPoint?.index === p.index;
            const isGeo = p.altitudeType === 'GEO';
            return (
              <g key={p.index}>
                {/* Hit area for mouse hover */}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="8"
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredPoint(p)}
                />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isHovered ? 4.5 : 2.5}
                  fill={isGeo ? '#D9A441' : '#57B7C7'}
                  stroke="#111312"
                  strokeWidth="1"
                  className="pointer-events-none transition-all duration-150"
                />
              </g>
            );
          })}
        </svg>

        {/* Floating Tooltip */}
        {hoveredPoint && (
          <div
            className="pointer-events-none absolute z-20 rounded border border-border bg-popover/95 px-2 py-1 shadow-none text-xs font-mono"
            style={{
              left: `${Math.min(Math.max(hoveredPoint.x, 60), width - 70)}px`,
              top: `${Math.max(4, hoveredPoint.y - 42)}px`,
              transform: 'translateX(-50%)',
            }}
          >
            <div className="font-semibold text-primary">
              {hoveredPoint.altitudeFt.toLocaleString()} ft
            </div>
            <div className="text-[9px] text-muted-foreground flex items-center gap-1">
              <span>{hoveredPoint.timeStr}</span>
              {hoveredPoint.altitudeType === 'GEO' ? (
                <span className="text-amber-400 font-semibold">(GPS)</span>
              ) : (
                <span className="text-slate-400">(Baro)</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
