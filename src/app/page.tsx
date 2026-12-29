import { DashboardClient } from '@/components/dashboard/DashboardClient';

export default function DashboardPage() {
  // DashboardClient owns AppShell + dynamic connection state via useAircraftData hook.
  return <DashboardClient />;
}
