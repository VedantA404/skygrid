// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AircraftDetailPanel } from '@/components/aircraft/AircraftDetailPanel';
import type { AircraftDisplay, AircraftHistoryPoint } from '@/types/aircraft';

describe('AircraftDetailPanel Component', () => {
  const mockAircraft: AircraftDisplay = {
    icao24: 'aa1001',
    callsign: 'AIC101',
    originCountry: 'India',
    altitudeFt: 10000,
    altitudeType: 'BARO',
    speedKnots: 250,
    headingDeg: 90,
    verticalRateFpm: 500,
    onGround: false,
    latitude: 19.076,
    longitude: 72.877,
    lastContact: 1700000000,
    isDemo: false,
  };

  const mockHistoryPoints: AircraftHistoryPoint[] = [
    {
      timestamp: 1700000000,
      recordedAt: 1700000000000,
      latitude: 19.076,
      longitude: 72.877,
      altitude: 3048, // 10,000 ft
      barometricAltitude: 3048,
      geometricAltitude: null,
      altitudeType: 'BARO',
      heading: 90,
      velocity: 128.6, // ~250 kt
      verticalRate: 2.5, // ~492 fpm
      onGround: false,
      callsign: 'AIC101',
      originCountry: 'India',
    },
    {
      timestamp: 1700000060,
      recordedAt: 1700000060000,
      latitude: 19.100,
      longitude: 72.900,
      altitude: 3200, // ~10,499 ft
      barometricAltitude: 3200,
      geometricAltitude: null,
      altitudeType: 'BARO',
      heading: 90,
      velocity: 130.0,
      verticalRate: 2.5,
      onGround: false,
      callsign: 'AIC101',
      originCountry: 'India',
    },
  ];

  it('renders select prompt when no aircraft is selected', () => {
    render(<AircraftDetailPanel aircraft={null} onClose={vi.fn()} />);
    expect(screen.getByText('Select an aircraft to view details')).toBeDefined();
  });

  it('renders current telemetry and flight intelligence for selected aircraft', () => {
    render(
      <AircraftDetailPanel
        aircraft={mockAircraft}
        onClose={vi.fn()}
        historyPoints={mockHistoryPoints}
        historyLoading={false}
      />
    );

    expect(screen.getByText('AIC101')).toBeDefined();
    expect(screen.getByText('AA1001')).toBeDefined();
    expect(screen.getByText('Flight Intelligence')).toBeDefined();
    expect(screen.getByText('Recent Behavior')).toBeDefined();
    expect(screen.getByText('Climbing')).toBeDefined();
    expect(screen.getByText('Tracked Duration')).toBeDefined();
    expect(screen.getByText('Tracked Distance')).toBeDefined();
    expect(screen.getByText('Altitude Profile')).toBeDefined();
    expect(screen.getByText('Ground Speed Profile')).toBeDefined();
  });

  it('invokes onHistoryWindowChange when window button is clicked', () => {
    const handleWindowChange = vi.fn();
    render(
      <AircraftDetailPanel
        aircraft={mockAircraft}
        onClose={vi.fn()}
        historyPoints={mockHistoryPoints}
        historyWindow={3600}
        onHistoryWindowChange={handleWindowChange}
      />
    );

    const btn15m = screen.getByRole('button', { name: 'Show 15m history' });
    fireEvent.click(btn15m);
    expect(handleWindowChange).toHaveBeenCalledWith(900);

    const btn6h = screen.getByRole('button', { name: 'Show 6h history' });
    fireEvent.click(btn6h);
    expect(handleWindowChange).toHaveBeenCalledWith(21600);
  });

  it('handles empty history points gracefully with informative messaging', () => {
    render(
      <AircraftDetailPanel
        aircraft={mockAircraft}
        onClose={vi.fn()}
        historyPoints={[]}
        historyLoading={false}
      />
    );

    expect(screen.getAllByText('Insufficient data').length).toBeGreaterThan(0);
    expect(screen.getByText('No altitude readings recorded in this window')).toBeDefined();
    expect(screen.getByText('No speed readings recorded in this window')).toBeDefined();

  });

  it('displays loading indicator during history fetch', () => {
    render(
      <AircraftDetailPanel
        aircraft={mockAircraft}
        onClose={vi.fn()}
        historyPoints={[]}
        historyLoading={true}
      />
    );

    expect(screen.getByLabelText('Loading history')).toBeDefined();
  });

  it('updates display cleanly when aircraft selection changes', () => {
    const { rerender } = render(
      <AircraftDetailPanel
        aircraft={mockAircraft}
        onClose={vi.fn()}
        historyPoints={mockHistoryPoints}
      />
    );

    expect(screen.getByText('AIC101')).toBeDefined();

    const secondAircraft: AircraftDisplay = {
      ...mockAircraft,
      icao24: 'bb2002',
      callsign: 'IGO202',
      altitudeFt: 32000,
      onGround: false,
    };

    rerender(
      <AircraftDetailPanel
        aircraft={secondAircraft}
        onClose={vi.fn()}
        historyPoints={[]}
      />
    );

    expect(screen.getByText('IGO202')).toBeDefined();
    expect(screen.getByText('BB2002')).toBeDefined();
    expect(screen.queryByText('AIC101')).toBeNull();
  });
});
