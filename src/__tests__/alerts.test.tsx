// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { AlertsDashboard } from '@/components/alerts/AlertsDashboard';
import type { AlertRecord, AlertRule, ApiAlertsResponse, ApiAlertRulesResponse } from '@/types/alerts';

function makeAlert(overrides: Partial<AlertRecord> = {}): AlertRecord {
  return {
    id: 1,
    aircraftIcao24: 'aa1001',
    callsign: 'AIC101',
    zoneId: 'zone-1',
    zoneName: 'Mumbai TMA',
    type: 'ZONE_ENTRY',
    severity: 'WARNING',
    message: 'AIC101 (AA1001) entered zone "Mumbai TMA"',
    latitude: 19.0512,
    longitude: 72.8534,
    occurredAt: Date.UTC(2026, 11, 26, 12, 30, 0),
    acknowledged: false,
    acknowledgedAt: null,
    ...overrides,
  };
}

function makeRules(): AlertRule[] {
  return [
    {
      id: 'rule-high-altitude',
      type: 'HIGH_ALTITUDE',
      name: 'High Altitude',
      enabled: false,
      threshold: 40000,
      unit: 'ft',
      severity: 'WARNING',
      updatedAt: 1700000000000,
    },
    {
      id: 'rule-high-ground-speed',
      type: 'HIGH_GROUND_SPEED',
      name: 'High Ground Speed',
      enabled: true,
      threshold: 550,
      unit: 'kt',
      severity: 'WARNING',
      updatedAt: 1700000000000,
    },
  ];
}

function mockAlertsResponse(
  data: AlertRecord[],
  unacknowledgedCount = data.filter((a) => !a.acknowledged).length,
): ApiAlertsResponse {
  return {
    status: 'success',
    data,
    pagination: {
      limit: 50,
      offset: 0,
      total: data.length,
      hasMore: false,
    },
    unacknowledgedCount,
    timestamp: Date.now(),
  };
}

function mockRulesResponse(data: AlertRule[] = makeRules()): ApiAlertRulesResponse {
  return {
    status: 'success',
    count: data.length,
    note: 'User-configurable monitoring thresholds — not aviation regulations.',
    data,
    timestamp: Date.now(),
  };
}

function routeFetch(
  alertsHandler: () => Response | Promise<Response>,
  rulesHandler: () => Response | Promise<Response> = () =>
    ({ ok: true, json: async () => mockRulesResponse() } as Response),
) {
  return vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/alert-rules') && (!init?.method || init.method === 'GET')) {
      return Promise.resolve(rulesHandler());
    }
    return Promise.resolve(alertsHandler());
  });
}

