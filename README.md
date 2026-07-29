# Navira

Monorepo: AI chat for flights/tours + an offroad planner (OSM + BDL).

Stack: NestJS (backend + workers), React/Vite (frontend), Prisma/Postgres/PostGIS/pgRouting, Redis, Langfuse, Docker.

## Requirements

- Node.js 22+ and [pnpm](https://pnpm.io/) 10
- Docker Desktop (Postgres, Redis, Langfuse, OSM import)
- Gemini API key (`GEMINI_API_KEY`) — chat
- Optional: `TAVILY_API_KEY` (agent web search)

## 1. Install dependencies

```bash
pnpm install
```

## 2. Environment variables

Copy the examples and fill in secrets:

```bash
cp packages/database/.env.example packages/database/.env
cp apps/backend/.env.example apps/backend/.env
cp apps/workers/.env.example apps/workers/.env
```

Important local values (Docker Compose):

| File | Key | Example |
|------|-----|---------|
| `packages/database/.env` | `DATABASE_URL` | `postgresql://navira:navira@localhost:5432/navira?schema=public` |
| `apps/backend/.env` | `DATABASE_URL` | same database as above |
| `apps/backend/.env` | `REDIS_URL` | `redis://localhost:6379` |
| `apps/backend/.env` | `GEMINI_API_KEY` | your key |
| `apps/backend/.env` | Langfuse | as in `.env.example` (local stack) |
| `apps/workers/.env` | `DATABASE_URL` | same database |
| `apps/workers/.env` | `SCRAPER_FLIGHTS_ENABLED` / `SCRAPER_TOURS_ENABLED` | `true` |

## 3. Docker infrastructure

```bash
docker compose up -d
```

Starts, among other services:

- Postgres + PostGIS + pgRouting — `localhost:5432` (user/password/db: `navira`)
- Redis — `localhost:6379`
- Langfuse UI — [http://localhost:3001](http://localhost:3001) (credentials from `.env.example`)

Wait until Postgres is healthy (`docker compose ps`).

## 4. Migrations and seed

```bash
pnpm prisma:generate
pnpm prisma:migrate
pnpm prisma:seed
```

- **migrate** — schema (airports, chat, flights, tours, offroad, BDL, …)
- **seed** — OurAirports (CSV under `data/seed/`) + BDL layers from `data/seed/bdl/` (inspectorates, forest ranges, compartments, subareas)

BDL seed is large (millions of geometries) and can take a while.  
Reload BDL only (skip airports): `python scripts/load-bdl-seed.py` (needs `psycopg2` and `DATABASE_URL` in `packages/database/.env`).

Regenerate BDL seed files from Bank Danych o Lasach ZIP archives (optional, local):

```bash
# ZIPs in data/bdl/zips/ (gitignored)
python scripts/prepare-bdl-seed.py   # → data/seed/bdl/*-NNN.ndjson.gz
python scripts/split-bdl-seed.py     # split to <100 MB per file if needed
python scripts/load-bdl-seed.py
```

## 5. OSM map (offroad)

Import builds the road network in PostGIS (`offroad_roads` + pgRouting topology) from the Małopolska PBF.

```bash
pnpm osm:import
```

- Downloads `data/osm/malopolskie-260728.osm.pbf` from Geofabrik if missing
- Requires running Compose `postgres` and `data/osm/offroad-import.lua`
- Can take several–dozen minutes depending on disk/CPU

Without this import, the Off-road page reports missing routing data.

## 6. Dev apps

In separate terminals:

```bash
pnpm dev:backend    # API http://localhost:3000
pnpm dev:frontend   # UI  http://localhost:5173  (proxy /api → :3000)
pnpm dev:workers    # flight and tour scrapers
```

### Workers

On startup (when enabled in `.env`) they run a scrape, then an hourly cron:

- flights: Ryanair, Wizz Air (`SCRAPER_FLIGHTS_ENABLED`)
- tours: Rainbow, Itaka, TUI, Dustride, Solisci, etc. (`SCRAPER_TOURS_ENABLED`)

The first full scrape can take a long time; flight/tour chat is thin without fresh offers.

## 7. UI — where to go

| URL | Description |
|-----|-------------|
| [http://localhost:5173](http://localhost:5173) | Chat + airport map |
| [http://localhost:5173](http://localhost:5173) → Off-road | Offroad route planner |
| [http://localhost:3001](http://localhost:3001) | Langfuse (agent tracing) |

## Clean-repo checklist

1. `pnpm install`
2. Copy `.env.example` → `.env` (database, backend, workers)
3. `docker compose up -d`
4. `pnpm prisma:generate && pnpm prisma:migrate && pnpm prisma:seed`
5. `pnpm osm:import`
6. `pnpm dev:backend` + `pnpm dev:frontend` (+ optional `pnpm dev:workers`)

## Useful commands

```bash
pnpm prisma:studio          # data browser
pnpm build                  # generate + build all packages
pnpm lint / pnpm lint:fix
```

## Layout (short)

```
apps/backend      API + agents (flights, offroad)
apps/workers      flight/tour scrapers
apps/frontend     React UI
packages/database Prisma + migrations + seed
data/seed         airport CSVs + BDL shards
data/osm          PBF + offroad import Lua
scripts/          OSM import, BDL prepare/load/split
docker/           osm-importer image
```
