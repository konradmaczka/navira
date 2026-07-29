DROP INDEX IF EXISTS "offroad_roads_geom_idx";

ALTER TABLE "offroad_roads"
  ALTER COLUMN "cost"         SET DATA TYPE DOUBLE PRECISION,
  ALTER COLUMN "reverse_cost" SET DATA TYPE DOUBLE PRECISION;
