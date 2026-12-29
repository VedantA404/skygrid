# SKYGRID — Portfolio & Launch Kit

Internal notes for publishing SKYGRID: LinkedIn post drafts (text +
screenshots), resume bullets, screenshot shot list, and the GitHub setup
checklist. Not part of the product documentation.

---

## LinkedIn post

Format: **text post + screenshot carousel** (no video, no voiceover).
Upload the screenshots in the order listed under "Carousel plan" below —
LinkedIn shows them as a swipeable carousel. Post when the GitHub repo is
public so the link works.

### Variant A — detailed (recommended)

> I built a live aviation intelligence platform for Mumbai airspace. ✈️
>
> SKYGRID tracks real aircraft using ADS-B data from the OpenSky Network and
> turns the raw feed into something an operator could actually use: a live
> map, monitoring zones, a traffic heatmap, alerts, flight-pattern
> detection, proximity-conflict detection, incident records, investigation
> case files, and historical replay — 10 modules in all.
>
> The hardest part wasn't the map. It was honesty about the data.
>
> OpenSky's free anonymous quota is 400 requests a day. Poll carelessly and
> you're rate-limited within the hour; cache carelessly and your "live"
> dashboard is quietly showing 4-minute-old positions. So the backend does
> quota-aware caching with proper 429 backoff, and the UI has explicit
> LIVE / STALE / DEMO / DISCONNECTED states. Cached data is never labelled
> live. With a free OpenSky account the refresh drops to 10 seconds and the
> feed stays continuously live.
>
> Other things I learned building this:
> • Designing an operations-console UI that stays readable at high data
>   density (graphite surfaces, one accent colour, tabular numerals)
> • Edge-triggered notifications with anti-spam rules — watchlist alerts for
>   takeoff, landing, zone entry, altitude change, lost contact
> • SQLite migrations that preserve data (and debugging one that silently
>   rejected new alert types — the migration itself was the bug)
> • Writing tests across the stack: 30 test files covering the alert,
>   pattern, and conflict engines, data-state logic, and migrations
>
> Stack: Next.js 16, React 19, TypeScript, MapLibre GL, Fastify, SQLite.
>
> Code: https://github.com/VedantA404/skygrid
>
> Screenshots below — dashboard, airspace heatmap, watchlist, analytics,
> and investigations.
>
> #BuildInPublic #TypeScript #NextJS #Aviation #ADSB #WebDevelopment

### Variant B — short

> Shipped SKYGRID ✈️ — a live aviation intelligence platform for Mumbai
> airspace, built on OpenSky ADS-B data.
>
> Live map + heatmap, monitoring zones, watchlist notifications, 13 alert
> types, pattern & conflict detection, incidents, investigations, replay.
> Quota-aware caching so the UI never fakes "live" data: explicit
> LIVE / STALE / DEMO states, 10-second refresh with a free OpenSky account.
>
> Next.js 16 · React 19 · TypeScript · MapLibre GL · Fastify · SQLite
>
> Code: https://github.com/VedantA404/skygrid
>
> #BuildInPublic #TypeScript #NextJS #Aviation

### Carousel plan (upload in this order)

| # | Screenshot | Caption (optional, in post or first comment) | Alt text |
| :--- | :--- | :--- | :--- |
| 1 | `docs/screenshots/dashboard.png` | Live dashboard — real Mumbai traffic, aircraft selected | SKYGRID dashboard showing live aircraft over Mumbai on a dark map, metrics strip, aircraft table, and a detail panel with telemetry |
| 2 | `docs/screenshots/airspace-heatmap.png` | Airspace view with traffic heatmap + monitoring zones | Full-screen airspace map with a traffic heatmap layer and monitoring zone boundaries |
| 3 | `docs/screenshots/watchlist.png` | Watchlist — pinned aircraft with transition notifications | Watchlist page listing pinned aircraft with live status and notification history |
| 4 | `docs/screenshots/analytics.png` | Analytics — altitude/speed bands, traffic over time | Analytics page with altitude and speed distribution charts and time-bucketed traffic |
| 5 | `docs/screenshots/alerts.png` | Alerts — 13 types across zone, threshold, pattern, conflict | Alerts page listing triggered alerts with severity tags and acknowledge actions |
| 6 | `docs/screenshots/investigations.png` | Investigations — case files with evidence and timeline | Investigation case file showing linked alert evidence, notes, and a timeline |

Tips: first image is the hook — make sure the LIVE badge and real callsigns
(IndiGo/Air India) are visible. Crop out the browser chrome. Same window
size for all six so the carousel doesn't jump.

---

## Resume bullets

Software development angle:

