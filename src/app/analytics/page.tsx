import { AppShell } from '@/components/layout/AppShell';
import { AnalyticsDashboard } from '@/components/analytics/AnalyticsDashboard';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Analytics — SKYGRID',
  description: 'Historical airspace analytics, traffic heatmaps, and altitude/speed distributions.',
};

export default function AnalyticsPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Analytics">
      <AnalyticsDashboard />
    </AppShell>
  );
}
