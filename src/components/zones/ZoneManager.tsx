'use client';

import { useState } from 'react';
import { Plus, Trash2, Eye, EyeOff, MapPin } from 'lucide-react';
import type { MonitoringZone } from '@/types/analytics';
import type { UseZonesReturn } from '@/hooks/useZones';

interface ZoneManagerProps {
  zones: MonitoringZone[];
  addZone: UseZonesReturn['addZone'];
  removeZone: UseZonesReturn['removeZone'];
  toggle: UseZonesReturn['toggle'];
}

const FIELD_CLASS =
  'w-full rounded-[3px] border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500/40';

const emptyForm = () => ({ name: '', south: '', west: '', north: '', east: '' });

export function ZoneManager({ zones, addZone, removeZone, toggle }: ZoneManagerProps) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm());
  const [formError, setFormError] = useState<string | null>(null);

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    setFormError(null);
  };

  function handleAdd() {
    const name = form.name.trim();
    const south = parseFloat(form.south);
    const west = parseFloat(form.west);
    const north = parseFloat(form.north);
    const east = parseFloat(form.east);

    if (!name) return setFormError('Zone name is required');
    if ([south, west, north, east].some(isNaN))
      return setFormError('All coordinate fields must be numbers');
    if (south >= north) return setFormError('South must be less than North');
    if (west >= east) return setFormError('West must be less than East');
    if (south < -90 || north > 90) return setFormError('Latitude must be between −90 and 90');
    if (west < -180 || east > 180) return setFormError('Longitude must be between −180 and 180');

    addZone({ name, south, west, north, east });
    setForm(emptyForm());
    setShowForm(false);
    setFormError(null);
  }

  function handleCancel() {
    setForm(emptyForm());
    setFormError(null);
    setShowForm(false);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Zone list */}
      {zones.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <MapPin className="h-7 w-7 text-slate-600" aria-hidden />
          <p className="text-xs text-slate-500">No monitoring zones defined</p>
        </div>
      )}

      {zones.map((z) => (
        <div
          key={z.id}
          className={[
            'flex items-center justify-between gap-2 rounded-[3px] border px-3 py-2.5 transition-colors',
            z.enabled
              ? 'border-cyan-500/30 bg-cyan-500/5'
              : 'border-slate-700/50 bg-slate-800/30 opacity-60',
          ].join(' ')}
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-200 truncate">{z.name}</p>
            <p className="text-[10px] font-mono text-slate-500 mt-0.5">
              {z.south.toFixed(2)},{z.west.toFixed(2)} → {z.north.toFixed(2)},{z.east.toFixed(2)}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => toggle(z.id)}
              className="p-1.5 rounded hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors"
              aria-label={z.enabled ? 'Disable zone' : 'Enable zone'}
            >
              {z.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>
            <button
              onClick={() => removeZone(z.id)}
              className="p-1.5 rounded hover:bg-red-500/20 text-slate-500 hover:text-red-400 transition-colors"
              aria-label="Delete zone"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ))}

      {/* Add zone form */}
      {showForm ? (
        <div className="rounded-[3px] border border-slate-700 bg-slate-800/60 p-4 space-y-3">
          <p className="text-xs font-semibold text-slate-300">New Monitoring Zone</p>

          <input
            className={FIELD_CLASS}
            placeholder="Zone name"
            value={form.name}
            onChange={set('name')}
            aria-label="Zone name"
            autoFocus
          />

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-slate-500 mb-1 block">South (lat)</label>
              <input className={FIELD_CLASS} placeholder="e.g. 18.0" value={form.south} onChange={set('south')} aria-label="South latitude" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 mb-1 block">West (lon)</label>
              <input className={FIELD_CLASS} placeholder="e.g. 72.0" value={form.west} onChange={set('west')} aria-label="West longitude" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 mb-1 block">North (lat)</label>
              <input className={FIELD_CLASS} placeholder="e.g. 20.0" value={form.north} onChange={set('north')} aria-label="North latitude" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 mb-1 block">East (lon)</label>
              <input className={FIELD_CLASS} placeholder="e.g. 74.0" value={form.east} onChange={set('east')} aria-label="East longitude" />
            </div>
          </div>

          {formError && (
            <p className="text-[11px] text-red-400" role="alert">{formError}</p>
          )}

          <div className="flex gap-2">
            <button
              onClick={handleAdd}
              className="flex-1 rounded-[3px] bg-cyan-500/20 border border-cyan-500/40 py-1.5 text-xs font-medium text-cyan-400 hover:bg-cyan-500/30 transition-colors"
            >
              Add Zone
            </button>
            <button
              onClick={handleCancel}
              className="flex-1 rounded-[3px] border border-slate-700 py-1.5 text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-700 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center justify-center gap-2 rounded-[3px] border border-dashed border-slate-700 py-2.5 text-xs text-slate-500 hover:border-cyan-500/50 hover:text-cyan-400 transition-colors"
          aria-label="Add monitoring zone"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add Zone
        </button>
      )}
    </div>
  );
}
