import { AppShell } from '@/components/layout/AppShell';
import { WatchlistDashboard } from '@/components/watchlist/WatchlistDashboard';
import { getAppMode } from '@/lib/appMode';

export const metadata = {
  title: 'Watchlist — SKYGRID',
  description:
    'Pinned aircraft with live status and transition notifications for takeoffs, landings, zone entries, and lost contact.',
};

export default function WatchlistPage() {
  const mode = getAppMode();
  return (
    <AppShell mode={mode} pageTitle="Watchlist">
      <WatchlistDashboard />
    </AppShell>
  );
}
