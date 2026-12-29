import { Suspense } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { InvestigationDetailWorkspace } from '@/components/investigations/InvestigationDetailWorkspace';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Investigation Case — SKYGRID',
  description: 'Detailed airspace investigation case, evidence register, timeline, and reports.',
};

async function InvestigationDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const parsed = parseInt(id, 10);
  return <InvestigationDetailWorkspace caseId={Number.isInteger(parsed) && parsed > 0 ? parsed : 0} />;
}

export default function InvestigationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const mode = getAppMode();
  return (
    <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading investigation…</div>}>
      <AppShell mode={mode} pageTitle="Investigation">
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading investigation…</div>}>
          <InvestigationDetailLoader params={params} />
        </Suspense>
      </AppShell>
    </Suspense>
  );
}
