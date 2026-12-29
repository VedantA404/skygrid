'use client';

import React, { useState, useMemo, useRef } from 'react';
import { AircraftHistoryPoint } from '@/types/aircraft';
import { msToKnots } from '@/lib/units';
import { cn } from '@/lib/utils';

interface SpeedChartProps {
  points: AircraftHistoryPoint[];
  isLoading?: boolean;
  className?: string;
}

interface ProcessedSpeedPoint {
  index: number;
  timeSec: number;
  timeStr: string;
  speedKnots: number;
  x: number;
  y: number;
}

export function SpeedChart({ points, isLoading, className }: SpeedChartProps) {
  const [hoveredPoint, setHoveredPoint] = useState<ProcessedSpeedPoint | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Filter and normalize valid speed points
  const validPoints = useMemo(() => {
    return points
      .filter((p) => typeof p.velocity === 'number' && Number.isFinite(p.velocity) && p.velocity >= 0)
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

  const { processedPoints, minSpd, maxSpd, minTime, maxTime, pathD, areaD } = useMemo(() => {
    if (validPoints.length === 0) {
      return {
        processedPoints: [],
        minSpd: 0,
        maxSpd: 0,
        minTime: 0,
        maxTime: 0,
        pathD: '',
        areaD: '',
      };
    }

    const speeds = validPoints.map((p) => msToKnots(p.velocity!));
    let rawMinSpd = Math.min(...speeds);
    let rawMaxSpd = Math.max(...speeds);

    // Provide margin if flat
    if (rawMinSpd === rawMaxSpd) {
      rawMinSpd = Math.max(0, rawMinSpd - 50);
      rawMaxSpd = rawMaxSpd + 50;
    } else {
      const spdPadding = Math.max(20, (rawMaxSpd - rawMinSpd) * 0.1);
      rawMinSpd = Math.max(0, Math.floor((rawMinSpd - spdPadding) / 50) * 50);
      rawMaxSpd = Math.ceil((rawMaxSpd + spdPadding) / 50) * 50;
    }

    const minT = validPoints[0]!.timestamp;
    const maxT = validPoints[validPoints.length - 1]!.timestamp;
    const timeSpan = Math.max(1, maxT - minT);
    const spdSpan = Math.max(1, rawMaxSpd - rawMinSpd);

    const pts: ProcessedSpeedPoint[] = validPoints.map((p, idx) => {
      const spdKnots = msToKnots(p.velocity!);
      const x =
        validPoints.length === 1
          ? padLeft + chartW / 2
          : padLeft + ((p.timestamp - minT) / timeSpan) * chartW;
      const y = padTop + chartH - ((spdKnots - rawMinSpd) / spdSpan) * chartH;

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
        speedKnots: spdKnots,
        x,
        y,
      };
    });

    if (pts.length === 1) {
      return {
        processedPoints: pts,
        minSpd: rawMinSpd,
        maxSpd: rawMaxSpd,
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
      minSpd: rawMinSpd,
      maxSpd: rawMaxSpd,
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

  if (isLoading) {
    return (
      <div className={cn('h-36 rounded border border-border/50 bg-card/40 p-3 flex flex-col justify-center items-center', className)}>
        <div className="h-4 w-4 animate-spin rounded-[3px] border-2 border-sky-400 border-t-transparent" />
        <span className="mt-2 font-mono text-[10px] text-muted-foreground">Loading speed history…</span>
      </div>
    );
  }

  if (validPoints.length === 0) {
    return (
      <div className={cn('h-28 rounded border border-dashed border-border/60 bg-card/20 p-3 flex flex-col justify-center items-center text-center', className)}>
        <span className="font-mono text-[10px] text-muted-foreground">No speed readings recorded in this window</span>
      </div>
    );
  }

  return (
    <div className={cn('relative rounded-[3px] border border-border/60 bg-card/50 p-2.5', className)}>
      {/* Chart Header */}
      <div className="flex items-center justify-between mb-1.5 px-0.5">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Ground Speed Profile
        </span>
        <div className="font-mono text-[10px] text-sky-400">
          {validPoints.length > 0 && `${msToKnots(validPoints[validPoints.length - 1]!.velocity!).toLocaleString()} kt`}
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
            <linearGradient id="speedGradient" x1="0" y1="0" x2="0" y2="1">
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
            {maxSpd} kt
          </text>
          <text
            x={padLeft - 6}
            y={padTop + chartH / 2 + 3}
            textAnchor="end"
            className="fill-muted-foreground text-[8px] font-mono"
          >
            {Math.round((maxSpd + minSpd) / 2)} kt
          </text>
          <text
            x={padLeft - 6}
            y={padTop + chartH + 3}
            textAnchor="end"
            className="fill-muted-foreground text-[8px] font-mono"
          >
            {minSpd} kt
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
          {areaD && <path d={areaD} fill="url(#speedGradient)" />}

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
                  fill="#57B7C7"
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
            <div className="font-semibold text-sky-400">
              {hoveredPoint.speedKnots.toLocaleString()} kt
            </div>
            <div className="text-[9px] text-muted-foreground">
              {hoveredPoint.timeStr}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