describe('AlertsDashboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows loading state initially and renders zone + threshold alerts once loaded', async () => {
    let resolveFetch!: (val: Response) => void;
    const pendingPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });

    global.fetch = vi.fn((input: RequestInfo | URL) => {
      if (String(input).includes('/api/alert-rules')) {
        return Promise.resolve({ ok: true, json: async () => mockRulesResponse() } as Response);
      }
      return pendingPromise;
    });

    render(<AlertsDashboard />);
    expect(screen.getByLabelText('Loading alerts')).toBeDefined();

    await act(async () => {
      resolveFetch({
        ok: true,
        json: async () =>
          mockAlertsResponse([
            makeAlert({ id: 1 }),
            makeAlert({
              id: 2,
              aircraftIcao24: 'bb2002',
              callsign: null,
              zoneId: null,
              zoneName: null,
              ruleId: 'rule-high-altitude',
              type: 'HIGH_ALTITUDE',
              severity: 'CRITICAL',
              observedValue: 42500,
              thresholdValue: 40000,
              unit: 'ft',
              message: 'BB2002 altitude 42,500 ft exceeded threshold 40,000 ft',
              acknowledged: true,
              acknowledgedAt: Date.UTC(2026, 11, 26, 12, 35, 0),
            }),
          ]),
      } as Response);
    });

    expect(screen.getByText('AIC101 (AA1001) entered zone "Mumbai TMA"')).toBeDefined();
    expect(screen.getByText('BB2002 altitude 42,500 ft exceeded threshold 40,000 ft')).toBeDefined();
    expect(screen.getByText('ZONE ENTRY')).toBeDefined();
    expect(screen.getByText('HIGH ALTITUDE')).toBeDefined();
    expect(screen.getByText('42,500 ft')).toBeDefined();
    expect(screen.getByText('40,000 ft')).toBeDefined();
    expect(screen.getByText('1 unacknowledged')).toBeDefined();
    expect(screen.getAllByText(/19\.0512°N, 72\.8534°E/).length).toBe(2);
  });

  it('renders empty state when there are no alerts', async () => {
    global.fetch = routeFetch(() => ({ ok: true, json: async () => mockAlertsResponse([]) } as Response));

    render(<AlertsDashboard />);

    await waitFor(() => {
      expect(screen.getByText('No alerts recorded yet')).toBeDefined();
    });
  });

  it('renders error state and supports retry', async () => {
    let alertCalls = 0;
    global.fetch = routeFetch(() => {
      alertCalls += 1;
      if (alertCalls === 1) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ status: 'error', message: 'Failed to retrieve alerts' }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => mockAlertsResponse([makeAlert({ id: 10 })]),
      } as Response;
    });

    render(<AlertsDashboard />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeDefined();
      expect(screen.getByText('Failed to retrieve alerts')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByText('AIC101 (AA1001) entered zone "Mumbai TMA"')).toBeDefined();
    });
  });

  it('passes type, severity, and acknowledgement filters to the API', async () => {
    const fetchMock = routeFetch(() => ({ ok: true, json: async () => mockAlertsResponse([]) } as Response));
    global.fetch = fetchMock;

    render(<AlertsDashboard />);

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/api/alerts'))).toBe(true);
    });

    const getLastAlertUrl = () => {
      const alertCalls = fetchMock.mock.calls.filter((c) => {
        const u = String(c[0]);
        return u.includes('/api/alerts') && !u.includes('/api/alert-rules');
      });
      return String(alertCalls.at(-1)?.[0]);
    };

    fireEvent.change(screen.getByLabelText('Filter by alert type'), {
      target: { value: 'HIGH_ALTITUDE' },
    });
    await waitFor(() => {
      expect(getLastAlertUrl()).toContain('type=HIGH_ALTITUDE');
    });

    fireEvent.change(screen.getByLabelText('Filter by severity'), {
      target: { value: 'CRITICAL' },
    });
    await waitFor(() => {
      const url = getLastAlertUrl();
      expect(url).toContain('type=HIGH_ALTITUDE');
      expect(url).toContain('severity=CRITICAL');
    });

    fireEvent.change(screen.getByLabelText('Filter by acknowledgement status'), {
      target: { value: 'UNACK' },
    });
    await waitFor(() => {
      expect(getLastAlertUrl()).toContain('acknowledged=false');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      const url = getLastAlertUrl();
      expect(url).not.toContain('type=');
      expect(url).not.toContain('severity=');
      expect(url).not.toContain('acknowledged=');
    });
  });

  it('acknowledges an individual alert and updates state without reload', async () => {
    const alert = makeAlert({ id: 42 });
    const ackedAlert: AlertRecord = {
      ...alert,
      acknowledged: true,
      acknowledgedAt: Date.UTC(2026, 11, 26, 12, 40, 0),
    };

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/alert-rules')) {
        return Promise.resolve({ ok: true, json: async () => mockRulesResponse() } as Response);
      }
      if (init?.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'success', data: ackedAlert, unacknowledgedCount: 0 }),
        } as Response);
      }
      return Promise.resolve({ ok: true, json: async () => mockAlertsResponse([alert], 1) } as Response);
    });

    global.fetch = fetchMock;

    render(<AlertsDashboard />);

    const ackBtn = await screen.findByRole('button', { name: 'Acknowledge alert 42' });
    fireEvent.click(ackBtn);

    await waitFor(() => {
      expect(screen.getByText('0 unacknowledged')).toBeDefined();
      expect(screen.getByText(/Acknowledged at /)).toBeDefined();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/alerts/42/acknowledge',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('acknowledges all alerts and updates counts without reload', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/alert-rules')) {
        return Promise.resolve({ ok: true, json: async () => mockRulesResponse() } as Response);
      }
      if (init?.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'success', updated: 2, unacknowledgedCount: 0 }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: async () =>
          mockAlertsResponse(
            [makeAlert({ id: 1 }), makeAlert({ id: 2, aircraftIcao24: 'bb2002', callsign: 'IGO202' })],
            2,
          ),
      } as Response);
    });

    global.fetch = fetchMock;

    render(<AlertsDashboard />);

    await screen.findByText('2 unacknowledged');
    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge all alerts' }));

    await waitFor(() => {
      expect(screen.getByText('0 unacknowledged')).toBeDefined();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/alerts/acknowledge-all',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('renders threshold rules panel, validates threshold input, toggles and saves rules', async () => {
    const rules = makeRules();
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/alert-rules/rule-high-altitude') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        const updated: AlertRule = { ...rules[0]!, ...body };
        return Promise.resolve({ ok: true, json: async () => ({ status: 'success', data: updated }) } as Response);
      }
      if (url.includes('/api/alert-rules')) {
        return Promise.resolve({ ok: true, json: async () => mockRulesResponse(rules) } as Response);
      }
      return Promise.resolve({ ok: true, json: async () => mockAlertsResponse([]) } as Response);
    });

    global.fetch = fetchMock;

    render(<AlertsDashboard />);

    await screen.findByText(/User-configurable monitoring thresholds — not aviation regulations/);

    // Invalid threshold validation feedback
    const altInput = screen.getByLabelText('High Altitude threshold (ft)');
    fireEvent.change(altInput, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save High Altitude rule' }));
    expect(await screen.findByText('Threshold must be greater than 0')).toBeDefined();

    // Valid threshold save
    fireEvent.change(altInput, { target: { value: '38000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save High Altitude rule' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:3001/api/alert-rules/rule-high-altitude',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ threshold: 38000, unit: 'ft', severity: 'WARNING' }),
        }),
      );
    });

    // Toggle rule enabled
    fireEvent.click(screen.getByRole('switch', { name: 'Enable High Altitude rule' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:3001/api/alert-rules/rule-high-altitude',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ enabled: true }),
        }),
      );
    });
  });

  it('polls periodically and updates alerts list without overlapping requests', async () => {
    vi.useFakeTimers();

    let alertPollCount = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/alert-rules')) {
        return Promise.resolve({ ok: true, json: async () => mockRulesResponse() } as Response);
      }
      alertPollCount += 1;
      if (alertPollCount === 1) {
        return Promise.resolve({ ok: true, json: async () => mockAlertsResponse([makeAlert({ id: 1 })]) } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: async () =>
          mockAlertsResponse([
            makeAlert({ id: 2, callsign: 'UAE007', message: 'UAE007 (CC3003) entered zone "Mumbai TMA"' }),
            makeAlert({ id: 1 }),
          ]),
      } as Response);
    });

    global.fetch = fetchMock;

    render(<AlertsDashboard />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(alertPollCount).toBe(1);
    expect(screen.getByText('AIC101 (AA1001) entered zone "Mumbai TMA"')).toBeDefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });

    expect(alertPollCount).toBe(2);
    expect(screen.getByText('UAE007 (CC3003) entered zone "Mumbai TMA"')).toBeDefined();
  });
});
