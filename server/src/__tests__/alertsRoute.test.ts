import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildServer } from '../index.js';
import {
  initDatabase,
  closeDatabase,
  createMonitoringZone,
  getDatabase,
} from '../db.js';
import { processAircraftObservations } from '../alertEngine.js';
import type { AircraftState } from '../types.js';
import type { FastifyInstance } from 'fastify';

function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    icao24: 'aa1001',
    callsign: 'AIC101',
    originCountry: 'India',
    longitude: 72.85,
    latitude: 19.05,
    barometricAltitude: 9000,
    geometricAltitude: 9100,
    onGround: false,
    velocity: 210,
    heading: 90,
    verticalRate: 0,
    lastContact: 1700000000,
    isDemo: false,
    ...overrides,
  };
}

function seedSampleAlerts() {
  createMonitoringZone({
    id: 'z1',
    name: 'Mumbai TMA',
    south: 18.8,
    west: 72.6,
    north: 19.3,
    east: 73.1,
    enabled: true,
    createdAt: 1700000000000,
  });

  // 1) ENTRY (WARNING) at t=1020
  processAircraftObservations([makeAircraft({ latitude: 18.0, longitude: 72.0, lastContact: 1000 })], { source: 'live' });
  processAircraftObservations([makeAircraft({ latitude: 19.0, longitude: 72.8, lastContact: 1020 })], { source: 'live' });
  // 2) EXIT (INFO) at t=1040
  processAircraftObservations([makeAircraft({ latitude: 20.0, longitude: 74.0, lastContact: 1040 })], { source: 'live' });
  // 3) ENTRY (WARNING) at t=1060
  processAircraftObservations([makeAircraft({ latitude: 19.05, longitude: 72.85, lastContact: 1060 })], { source: 'live' });

  // Also insert one CRITICAL alert directly to test CRITICAL severity filter
  getDatabase()
    .prepare(
      `INSERT INTO alerts (
         aircraft_icao24, callsign, zone_id, zone_name, type, severity,
         message, latitude, longitude, occurred_at, acknowledged, acknowledged_at
       ) VALUES ('cc9999', 'EMG999', 'z1', 'Mumbai TMA', 'ZONE_ENTRY', 'CRITICAL',
         'EMG999 (CC9999) entered zone "Mumbai TMA"', 19.01, 72.81, ?, 0, NULL)`,
    )
    .run(1080 * 1000);
}

