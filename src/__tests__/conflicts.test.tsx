// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ConflictsDashboard } from '@/components/conflicts/ConflictsDashboard';
import type { ConflictEventRecord } from '@/types/conflicts';

const SAMPLE_EVENT: ConflictEventRecord = {
  id: 1,
  aircraftAIcao24: 'aa1001',
  aircraftACallsign: 'AIC101',
  aircraftBIcao24: 'bb2002',
  aircraftBCallsign: 'IGO202',
  horizontalSepNm: 2.4,
  verticalSepFt: 500,
  timeSkewSec: 2,
  trend: 'CONVERGING',
  closingRateKt: 620,
  severity: 'CRITICAL',
  confidence: 0.91,
  dataQuality: 'HIGH',
  status: 'ACTIVE',
  message: '[EXPERIMENTAL] AIC101 (AA1001) & IGO202 (BB2002): 2.4 NM horiz, 500 ft',
  midpointLat: 19.0,
  midpointLon: 72.82,
  aircraftALat: 19.0,
  aircraftALon: 72.8,
  aircraftBLat: 19.0,
  aircraftBLon: 72.84,
  detectedAt: Date.UTC(2026, 11, 26, 18, 0, 0),
  lastSeenAt: Date.UTC(2026, 11, 26, 18, 1, 0),
  acknowledged: false,
  acknowledgedAt: null,
};

describe('Phase 8 ConflictsDashboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders experimental label, separation metrics, and supports acknowledgement', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/acknowledge') && init?.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            status: 'success',
            data: { ...SAMPLE_EVENT, acknowledged: true, acknowledgedAt: Date.now() },
          }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          status: 'success',
          experimental: true,
          disclaimer: 'Experimental, non-operational proximity intelligence.',
          data: [SAMPLE_EVENT],
          activeCount: 1,
          unacknowledgedCount: 1,
          pagination: { limit: 50, offset: 0, total: 1, hasMore: false },
        }),
      } as Response);
    });

    global.fetch = fetchMock;

    render(<ConflictsDashboard />);

    await screen.findByText('Experimental · Non-Operational');
    expect(screen.getByText('2.4 NM')).toBeDefined();
    expect(screen.getByText('500 ft')).toBeDefined();
    expect(screen.getByText(/HIGH QUALITY · 91% CONF/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge conflict 1' }));

    await waitFor(() => {
      expect(screen.getByText('Acknowledged')).toBeDefined();
    });
  });

  it('renders empty state cleanly when no events exist', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'success',
        experimental: true,
        disclaimer: 'Experimental, non-operational proximity intelligence.',
        data: [],
        activeCount: 0,
        unacknowledgedCount: 0,
        pagination: { limit: 50, offset: 0, total: 0, hasMore: false },
      }),
    } as Response);

    render(<ConflictsDashboard />);

    await screen.findByText('No experimental proximity events recorded');
  });
});
