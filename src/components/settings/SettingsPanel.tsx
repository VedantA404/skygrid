'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { useSettings } from '@/lib/settings';
import { useWatchlist } from '@/lib/watchlist';
import { RotateCcw } from 'lucide-react';

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  id: string;
}

function ToggleRow({ label, description, checked, onChange, id }: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-border py-3.5 last:border-b-0">
      <div>
        <label htmlFor={id} className="block cursor-pointer text-[13px] font-medium text-foreground">{label}</label>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <button
        id={id}
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-[3px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          checked ? "border-primary/70 bg-primary/25" : "border-input bg-muted"
        )}
      >
        <span
          className={cn(
            "pointer-events-none inline-block h-3.5 w-3.5 transform rounded-[2px] transition duration-150 ease-in-out",
            checked ? "translate-x-[18px] bg-primary" : "translate-x-[2px] bg-muted-foreground"
          )}
        />
      </button>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border border-border bg-card">
      <h3 className="border-b border-border px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {title}
      </h3>
      <div className="px-4 py-1">{children}</div>
    </section>
  );
}

export function SettingsPanel() {
  const { settings, updateSettings, resetSettings } = useSettings();
  const { prefs, setBrowserNotifications, setToastsEnabled } = useWatchlist();
  const [browserNote, setBrowserNote] = useState<string | null>(null);

  const handleBrowserToggle = async (enabled: boolean) => {
    const result = await setBrowserNotifications(enabled);
    setBrowserNote(
      enabled && !result
        ? 'Browser notifications were not enabled — permission was denied or is unavailable in this browser. In-app toasts and the bell menu still work.'
        : null,
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-8">
      <div className="mb-6 border-b border-border pb-4">
        <h2 className="text-base font-semibold tracking-wide text-foreground">Settings</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Changes apply immediately and are saved automatically in this browser.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <Section title="Units & Map">
          <ToggleRow
            id="metric-units"
            label="Use Metric Units"
            description="Display altitudes in metres and speeds in km/h instead of feet and knots."
            checked={settings.metricUnits}
            onChange={(v) => updateSettings({ metricUnits: v })}
          />
          <ToggleRow
            id="dark-map"
            label="Dark Map Style"
            description="Use the dark theme for the airspace map. Turn off for a light basemap."
            checked={settings.darkMap}
            onChange={(v) => updateSettings({ darkMap: v })}
          />
        </Section>

        <Section title="Dashboard Defaults">
          <ToggleRow
            id="show-labels"
            label="Show Callsign Labels"
            description="Show callsign labels on aircraft markers on the dashboard map."
            checked={settings.showLabels}
            onChange={(v) => updateSettings({ showLabels: v })}
          />
          <ToggleRow
            id="show-ground-traffic"
            label="Show Ground Traffic"
            description="Show aircraft on the ground on the dashboard map."
            checked={settings.showGroundTraffic}
            onChange={(v) => updateSettings({ showGroundTraffic: v })}
          />
        </Section>

        <Section title="Watchlist Notifications">
          <ToggleRow
            id="notification-toasts"
            label="In-App Toasts"
            description="Show a toast when a watched aircraft takes off, lands, enters or exits a zone, changes altitude sharply, or drops out of the feed."
            checked={prefs.toastsEnabled}
            onChange={setToastsEnabled}
          />
          <ToggleRow
            id="browser-notifications"
            label="Browser Notifications"
            description="Also send operating-system notifications for watchlist events while SKYGRID is open. Turning this on asks your browser for permission; nothing is sent when the tab is closed."
            checked={prefs.browserNotifications}
            onChange={handleBrowserToggle}
          />
          {browserNote && (
            <p className="border-t border-border py-3 text-xs leading-relaxed text-amber-400">
              {browserNote}
            </p>
          )}
        </Section>
      </div>

      <button
        onClick={resetSettings}
        className="mt-4 flex items-center gap-1.5 rounded-[3px] border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
        Reset to defaults
      </button>
    </div>
  );
}
