import { AppShell } from '@/components/layout/AppShell';
import { ConflictsDashboard } from '@/components/conflicts/ConflictsDashboard';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Conflicts — SKYGRID',
  description: 'Experimental, non-operational multi-aircraft correlation and proximity analysis.',
};

export default function ConflictsPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Conflicts (Experimental)">
      <ConflictsDashboard />
    </AppShell>
  );
}
