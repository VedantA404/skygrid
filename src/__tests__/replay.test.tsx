// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { findNearestWaypointIndex } from '@/types/replay';
import { ReplayWorkspace } from '@/components/replay/ReplayWorkspace';

// Mock MapView since MapLibre GL requires WebGL in a real browser
vi.mock('@/components/map/MapView', () => ({
  MapView: ({
    aircraft,
    historyPoints,
  }: {
    aircraft: Array<{ callsign: string }>;
    historyPoints?: Array<unknown>;
  }) => (
    <div data-testid="mock-map">
      <span data-testid="map-callsign">{aircraft[0]?.callsign ?? 'none'}</span>
      <span data-testid="map-trail-count">{historyPoints?.length ?? 0}</span>
    </div>
  ),
}));

const BASE_TS = 1700000000;

function makeReplayPayload(icao = 'aa1001', empty = false) {
  const positions = empty
    ? []
    : [
        {
          timestamp: BASE_TS,
          recordedAt: BASE_TS * 1000,
          latitude: 19.0,
          longitude: 72.8,
          altitude: 9144,
          barometricAltitude: 9144,
          geometricAltitude: null,
          altitudeType: 'BARO' as const,
          heading: 90,
          velocity: 200,
          verticalRate: 5,
          onGround: false,
          callsign: 'AIC101',
          originCountry: 'India',
        },
        {
          timestamp: BASE_TS + 60,
          recordedAt: (BASE_TS + 60) * 1000,
          latitude: 19.02,
          longitude: 72.85,
          altitude: 9400,
          barometricAltitude: 9400,
          geometricAltitude: null,
          altitudeType: 'BARO' as const,
          heading: 95,
          velocity: 210,
          verticalRate: 0,
          onGround: false,
          callsign: 'AIC101',
          originCountry: 'India',
        },
        {
          timestamp: BASE_TS + 660,
          recordedAt: (BASE_TS + 660) * 1000,
          latitude: 19.1,
          longitude: 72.95,
          altitude: 9500,
          barometricAltitude: 9500,
          geometricAltitude: null,
          altitudeType: 'BARO' as const,
          heading: 100,
          velocity: null,
          verticalRate: null,
          onGround: false,
          callsign: 'AIC101',
          originCountry: 'India',
        },
      ];

  return {
    status: 'success',
    icao24: icao,
    callsign: empty ? null : 'AIC101',
    windowSeconds: 3600,
    gapThresholdSec: 300,
    positions,
    gaps: empty
      ? []
      : [{ afterIndex: 1, fromTimestamp: BASE_TS + 60, toTimestamp: BASE_TS + 660, durationSec: 600 }],
    events: empty
      ? []
      : [
          {
            id: 'alert-1',
            kind: 'ALERT',
            type: 'ZONE_ENTRY',
            severity: 'WARNING',
            timestamp: BASE_TS + 660,
            title: 'ZONE ENTRY',
            detail: 'AIC101 entered Mumbai TMA',
          },
        ],
    incidents: [],
    patternAnalysis: {
      dataQuality: empty ? 'INSUFFICIENT' : 'MEDIUM',
      sampleCount: positions.length,
      airborneSampleCount: positions.length,
      validSegments: empty ? 0 : 1,
      gapCount: empty ? 0 : 1,
      spanSeconds: empty ? 0 : 660,
      telemetryCoverage: { altitudePct: 100, velocityPct: 67, headingPct: 100, verticalRatePct: 67 },
      patterns: [],
      disclaimer: 'Heuristic monitoring patterns.',
    },
    pagination: { limit: 1000, offset: 0, total: positions.length, hasMore: false },
  };
}

describe('Phase 7 ReplayWorkspace', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('correlates timestamps to nearest recorded waypoint index', () => {
    const pts = makeReplayPayload().positions;
    expect(findNearestWaypointIndex([], BASE_TS)).toBe(-1);
    expect(findNearestWaypointIndex(pts, BASE_TS + 5)).toBe(0);
    expect(findNearestWaypointIndex(pts, BASE_TS + 55)).toBe(1);
    expect(findNearestWaypointIndex(pts, BASE_TS + 650)).toBe(2);
  });

  it('renders replay controls, progressive trail, gaps, and event jump', async () => {
    global.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/replay/aircraft')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            status: 'success',
            count: 1,
            data: [
              {
                icao24: 'aa1001',
                callsign: 'AIC101',
                positionCount: 3,
                firstTimestamp: BASE_TS,
                lastTimestamp: BASE_TS + 660,
              },
            ],
          }),
        } as Response);
      }
      return Promise.resolve({ ok: true, json: async () => makeReplayPayload('aa1001') } as Response);
    });

    render(<ReplayWorkspace initialIcao="aa1001" />);

    await screen.findByText('1 / 3');
    expect(screen.getByTestId('map-trail-count').textContent).toBe('1');
    expect(screen.getByText('1 gap detected')).toBeDefined();

    // Jump to end reveals all 3 waypoints
    fireEvent.click(screen.getByRole('button', { name: 'Jump to end' }));
    expect(screen.getByText('3 / 3')).toBeDefined();
    expect(screen.getByTestId('map-trail-count').textContent).toBe('3');

    // Jump to start
    fireEvent.click(screen.getByRole('button', { name: 'Jump to beginning' }));
    expect(screen.getByText('1 / 3')).toBeDefined();

    // Click correlated event jumps straight to nearest waypoint (index 2 -> 3 / 3)
    fireEvent.click(screen.getByText('ZONE ENTRY'));
    expect(screen.getByText('3 / 3')).toBeDefined();
  });

  it('supports play/pause and playback speed changes', async () => {
    vi.useFakeTimers();

    global.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/replay/aircraft')) {
        return Promise.resolve({ ok: true, json: async () => ({ status: 'success', count: 0, data: [] }) } as Response);
      }
      return Promise.resolve({ ok: true, json: async () => makeReplayPayload('aa1001') } as Response);
    });

    render(<ReplayWorkspace initialIcao="aa1001" />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText('1 / 3')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Playback speed 2x' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(screen.getByText('2 / 3')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Pause replay' }));
  });

  it('shows empty state cleanly when aircraft has no recorded history', async () => {
    global.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/replay/aircraft')) {
        return Promise.resolve({ ok: true, json: async () => ({ status: 'success', count: 0, data: [] }) } as Response);
      }
      return Promise.resolve({ ok: true, json: async () => makeReplayPayload('dead01', true) } as Response);
    });

    render(<ReplayWorkspace initialIcao="dead01" />);

    await waitFor(() => {
      expect(screen.getByText('No recorded historical positions found')).toBeDefined();
    });
  });
});
