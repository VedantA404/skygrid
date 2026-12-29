'use client';

import { useSearchParams } from 'next/navigation';
import { ReplayWorkspace } from './ReplayWorkspace';

export function ReplayPageClient() {
  const params = useSearchParams();
  const icao24 = params.get('icao24');
  const rawIncidentId = params.get('incidentId');
  const parsedId = rawIncidentId ? parseInt(rawIncidentId, 10) : NaN;
  const incidentId = Number.isFinite(parsedId) && parsedId > 0 ? parsedId : null;

  return <ReplayWorkspace initialIcao={icao24} initialIncidentId={incidentId} />;
}
