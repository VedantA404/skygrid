import { AppShell } from '@/components/layout/AppShell';
import { getAppMode } from '@/lib/appMode';
import { SettingsPanel } from '@/components/settings/SettingsPanel';

export default function SettingsPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Settings">
      <SettingsPanel />
    </AppShell>
  );
}
