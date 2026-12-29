import { Suspense } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { ReplayPageClient } from '@/components/replay/ReplayPageClient';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Flight Replay — SKYGRID',
  description: 'Historical aircraft flight replay and investigation workspace.',
};

export default function ReplayPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Replay">
      <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading replay workspace…</div>}>
        <ReplayPageClient />
      </Suspense>
    </AppShell>
  );
}
