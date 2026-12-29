import { AppShell } from '@/components/layout/AppShell';
import { IncidentsDashboard } from '@/components/incidents/IncidentsDashboard';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Incidents — SKYGRID',
  description: 'Intelligent incident grouping, prioritization, timeline, and export.',
};

export default function IncidentsPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Incidents">
      <IncidentsDashboard />
    </AppShell>
  );
}
