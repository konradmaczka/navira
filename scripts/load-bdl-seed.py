"""Bulk-load data/seed/bdl into Postgres (PostGIS)."""
from __future__ import annotations

import gzip
import json
import os
import sys
from pathlib import Path

import psycopg2
from psycopg2.extras import execute_batch

ROOT = Path(__file__).resolve().parents[1]
SEED = ROOT / "data" / "seed" / "bdl"
ENV_FILE = ROOT / "packages" / "database" / ".env"
BATCH = 200


def load_database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        if not ENV_FILE.exists():
            raise SystemExit(f"Missing {ENV_FILE} and DATABASE_URL")
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            if key.strip() == "DATABASE_URL":
                url = value.strip().strip('"').strip("'")
                break
    if not url:
        raise SystemExit("DATABASE_URL not found")
    # Prisma uses ?schema=public; libpq/psycopg2 reject that param.
    if "?" in url:
        base, query = url.split("?", 1)
        kept = [p for p in query.split("&") if not p.startswith("schema=")]
        url = base if not kept else f"{base}?{'&'.join(kept)}"
    return url


def iter_ndjson_gz(path: Path):
    with gzip.open(path, "rt", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)


def iter_ndjson_shards(prefix: str):
    paths = sorted(SEED.glob(f"{prefix}-*.ndjson.gz"))
    if not paths:
        raise FileNotFoundError(f"No shards matching {prefix}-*.ndjson.gz in {SEED}")
    for path in paths:
        print(f"  reading {path.name}", flush=True)
        yield from iter_ndjson_gz(path)


def main() -> int:
    conn = psycopg2.connect(load_database_url())
    conn.autocommit = False
    cur = conn.cursor()

    print("Truncating BDL tables...", flush=True)
    cur.execute(
        """
        TRUNCATE TABLE
          bdl_subareas,
          bdl_compartments,
          bdl_forest_ranges,
          bdl_inspectorates
        RESTART IDENTITY CASCADE
        """
    )
    conn.commit()

    insp_path = SEED / "inspectorates.geojson.gz"
    print(f"Loading inspectorates from {insp_path.name}...", flush=True)
    with gzip.open(insp_path, "rt", encoding="utf-8") as fh:
        fc = json.load(fh)
    rows = []
    for feat in fc["features"]:
        p = feat["properties"]
        rows.append(
            (
                p["id"],
                p["reg_cd"],
                p["ins_cd"],
                p.get("reg_name"),
                p["ins_name"],
                p["a_year"],
                json.dumps(feat["geometry"]),
            )
        )
    execute_batch(
        cur,
        """
        INSERT INTO bdl_inspectorates (id, reg_cd, ins_cd, reg_name, ins_name, a_year, geom)
        VALUES (
          %s, %s, %s, %s, %s, %s,
          ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
        )
        """,
        rows,
        page_size=BATCH,
    )
    conn.commit()
    print(f"  inspectorates: {len(rows)}", flush=True)

    print("Loading forest_ranges...", flush=True)
    rows = []
    total = 0
    for feat in iter_ndjson_shards("forest_ranges"):
        p = feat["properties"]
        rows.append(
            (
                p["id"],
                p["inspectorate_id"],
                p.get("name"),
                p.get("adr_for"),
                p["a_year"],
                json.dumps(feat["geometry"]),
            )
        )
        if len(rows) >= BATCH:
            execute_batch(
                cur,
                """
                INSERT INTO bdl_forest_ranges (id, inspectorate_id, name, adr_for, a_year, geom)
                VALUES (
                  %s, %s, %s, %s, %s,
                  ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
                )
                ON CONFLICT (id) DO NOTHING
                """,
                rows,
                page_size=BATCH,
            )
            total += len(rows)
            rows = []
            if total % 1000 == 0:
                conn.commit()
                print(f"  forest_ranges: {total}", flush=True)
    if rows:
        execute_batch(
            cur,
            """
            INSERT INTO bdl_forest_ranges (id, inspectorate_id, name, adr_for, a_year, geom)
            VALUES (
              %s, %s, %s, %s, %s,
              ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
            )
            ON CONFLICT (id) DO NOTHING
            """,
            rows,
            page_size=BATCH,
        )
        total += len(rows)
    conn.commit()
    print(f"  forest_ranges: done ({total})", flush=True)

    print("Loading compartments...", flush=True)
    rows = []
    total = 0
    for feat in iter_ndjson_shards("compartments"):
        p = feat["properties"]
        rows.append(
            (
                p["id"],
                p["inspectorate_id"],
                p.get("adr_for"),
                p["a_year"],
                json.dumps(feat["geometry"]),
            )
        )
        if len(rows) >= BATCH:
            execute_batch(
                cur,
                """
                INSERT INTO bdl_compartments (id, inspectorate_id, adr_for, a_year, geom)
                VALUES (
                  %s, %s, %s, %s,
                  ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
                )
                ON CONFLICT (id) DO NOTHING
                """,
                rows,
                page_size=BATCH,
            )
            total += len(rows)
            rows = []
            if total % 20000 == 0:
                conn.commit()
                print(f"  compartments: {total}", flush=True)
    if rows:
        execute_batch(
            cur,
            """
            INSERT INTO bdl_compartments (id, inspectorate_id, adr_for, a_year, geom)
            VALUES (
              %s, %s, %s, %s,
              ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
            )
            ON CONFLICT (id) DO NOTHING
            """,
            rows,
            page_size=BATCH,
        )
        total += len(rows)
    conn.commit()
    print(f"  compartments: done ({total})", flush=True)

    print("Loading subareas...", flush=True)
    rows = []
    total = 0
    sql = """
        INSERT INTO bdl_subareas (
          id, inspectorate_id, adr_for, area_type, site_type, silviculture,
          forest_func, stand_struct, rotation_age, area_ha, prot_category,
          species_cd, part_cd, species_age, a_year, geom
        )
        VALUES (
          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
          ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
        )
        ON CONFLICT (id) DO NOTHING
    """
    for feat in iter_ndjson_shards("subareas"):
        p = feat["properties"]
        rows.append(
            (
                p["id"],
                p["inspectorate_id"],
                p.get("adr_for"),
                p.get("area_type"),
                p.get("site_type"),
                p.get("silviculture"),
                p.get("forest_func"),
                p.get("stand_struct"),
                p.get("rotation_age"),
                p.get("area_ha"),
                p.get("prot_category"),
                p.get("species_cd"),
                p.get("part_cd"),
                p.get("species_age"),
                p["a_year"],
                json.dumps(feat["geometry"]),
            )
        )
        if len(rows) >= BATCH:
            execute_batch(cur, sql, rows, page_size=BATCH)
            total += len(rows)
            rows = []
            if total % 50000 == 0:
                conn.commit()
                print(f"  subareas: {total}", flush=True)
    if rows:
        execute_batch(cur, sql, rows, page_size=BATCH)
        total += len(rows)
    conn.commit()
    print(f"  subareas: done ({total})", flush=True)

    cur.execute(
        """
        SELECT
          (SELECT count(*)::int FROM bdl_inspectorates) AS inspectorates,
          (SELECT count(*)::int FROM bdl_forest_ranges) AS forest_ranges,
          (SELECT count(*)::int FROM bdl_compartments) AS compartments,
          (SELECT count(*)::int FROM bdl_subareas) AS subareas
        """
    )
    print("DB counts:", cur.fetchone(), flush=True)
    cur.close()
    conn.close()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"ERROR: {exc}", file=sys.stderr)
        raise
