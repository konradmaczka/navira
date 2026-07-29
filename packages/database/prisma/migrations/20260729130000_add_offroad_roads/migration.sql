CREATE TABLE IF NOT EXISTS offroad_roads (
  id            BIGINT PRIMARY KEY,
  highway       TEXT,
  surface       TEXT,
  tracktype     TEXT,
  access        TEXT,
  smoothness    TEXT,
  name          TEXT,
  cost          REAL NOT NULL DEFAULT 1,
  reverse_cost  REAL NOT NULL DEFAULT 1,
  source        INTEGER,
  target        INTEGER,
  geom          geometry(LineString, 4326)
);

CREATE INDEX IF NOT EXISTS offroad_roads_geom_idx
  ON offroad_roads USING GIST(geom);
