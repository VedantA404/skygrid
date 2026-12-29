'use client';

import { ZoomIn, ZoomOut, Crosshair } from 'lucide-react';

interface MapControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}

export function MapControls({ onZoomIn, onZoomOut, onReset }: MapControlsProps) {
  const btnClass =
    'flex h-8 w-8 items-center justify-center rounded-[3px] border border-border bg-card text-muted-foreground hover:border-primary/60 hover:text-foreground transition-colors'; 

  return (
    <div className="absolute right-3 top-3 flex flex-col gap-1.5" aria-label="Map controls">
      <button onClick={onZoomIn} className={btnClass} aria-label="Zoom in" title="Zoom in">
        <ZoomIn className="h-4 w-4" />
      </button>
      <button onClick={onZoomOut} className={btnClass} aria-label="Zoom out" title="Zoom out">
        <ZoomOut className="h-4 w-4" />
      </button>
      <button onClick={onReset} className={btnClass} aria-label="Reset view" title="Reset view to Mumbai">
        <Crosshair className="h-4 w-4" />
      </button>
    </div>
  );
}
