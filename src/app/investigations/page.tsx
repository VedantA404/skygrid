import { AppShell } from '@/components/layout/AppShell';
import { InvestigationsDashboard } from '@/components/investigations/InvestigationsDashboard';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Investigations — SKYGRID',
  description: 'Airspace intelligence reports and persistent investigation case management.',
};

export default function InvestigationsPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Investigations">
      <InvestigationsDashboard />
    </AppShell>
  );
}