describe('Alerts & Zones HTTP routes', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    closeDatabase();
    initDatabase(':memory:');
    app = buildServer();
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  it('returns empty list and pagination metadata when alert history is empty', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/alerts' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('success');
    expect(body.data).toEqual([]);
    expect(body.unacknowledgedCount).toBe(0);
    expect(body.pagination).toEqual({
      limit: 50,
      offset: 0,
      total: 0,
      hasMore: false,
    });
  });

  it('returns newest alerts first and supports pagination', async () => {
    seedSampleAlerts();

    const page1 = await app.inject({ method: 'GET', url: '/api/alerts?limit=2&offset=0' });
    expect(page1.statusCode).toBe(200);
    const body1 = JSON.parse(page1.body);
    expect(body1.data).toHaveLength(2);
    expect(body1.pagination).toEqual({
      limit: 2,
      offset: 0,
      total: 4,
      hasMore: true,
    });
    expect(body1.data[0].occurredAt).toBe(1080 * 1000);
    expect(body1.data[1].occurredAt).toBe(1060 * 1000);

    const page2 = await app.inject({ method: 'GET', url: '/api/alerts?limit=2&offset=2' });
    const body2 = JSON.parse(page2.body);
    expect(body2.data).toHaveLength(2);
    expect(body2.pagination.hasMore).toBe(false);
    expect(body2.data[0].occurredAt).toBe(1040 * 1000);
    expect(body2.data[1].occurredAt).toBe(1020 * 1000);
  });

  it('clamps limit above 200 to 200', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/alerts?limit=999' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.pagination.limit).toBe(200);
  });

  it('filters by type, severity, and acknowledgement status', async () => {
    seedSampleAlerts();

    const entryRes = await app.inject({ method: 'GET', url: '/api/alerts?type=ZONE_ENTRY' });
    expect(JSON.parse(entryRes.body).pagination.total).toBe(3);

    const exitRes = await app.inject({ method: 'GET', url: '/api/alerts?type=ZONE_EXIT' });
    expect(JSON.parse(exitRes.body).pagination.total).toBe(1);

    const critRes = await app.inject({ method: 'GET', url: '/api/alerts?severity=CRITICAL' });
    const critBody = JSON.parse(critRes.body);
    expect(critBody.pagination.total).toBe(1);
    expect(critBody.data[0].callsign).toBe('EMG999');

    // Acknowledge one alert and test acknowledged filters
    const targetId = critBody.data[0].id;
    await app.inject({ method: 'PATCH', url: `/api/alerts/${targetId}/acknowledge` });

    const ackTrue = await app.inject({ method: 'GET', url: '/api/alerts?acknowledged=true' });
    expect(JSON.parse(ackTrue.body).pagination.total).toBe(1);

    const ackFalse = await app.inject({ method: 'GET', url: '/api/alerts?acknowledged=false' });
    expect(JSON.parse(ackFalse.body).pagination.total).toBe(3);
    expect(JSON.parse(ackFalse.body).unacknowledgedCount).toBe(3);
  });

  it('acknowledges a single alert idempotently', async () => {
    seedSampleAlerts();
    const listBody = JSON.parse((await app.inject({ method: 'GET', url: '/api/alerts' })).body);
    const targetId = listBody.data[0].id;

    const firstAck = await app.inject({ method: 'PATCH', url: `/api/alerts/${targetId}/acknowledge` });
    expect(firstAck.statusCode).toBe(200);
    const firstBody = JSON.parse(firstAck.body);
    expect(firstBody.data.acknowledged).toBe(true);
    expect(typeof firstBody.data.acknowledgedAt).toBe('number');
    expect(firstBody.unacknowledgedCount).toBe(3);

    const secondAck = await app.inject({ method: 'PATCH', url: `/api/alerts/${targetId}/acknowledge` });
    expect(secondAck.statusCode).toBe(200);
    const secondBody = JSON.parse(secondAck.body);
    expect(secondBody.data.acknowledgedAt).toBe(firstBody.data.acknowledgedAt);
    expect(secondBody.unacknowledgedCount).toBe(3);
  });

  it('acknowledges all alerts and returns the updated count', async () => {
    seedSampleAlerts();

    const ackAll = await app.inject({ method: 'PATCH', url: '/api/alerts/acknowledge-all' });
    expect(ackAll.statusCode).toBe(200);
    const body = JSON.parse(ackAll.body);
    expect(body.status).toBe('success');
    expect(body.updated).toBe(4);
    expect(body.unacknowledgedCount).toBe(0);

    const ackAgain = await app.inject({ method: 'PATCH', url: '/api/alerts/acknowledge-all' });
    expect(JSON.parse(ackAgain.body).updated).toBe(0);
  });

  it('returns 400/404 for invalid or unknown alert IDs', async () => {
    for (const badId of ['abc', '0', '-5', '1.5']) {
      const res = await app.inject({ method: 'PATCH', url: `/api/alerts/${badId}/acknowledge` });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).code).toBe('INVALID_ALERT_ID');
    }

    const missing = await app.inject({ method: 'PATCH', url: '/api/alerts/99999/acknowledge' });
    expect(missing.statusCode).toBe(404);
    expect(JSON.parse(missing.body).code).toBe('ALERT_NOT_FOUND');
  });

  it('returns 400 for invalid query parameters', async () => {
    const cases = [
      '/api/alerts?limit=0',
      '/api/alerts?limit=-1',
      '/api/alerts?limit=abc',
      '/api/alerts?offset=-1',
      '/api/alerts?offset=xyz',
      '/api/alerts?acknowledged=yes',
      '/api/alerts?type=UNKNOWN',
      '/api/alerts?severity=SEVERE',
    ];

    for (const url of cases) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).status).toBe('error');
    }
  });

  it('supports monitoring zones CRUD and idempotent sync', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/zones',
      payload: {
        id: 'zone-http-1',
        name: 'Pune Sector',
        south: 18.2,
        west: 73.5,
        north: 18.9,
        east: 74.2,
        enabled: true,
        createdAt: 1700000000000,
      },
    });
    expect(createRes.statusCode).toBe(201);

    const syncRes = await app.inject({
      method: 'POST',
      url: '/api/zones/sync',
      payload: {
        zones: [
          {
            id: 'zone-http-1',
            name: 'Should Not Overwrite',
            south: 18.2,
            west: 73.5,
            north: 18.9,
            east: 74.2,
            enabled: false,
            createdAt: 1,
          },
          {
            id: 'zone-http-2',
            name: 'Nagpur Sector',
            south: 20.8,
            west: 78.7,
            north: 21.4,
            east: 79.4,
            enabled: true,
            createdAt: 1700000001000,
          },
        ],
      },
    });
    expect(syncRes.statusCode).toBe(200);
    const syncBody = JSON.parse(syncRes.body);
    expect(syncBody.imported).toBe(1);
    expect(syncBody.count).toBe(2);
    expect(syncBody.data.find((z: { id: string }) => z.id === 'zone-http-1').name).toBe('Pune Sector');

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/zones/zone-http-1',
      payload: { enabled: false, name: 'Pune Renamed' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(JSON.parse(patchRes.body).data.enabled).toBe(false);
    expect(JSON.parse(patchRes.body).data.name).toBe('Pune Renamed');

    const delRes = await app.inject({ method: 'DELETE', url: '/api/zones/zone-http-2' });
    expect(delRes.statusCode).toBe(200);

    const listRes = await app.inject({ method: 'GET', url: '/api/zones' });
    expect(JSON.parse(listRes.body).count).toBe(1);
  });

  it('does not leak internal database error details', async () => {
    const db = getDatabase();
    db.exec('DROP TABLE alerts');

    const res = await app.inject({ method: 'GET', url: '/api/alerts' });
    expect(res.statusCode).toBe(500);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('DATABASE_ERROR');
    expect(body.message).toBe('Failed to retrieve alerts');
    expect(body.message).not.toContain('SQLITE');
    expect(body.message).not.toContain('no such table');
  });
});
