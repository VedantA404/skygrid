// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { IncidentsDashboard } from '@/components/incidents/IncidentsDashboard';
import type { IncidentDetail, IncidentRecord } from '@/types/incidents';

const SAMPLE_INCIDENT: IncidentRecord = {
  id: 1,
  aircraftIcao24: 'aa1001',
  callsign: 'AIC101',
  zoneId: 'z1',
  zoneName: 'Mumbai TMA',
  title: 'AIC101 (AA1001) activity in Mumbai TMA',
  severity: 'CRITICAL',
  status: 'OPEN',
  alertCount: 2,
  firstAlertAt: Date.UTC(2026, 11, 26, 12, 0, 0),
  lastAlertAt: Date.UTC(2026, 11, 26, 12, 10, 0),
  createdAt: Date.UTC(2026, 11, 26, 12, 0, 0),
  updatedAt: Date.UTC(2026, 11, 26, 12, 10, 0),
};

const SAMPLE_DETAIL: IncidentDetail = {
  ...SAMPLE_INCIDENT,
  alerts: [
    {
      id: 11,
      aircraftIcao24: 'aa1001',
      callsign: 'AIC101',
      zoneId: 'z1',
      zoneName: 'Mumbai TMA',
      type: 'ZONE_ENTRY',
      severity: 'WARNING',
      message: 'AIC101 (AA1001) entered zone "Mumbai TMA"',
      latitude: 19.05,
      longitude: 72.85,
      occurredAt: Date.UTC(2026, 11, 26, 12, 0, 0),
      acknowledged: false,
      acknowledgedAt: null,
    },
  ],
  history: [],
};

describe('IncidentsDashboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders incidents, opens detail timeline, and updates status', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/incidents/1/status') && init?.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            status: 'success',
            data: { ...SAMPLE_INCIDENT, status: 'INVESTIGATING' },
          }),
        } as Response);
      }
      if (url.includes('/api/incidents/1')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'success', data: SAMPLE_DETAIL }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          status: 'success',
          data: [SAMPLE_INCIDENT],
          counts: { open: 1, investigating: 0, resolved: 0, dismissed: 0 },
          pagination: { limit: 50, offset: 0, total: 1, hasMore: false },
        }),
      } as Response);
    });

    global.fetch = fetchMock;

    render(<IncidentsDashboard />);

    const card = await screen.findByText('AIC101 (AA1001) activity in Mumbai TMA');
    fireEvent.click(card);

    await screen.findByText('AIC101 (AA1001) entered zone "Mumbai TMA"');

    fireEvent.change(screen.getByLabelText('Update incident status'), {
      target: { value: 'INVESTIGATING' },
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:3001/api/incidents/1/status',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ status: 'INVESTIGATING' }),
        }),
      );
    });
  });

  it('filters by search and exposes CSV/JSON export links', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'success',
        data: [],
        counts: { open: 0, investigating: 0, resolved: 0, dismissed: 0 },
        pagination: { limit: 50, offset: 0, total: 0, hasMore: false },
      }),
    } as Response);
    global.fetch = fetchMock;

    render(<IncidentsDashboard />);

    await screen.findByText('No incidents found');

    fireEvent.change(screen.getByLabelText('Search incidents'), {
      target: { value: 'AIC101' },
    });

    await waitFor(() => {
      expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('search=AIC101');
    });

    expect(screen.getByText('Export CSV').getAttribute('href')).toContain('format=csv');
    expect(screen.getByText('Export JSON').getAttribute('href')).toContain('format=json');
  });
});
