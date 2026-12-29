# SKYGRID — Aviation Intelligence Platform

Live airspace monitoring for the Mumbai region: real ADS-B traffic on an
operations-console map, with alerting, pattern and conflict detection,
incident tracking, investigations, and replay — built on the OpenSky Network
feed.

![Next.js](https://img.shields.io/badge/Next.js-16-black)
![React](https://img.shields.io/badge/React-19-61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6)
![Fastify](https://img.shields.io/badge/Fastify-5-000000)
![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003b57)
![MapLibre](https://img.shields.io/badge/MapLibre%20GL-6-396cb2)

<!-- Hero screenshot: save a dashboard capture (LIVE badge visible, aircraft
     selected, detail panel open) as docs/screenshots/dashboard.png and the
     image below will render. See docs/PORTFOLIO.md for the full shot list. -->
![SKYGRID dashboard](docs/screenshots/dashboard.png)

## What it does

SKYGRID polls the OpenSky Network REST API for aircraft state vectors inside
a configurable bounding box (default: Mumbai, 18–20°N / 72–74°E), persists
observations to SQLite, and runs several analysis engines over the stream:
zone/threshold alerts, flight-pattern detection, proximity-conflict
detection, incident derivation, and investigation case files. The frontend
is a dense, dark operations console that is explicit about data freshness —
it never labels cached data as live.

## Feature tour

| Module | What you get |
| :--- | :--- |
| **Dashboard** | Live MapLibre map, metrics strip (tracked / airborne / on ground / altitude / speed), searchable aircraft table, detail panel with telemetry, flight intelligence, altitude profile, and history |
| **Airspace** | Full-screen live map, user-drawn monitoring zones, traffic heatmap (last-hour history, falling back to live positions) |
| **Watchlist** | Pin up to 50 aircraft; live status page plus transition notifications — takeoff/landing, zone entry/exit, ±5,000 ft altitude change, lost contact / back in feed |
| **Analytics** | Altitude and speed bands, time-bucketed traffic, zone occupancy |
| **Alerts** | 13 alert types (zone, threshold, pattern, proximity conflict) with configurable rules, acknowledge workflow |
| **Incidents** | Incident records derived from alert activity, status workflow, CSV export |
| **Conflicts** | Experimental proximity/separation detection between aircraft pairs |
| **Investigations** | Case files linking alerts as evidence, with notes, timeline, activity log, summary, and report generation |
| **Replay** | Historical playback of recorded traffic per aircraft |
| **Settings** | Metric/imperial units, dark/light basemap, callsign labels, ground traffic, notification preferences — persisted and synced across tabs |

## Architecture

```mermaid
flowchart LR
    OS[OpenSky Network<br/>ADS-B state vectors] -->|REST poll, quota-aware cache| API
    subgraph Backend [Backend — Fastify 5, port 3001]
        API[opensky.ts<br/>fetch + normalize + cache]
        ENG[Alert / pattern /<br/>conflict engines]
        DB[(SQLite<br/>better-sqlite3)]
        API --> ENG
        API --> DB
        ENG --> DB
    end
    subgraph Frontend [Frontend — Next.js 16, port 3000]
        UI[Dashboard / Airspace / Watchlist<br/>Analytics / Alerts / Incidents<br/>Conflicts / Investigations / Replay]
        LS[(localStorage<br/>settings, watchlist,<br/>notifications)]
        UI --- LS
    end
    API -->|37 REST endpoints<br/>/api/*| UI
```

Data flow: the backend is the only component that talks to OpenSky. It
normalizes state vectors, caches them under a quota-aware TTL, stores
observations, and evaluates alert/pattern/conflict engines on each fetch
cycle. The frontend polls the backend API and renders freshness state
(LIVE / STALE / DEMO / DISCONNECTED) from the response metadata.

## Tech stack

| Layer | Technology |
| :--- | :--- |
| Frontend | Next.js 16 (Turbopack), React 19, TypeScript, Tailwind CSS 4 |
| Mapping | MapLibre GL 6, Turf |
| Backend | Node.js, Fastify 5, TypeScript, Axios |
| Database | SQLite via better-sqlite3 (WAL) |
| Data source | OpenSky Network REST API (`/api/states/all`) |
| Testing | Vitest, Testing Library, jsdom |

## Quick start

Prerequisites: Node.js 20+ and npm. An OpenSky account is optional (see
below) — anonymous mode works out of the box, just with slower refresh.

```bash
git clone https://github.com/VedantA404/skygrid.git
cd skygrid

# Install frontend + backend dependencies
npm install
npm --prefix server install

# Optional: add OpenSky credentials for 10s refresh (free account at
# https://opensky-network.org). Skip this to run anonymous at 240s refresh.
cp server/.env.example server/.env
# then edit server/.env and fill in OPENSKY_USERNAME / OPENSKY_PASSWORD

# Start both services with one command
npm run dev
```

Open <http://localhost:3000>. The frontend runs on port **3000**, the backend
API on port **3001**. `Ctrl+C` stops both. Logs are prefixed `[web]` /
`[server]` and mirrored to `logs/dev-all.log`.

Run them separately if you prefer: `npm run dev:web` and
`npm run dev:server`.

## Configuration

Backend (`server/.env`, see `server/.env.example`):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `OPENSKY_USERNAME` / `OPENSKY_PASSWORD` | — | OpenSky credentials; enables authenticated quota |
| `PORT` | `3001` | Backend port |
| `CACHE_TTL_MS` | `10000` auth / `240000` anonymous | Upstream refresh interval |
| `STALE_THRESHOLD_MS` | `600000` | Age after which cached data counts as stale |
| `DATABASE_PATH` | `server/data/skygrid.db` | SQLite file location |
| `BBOX_LAMIN` / `BBOX_LOMIN` / `BBOX_LAMAX` / `BBOX_LOMAX` | `18.0 / 72.0 / 20.0 / 74.0` | Monitored region (Mumbai) |

Frontend (`.env.local`, see `.env.example`):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:3001` | Backend API base URL |
| `NEXT_PUBLIC_MAP_STYLE_URL` | — | Custom basemap style; overrides the dark/light toggle |

## Data honesty

A flight tracker that silently shows old data as "live" is worse than one
that admits staleness. SKYGRID makes freshness a first-class state:

| State | Meaning |
| :--- | :--- |
| **LIVE** | Upstream fetch succeeded, connection healthy, observation ≤ 60s old |
| **STALE** | Cached data, overdue/failed refresh, or backend lost after real data was received (real records stay on screen, clearly labelled) |
| **DISCONNECTED** | Backend unreachable on cold start, no prior real data |
| **DEMO** | Simulated traffic, explicitly labelled — never mixed with real data, never triggers watchlist notifications |

Quota math drives the refresh policy:

- **Anonymous**: OpenSky allows 400 requests/day per IP (≈1 per 216s), so the
  backend refreshes every 240s (≈360/day, leaving headroom). Data shows LIVE
  for 60s, then honestly flips to STALE until the next cycle.
- **Authenticated** (free account): 4,000 requests/day, so refresh drops to
  10s and the feed stays continuously LIVE.
- **HTTP 429**: the backend honors `Retry-After` when present, otherwise
  backs off in steps (60s → 120s → 240s → 300s max), serving cached data
  marked `rate_limited` instead of hammering the API.

Altitude attribution is also explicit: barometric altitude when present,
geometric (GPS) altitude as a tagged fallback, `—` when neither exists.

## Design decisions

- **Operations-console UI, not a SaaS template.** Graphite surfaces
  (`#111312` / `#171918`), hairline borders, squared 2–4px corners, flat
  panels — no gradients, glass, or pill badges. A single muted steel-cyan
  accent (`#57b7c7`) marks selection and key values; amber (`#d9a441`) is
  reserved for warnings and status. Monospace tabular numerals for
  callsigns, altitudes, and timestamps.
- **SQLite over a hosted database.** Single-operator tool, append-heavy
  observations, zero-ops deployment. Schema migrations are idempotent and
  data-preserving (the alerts table rebuild is foreign-key-safe).
- **Browser-local watchlist/settings.** Preferences, pinned aircraft, and
  notification history live in `localStorage` (`skygrid:settings:v1`,
  `skygrid:watchlist:v1`, `skygrid:notifications:v1`), synced across tabs.
  No accounts, no server state for personal data.
- **Edge-triggered notifications with anti-spam.** First sighting is a
  silent baseline; per-aircraft/per-type cooldowns; lost-contact needs 2
  absent polls; demo data never fires events.
- **One-command startup.** `scripts/dev-all.mjs` runs both services in one
  terminal, prefixes logs, kills the whole process tree on `Ctrl+C`, and
  stops the sibling service if one crashes — so you never stare at a
  frontend silently disconnected from a dead backend.

## Limitations

- Watchlist notifications fire only while the app is open in a tab. There is
  no background push.
- ADS-B coverage has gaps: aircraft without ADS-B, or low/outside receiver
  coverage, simply don't appear. Positions are where the aircraft last
  broadcast, updated in 10s steps (authenticated) — not interpolated, not
  ATC radar.
- One region at a time (the bounding box is configurable, but it's a single
  box).
- Conflict detection is experimental and based on broadcast state vectors,
  not certified separation assurance. This is a monitoring/learning tool,
  not for operational or safety use.

## Testing

```bash
npm test                    # frontend tests (Vitest)
npm run type-check          # frontend TypeScript check
npm --prefix server test    # backend tests (Vitest)
npm run build               # frontend production build
```

30 test files (16 frontend, 14 backend) cover normalization, data-state
logic, alert/pattern/conflict engines, investigations, replay, watchlist
events, settings, and database migrations.

## Project structure

```
skygrid/
├── src/
│   ├── app/            # Next.js routes: dashboard, airspace, watchlist,
│   │                   # analytics, alerts, incidents, conflicts,
│   │                   # investigations, replay, settings
│   ├── components/     # map, dashboard, shell, UI primitives
│   ├── hooks/          # data polling + freshness state
│   ├── lib/            # api client, settings, watchlist, units, heatmap
│   └── __tests__/      # frontend tests
├── server/
│   └── src/
│       ├── index.ts              # Fastify API (37 endpoints)
│       ├── opensky.ts            # upstream fetch, cache, quota handling
│       ├── alertEngine.ts        # zone + threshold alerts
│       ├── patternIntelligence.ts
│       ├── conflictIntelligence.ts
│       ├── incidents.ts / investigations.ts / replay.ts
│       ├── db.ts                 # SQLite schema + migrations
│       └── __tests__/            # backend tests
├── scripts/dev-all.mjs # one-command launcher
└── docs/               # screenshots, portfolio notes
```

## Roadmap

- Airport and weather layers on the map
- Background push notifications for watchlist events
- Multi-region monitoring
- Deployed demo with a shared read-only feed

## Author

Built by [Vedant Ahir](https://github.com/VedantA404) — B.Tech student
(Artificial Intelligence & Data Science), Mumbai.

## License

[MIT](LICENSE)
