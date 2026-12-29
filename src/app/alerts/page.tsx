import { AppShell } from '@/components/layout/AppShell';
import { AlertsDashboard } from '@/components/alerts/AlertsDashboard';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Alerts — SKYGRID',
  description: 'Persistent monitoring zone entry and exit alerts for live aircraft tracking.',
};

export default function AlertsPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Alerts">
      <AlertsDashboard />
    </AppShell>
  );
}