- Built SKYGRID, a full-stack aviation intelligence platform (Next.js 16,
  React 19, TypeScript, Fastify, SQLite) tracking live ADS-B traffic over
  Mumbai via the OpenSky Network API, with 10 modules including live map,
  analytics, alerts, incidents, investigations, and replay.
- Designed quota-aware API caching with HTTP 429 backoff (honoring
  `Retry-After`) that keeps the feed within OpenSky's 400–4,000 req/day
  limits and drives explicit LIVE/STALE/DEMO freshness states in the UI.
- Implemented three server-side analysis engines — zone/threshold alerting
  (13 alert types), flight-pattern detection, and proximity-conflict
  detection — over persisted SQLite observations, exposed through 37 REST
  endpoints.
- Built an edge-triggered watchlist notification system (takeoff/landing,
  zone crossing, ±5,000 ft altitude change, lost contact) with cooldowns
  and anti-spam baselines, synced across browser tabs via localStorage.
- Wrote 30 Vitest test files (16 frontend, 14 backend) covering data
  normalization, freshness-state logic, alert engines, and
  data-preserving SQLite schema migrations.

AI / data angle:

- Engineered a real-time data pipeline ingesting ADS-B state vectors every
  10s, normalizing and persisting observations for historical analytics,
  heatmaps, and replay.
- Developed rule-based flight-pattern detection (loitering, unusual
  altitude/speed behaviour, route deviation, sustained climb/descent) and
  pairwise proximity-conflict detection over live traffic.
- Built analytics over stored observations: altitude/speed banding,
  time-bucketed traffic volume, and zone occupancy.

---

## Screenshot shot list

Setup for all shots: app running with authenticated OpenSky (LIVE badge),
browser window maximized at 1920×1080, zoom 100%, dark map, callsign labels
on, ground traffic on. Wait for a busy moment (25+ tracked aircraft). Save
PNGs to `docs/screenshots/` with the exact names below — the README hero
already points at `dashboard.png`.

| File | Page / state to capture |
| :--- | :--- |
| `dashboard.png` | Dashboard, LIVE badge visible, one airborne aircraft selected so the detail panel shows telemetry + altitude profile, table visible |
| `airspace-heatmap.png` | Airspace page, heatmap toggled ON with point-count indicator visible, at least one monitoring zone drawn |
| `watchlist.png` | Watchlist page with 3–5 pinned aircraft showing mixed live status; notification history if any events exist |
| `analytics.png` | Analytics page after the app has run a while (charts populated, not empty) |
| `alerts.png` | Alerts page with several unacknowledged alerts of different types/severities |
| `investigations.png` | An investigation detail page with evidence, notes, and timeline populated (create a sample case first if empty) |
| `conflicts.png` (optional) | Conflicts page if active conflict events exist |
| `replay.png` (optional) | Replay page mid-playback with a track drawn |

Optional: a short GIF of the dashboard updating live can replace/augment
the README hero later. Screenshots are the primary assets.

---

## GitHub repo setup checklist

Repo: **skygrid** (public) — https://github.com/VedantA404/skygrid

- Description: `Live aviation intelligence platform for Mumbai airspace — ADS-B tracking, alerts, pattern & conflict detection, investigations and replay. Next.js + Fastify + SQLite.`
- Topics: `nextjs`, `typescript`, `react`, `fastify`, `sqlite`, `maplibre`,
  `ads-b`, `aviation`, `flight-tracking`, `realtime`, `opensky`
- About section: link the repo, no website URL until a demo is deployed.
- Pin the repo on your GitHub profile after pushing.

### Pre-push checks (run these first)

```powershell
cd C:\Skygrid
npm test
npm run type-check
npm --prefix server test
```

Fix anything red before the first commit — the README claims tested code.

### First push (PowerShell)

Create the empty `skygrid` repo on github.com first (no README/license/
gitignore — this project already has them), then:

```powershell
cd C:\Skygrid
git init
git add .
git status
```

⚠️ **Stop and read `git status` output before committing.** It must NOT list
`server/.env`, `.env.local`, `node_modules/`, `server/data/`, `*.db*`,
`logs/`, or `backups/`. If any appear, the `.gitignore` isn't being applied
— do not commit until fixed. (`.env.example` files SHOULD appear; they
contain placeholders only.)

```powershell
git commit -m "SKYGRID v0.4.3 — live aviation intelligence platform"
git branch -M main
git remote add origin https://github.com/VedantA404/skygrid.git
git push -u origin main
```

After pushing: open the repo page, confirm the README renders, the hero
screenshot shows (once added), and no `.env` or database files are visible
in the file list. Then post on LinkedIn with the screenshot carousel.
