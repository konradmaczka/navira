CREATE TABLE IF NOT EXISTS bdl_inspectorates (
  id          BIGINT PRIMARY KEY,
  reg_cd      VARCHAR(2) NOT NULL,
  ins_cd      VARCHAR(2) NOT NULL,
  reg_name    TEXT,
  ins_name    TEXT NOT NULL,
  adr_for     TEXT,
  a_year      INTEGER NOT NULL,
  geom        geometry(MultiPolygon, 4326) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS bdl_inspectorates_reg_ins_year_uidx
  ON bdl_inspectorates (reg_cd, ins_cd, a_year);

CREATE INDEX IF NOT EXISTS bdl_inspectorates_geom_idx
  ON bdl_inspectorates USING GIST (geom);

CREATE TABLE IF NOT EXISTS bdl_forest_ranges (
  id               BIGINT PRIMARY KEY,
  inspectorate_id  BIGINT NOT NULL REFERENCES bdl_inspectorates (id) ON DELETE CASCADE,
  name             TEXT,
  adr_for          TEXT,
  a_year           INTEGER NOT NULL,
  geom             geometry(MultiPolygon, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS bdl_forest_ranges_inspectorate_idx
  ON bdl_forest_ranges (inspectorate_id);

CREATE INDEX IF NOT EXISTS bdl_forest_ranges_geom_idx
  ON bdl_forest_ranges USING GIST (geom);

CREATE TABLE IF NOT EXISTS bdl_compartments (
  id               BIGINT PRIMARY KEY,
  inspectorate_id  BIGINT NOT NULL REFERENCES bdl_inspectorates (id) ON DELETE CASCADE,
  adr_for          TEXT,
  a_year           INTEGER NOT NULL,
  geom             geometry(MultiPolygon, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS bdl_compartments_inspectorate_idx
  ON bdl_compartments (inspectorate_id);

CREATE INDEX IF NOT EXISTS bdl_compartments_geom_idx
  ON bdl_compartments USING GIST (geom);

CREATE TABLE IF NOT EXISTS bdl_subareas (
  id               BIGINT PRIMARY KEY,
  inspectorate_id  BIGINT NOT NULL REFERENCES bdl_inspectorates (id) ON DELETE CASCADE,
  adr_for          TEXT,
  area_type        TEXT,
  site_type        TEXT,
  silviculture     TEXT,
  forest_func      TEXT,
  stand_struct     TEXT,
  rotation_age     INTEGER,
  area_ha          DOUBLE PRECISION,
  prot_category    TEXT,
  species_cd       TEXT,
  part_cd          TEXT,
  species_age      INTEGER,
  a_year           INTEGER NOT NULL,
  geom             geometry(MultiPolygon, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS bdl_subareas_inspectorate_idx
  ON bdl_subareas (inspectorate_id);

CREATE INDEX IF NOT EXISTS bdl_subareas_geom_idx
  ON bdl_subareas USING GIST (geom);
