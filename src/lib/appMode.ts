import { AppMode } from '@/types/aircraft';

/**
 * Determine the current application mode from the environment.
 * Returns 'DEMO' in Phase 1 since no live backend is present.
 */
export function getAppMode(): AppMode {
  const raw = process.env.NEXT_PUBLIC_APP_MODE;
  if (raw === 'live') return 'LIVE';
  return 'DEMO';
}
