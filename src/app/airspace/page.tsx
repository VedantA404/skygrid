import { AppShell } from '@/components/layout/AppShell';
import { AirspaceClient } from '@/components/airspace/AirspaceClient';
import { getAppMode } from '@/lib/appMode';

export default function AirspacePage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Airspace">
      <AirspaceClient />
    </AppShell>
  );
}
