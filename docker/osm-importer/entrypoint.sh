#!/bin/bash
set -e

PBF_FILE="/data/malopolskie-260728.osm.pbf"
LUA_FILE="/data/offroad-import.lua"
PBF_URL="https://download.geofabrik.de/europe/poland/malopolskie-latest.osm.pbf"
TOPOLOGY_TOLERANCE="${TOPOLOGY_TOLERANCE:-0.00005}"

if [ -z "$DATABASE_URL" ]; then
  echo "ERROR: DATABASE_URL environment variable is not set"
  exit 1
fi

if [ ! -f "$PBF_FILE" ]; then
  echo ">>> Plik $PBF_FILE nie istnieje. Pobieranie Małopolski..."
  wget --progress=dot:giga --continue -O "$PBF_FILE" "$PBF_URL"
  echo ">>> Pobieranie zakończone."
else
  echo ">>> Znaleziono plik: $PBF_FILE"
fi

echo ">>> Czyszczenie poprzednich danych..."
psql "$DATABASE_URL" -c "DROP TABLE IF EXISTS offroad_roads_noded CASCADE;" || true
psql "$DATABASE_URL" -c "DROP TABLE IF EXISTS offroad_roads_noded_vertices_pgr CASCADE;" || true
psql "$DATABASE_URL" -c "DROP TABLE IF EXISTS offroad_roads_vertices_pgr CASCADE;" || true
psql "$DATABASE_URL" -c "TRUNCATE offroad_roads;" || true

echo ">>> Uruchamianie osm2pgsql (flex output)..."
osm2pgsql \
  --database "$DATABASE_URL" \
  --slim \
  --drop \
  --cache 1024 \
  --number-processes 4 \
  --output flex \
  --style "$LUA_FILE" \
  --create \
  "$PBF_FILE"

echo ">>> Normalizacja kolumny id + koszty..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
  DO \$\$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'offroad_roads' AND column_name = 'way_id'
    ) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'offroad_roads' AND column_name = 'id'
    ) THEN
      ALTER TABLE offroad_roads RENAME COLUMN way_id TO id;
    END IF;
  END
  \$\$;
  ALTER TABLE offroad_roads DROP CONSTRAINT IF EXISTS offroad_roads_pkey;
  ALTER TABLE offroad_roads ADD PRIMARY KEY (id);
  UPDATE offroad_roads
  SET
    cost         = ST_Length(ST_Transform(geom, 3857)) * cost,
    reverse_cost = ST_Length(ST_Transform(geom, 3857)) * reverse_cost;
"

echo ">>> Node network (split at intersections)..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
  SELECT pgr_nodeNetwork('offroad_roads', ${TOPOLOGY_TOLERANCE}, id := 'id', the_geom := 'geom', table_ending := 'noded');
"

echo ">>> Przypisywanie atrybutów i kosztów do odcinków noded..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
  ALTER TABLE offroad_roads_noded
    ADD COLUMN IF NOT EXISTS cost DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS reverse_cost DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS highway TEXT,
    ADD COLUMN IF NOT EXISTS surface TEXT,
    ADD COLUMN IF NOT EXISTS tracktype TEXT;

  UPDATE offroad_roads_noded n
  SET
    highway = o.highway,
    surface = o.surface,
    tracktype = o.tracktype,
    cost = o.cost * ST_Length(ST_Transform(n.geom, 3857))
         / NULLIF(ST_Length(ST_Transform(o.geom, 3857)), 0),
    reverse_cost = CASE
      WHEN o.reverse_cost >= 1e9 THEN o.reverse_cost
      ELSE o.reverse_cost * ST_Length(ST_Transform(n.geom, 3857))
           / NULLIF(ST_Length(ST_Transform(o.geom, 3857)), 0)
    END
  FROM offroad_roads o
  WHERE n.old_id = o.id;
"

echo ">>> Budowanie topologii routingu pgRouting..."
TOPOLOGY_RESULT=$(psql "$DATABASE_URL" -Atc "SELECT pgr_createTopology('offroad_roads_noded', ${TOPOLOGY_TOLERANCE}, 'geom', 'id', 'source', 'target', rows_where := 'true', clean := true);")
if [ "$TOPOLOGY_RESULT" != "OK" ]; then
  echo "ERROR: pgr_createTopology failed: $TOPOLOGY_RESULT"
  exit 1
fi

echo ">>> Tworzenie indeksów po-importowych..."
psql "$DATABASE_URL" -c "
  CREATE INDEX IF NOT EXISTS offroad_roads_geom_idx ON offroad_roads USING GIST(geom);
  CREATE INDEX IF NOT EXISTS offroad_roads_noded_geom_idx ON offroad_roads_noded USING GIST(geom);
  CREATE INDEX IF NOT EXISTS offroad_roads_noded_source_idx ON offroad_roads_noded(source);
  CREATE INDEX IF NOT EXISTS offroad_roads_noded_target_idx ON offroad_roads_noded(target);
  CREATE INDEX IF NOT EXISTS offroad_roads_noded_vertices_geom_idx
    ON offroad_roads_noded_vertices_pgr USING GIST(the_geom);
"

echo ">>> Import zakończony pomyślnie!"
