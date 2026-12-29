// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { InvestigationsDashboard } from '@/components/investigations/InvestigationsDashboard';
import { InvestigationDetailWorkspace } from '@/components/investigations/InvestigationDetailWorkspace';

const SAMPLE_CASE = {
  id: 1,
  caseRef: 'SKY-2026-0001',
  title: 'Mumbai TMA Review',
  description: 'Reviewing recent high-altitude alerts',
  status: 'OPEN',
  priority: 'HIGH',
  tags: ['tma'],
  createdAt: Date.UTC(2026, 11, 26, 19, 0, 0),
  updatedAt: Date.UTC(2026, 11, 26, 19, 5, 0),
  closedAt: null,
  evidenceCount: 1,
  noteCount: 1,
};

describe('Phase 9 Investigations UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders dashboard, empty state, and creates a new case', async () => {
    let created = false;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        created = true;
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'success', data: SAMPLE_CASE }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          status: 'success',
          data: created ? [SAMPLE_CASE] : [],
          counts: created
            ? { total: 1, open: 1, inProgress: 0, underReview: 0, closed: 0, archived: 0 }
            : { total: 0, open: 0, inProgress: 0, underReview: 0, closed: 0, archived: 0 },
          pagination: { limit: 100, offset: 0, total: created ? 1 : 0, hasMore: false },
        }),
      } as Response);
    });
    global.fetch = fetchMock;

    render(<InvestigationsDashboard />);
    await screen.findByText('No investigation cases yet');

    fireEvent.click(screen.getByText('New Case'));
    fireEvent.change(screen.getByLabelText('Investigation title'), {
      target: { value: 'Mumbai TMA Review' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Case' }));

    await waitFor(() => {
      expect(screen.getByText('SKY-2026-0001')).toBeDefined();
      expect(screen.getByText('Mumbai TMA Review')).toBeDefined();
    });
  });

  it('renders detail workspace tabs including summary and report exports', async () => {
    global.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/evidence')) {
        return Promise.resolve({ ok: true, json: async () => ({ status: 'success', data: [] }) } as Response);
      }
      if (url.endsWith('/notes')) {
        return Promise.resolve({ ok: true, json: async () => ({ status: 'success', data: [] }) } as Response);
      }
      if (url.endsWith('/timeline')) {
        return Promise.resolve({ ok: true, json: async () => ({ status: 'success', data: [] }) } as Response);
      }
      if (url.endsWith('/activity')) {
        return Promise.resolve({ ok: true, json: async () => ({ status: 'success', data: [] }) } as Response);
      }
      if (url.endsWith('/summary')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            status: 'success',
            data: {
              caseRef: 'SKY-2026-0001',
              generatedAt: '2026-12-26 19:00:00 UTC',
              overview: 'Investigation overview text.',
              aircraftInvolved: ['AA1001'],
              observationPeriod: { startUtc: null, endUtc: null },
              recordedActivity: [],
              flightIntelligenceMetrics: [],
              associatedAlerts: [],
              associatedIncidents: [],
              detectedPatterns: [],
              experimentalProximityCorrelations: [],
              dataQualityAndLimitations: ['Limited evidence attached.'],
              analystNotesSummary: [],
              unresolvedQuestions: ['Review pending.'],
              experimentalDisclaimer: 'EXPERIMENTAL and NON-OPERATIONAL.',
            },
          }),
        } as Response);
      }
      return Promise.resolve({ ok: true, json: async () => ({ status: 'success', data: SAMPLE_CASE }) } as Response);
    });

    render(<InvestigationDetailWorkspace caseId={1} />);

    await screen.findByText('SKY-2026-0001');
    fireEvent.click(screen.getByRole('button', { name: 'Summary' }));
    expect(screen.getByText('EXPERIMENTAL and NON-OPERATIONAL.')).toBeDefined();
    expect(screen.getByText('Limited evidence attached.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Report & Exports' }));
    expect(screen.getByText('Open Print-Ready HTML / PDF').getAttribute('href')).toContain('format=html');
    expect(screen.getByText('Export Evidence CSV').getAttribute('href')).toContain('format=evidence-csv');
    expect(screen.getByText('Export Timeline CSV').getAttribute('href')).toContain('format=timeline-csv');
  });
});
