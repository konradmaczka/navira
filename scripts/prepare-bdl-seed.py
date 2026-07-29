"""Unzip all BDL district archives and convert geometry layers to seed NDJSON.gz."""
from __future__ import annotations

import gzip
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

import shapefile
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
ZIPS = ROOT / "data" / "bdl" / "zips"
SEED = ROOT / "data" / "seed" / "bdl"
TRANSFORMER = Transformer.from_crs("EPSG:2180", "EPSG:4326", always_xy=True)
MAX_CHUNK_BYTES = 90 * 1024 * 1024
CHUNK_CHECK_EVERY = 5_000

DISTRICT_ZIP_RE = re.compile(r"^BDL_(\d{2})_(\d{2})_.+_2026\.zip$", re.I)


class ChunkedNdjsonWriter:
    def __init__(self, prefix: str) -> None:
        self.prefix = prefix
        self.part = 0
        self.lines_in_part = 0
        self.total = 0
        self.paths: list[Path] = []
        self.raw = None
        self.gz: gzip.GzipFile | None = None
        self._open_part()

    def _open_part(self) -> None:
        path = SEED / f"{self.prefix}-{self.part:03d}.ndjson.gz"
        self.paths.append(path)
        self.raw = open(path, "wb")
        self.gz = gzip.GzipFile(fileobj=self.raw, mode="wb", compresslevel=6)
        self.lines_in_part = 0

    def write(self, data: bytes) -> None:
        assert self.gz is not None and self.raw is not None
        self.gz.write(data)
        self.lines_in_part += 1
        self.total += 1
        if self.lines_in_part % CHUNK_CHECK_EVERY == 0:
            self.gz.flush()
            if self.raw.tell() >= MAX_CHUNK_BYTES:
                self._rotate()

    def _rotate(self) -> None:
        assert self.gz is not None and self.raw is not None
        self.gz.close()
        self.raw.close()
        self.part += 1
        self._open_part()

    def close(self) -> None:
        if self.gz is not None:
            self.gz.close()
            self.gz = None
        if self.raw is not None:
            self.raw.close()
            self.raw = None
        # drop empty trailing part
        if self.paths and self.paths[-1].exists() and self.paths[-1].stat().st_size == 0:
            self.paths[-1].unlink()
            self.paths.pop()



def ring_to_lonlat(points: list) -> list[list[float]]:
    ring = [list(TRANSFORMER.transform(x, y)) for x, y in points]
    if ring and ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


def shape_to_multipolygon(shape) -> dict | None:
    parts = list(shape.parts) + [len(shape.points)]
    rings: list[list[list[float]]] = []
    for i in range(len(parts) - 1):
        pts = shape.points[parts[i] : parts[i + 1]]
        if len(pts) < 4:
            continue
        rings.append(ring_to_lonlat(pts))
    if not rings:
        return None
    return {"type": "MultiPolygon", "coordinates": [[r] for r in rings]}


def strip_rec(rec: dict) -> dict:
    out = {}
    for k, v in rec.items():
        if isinstance(v, str):
            v = v.strip()
            out[k] = v if v != "" else None
        else:
            out[k] = v
    return out


def read_inspectorate_id(folder: Path, reg_cd: str, ins_cd: str) -> int:
    shp = folder / "G_INSPECTORATE.shp"
    if shp.exists():
        r = shapefile.Reader(str(shp.with_suffix("")))
        try:
            names = [f[0] for f in r.fields[1:]]
            if len(r) and "a_i_num" in names:
                return int(r.record(0)[names.index("a_i_num")])
        finally:
            close = getattr(r, "close", None)
            if callable(close):
                close()
            for attr in ("dbf", "shp", "shx", "cpg"):
                handle = getattr(r, attr, None)
                if handle is not None and hasattr(handle, "close"):
                    try:
                        handle.close()
                    except Exception:
                        pass
    return int(reg_cd) * 100 + int(ins_cd)


def iter_features(shp_path: Path):
    r = shapefile.Reader(str(shp_path.with_suffix("")))
    try:
        names = [f[0] for f in r.fields[1:]]
        for i in range(len(r)):
            try:
                shape = r.shape(i)
            except Exception:
                continue
            if not getattr(shape, "points", None):
                continue
            geom = shape_to_multipolygon(shape)
            if not geom:
                continue
            rec = strip_rec({names[j]: r.record(i)[j] for j in range(len(names))})
            yield rec, geom
    finally:
        close = getattr(r, "close", None)
        if callable(close):
            close()
        # pyshp may leave DBF/CPG handles open on Windows
        for attr in ("dbf", "shp", "shx", "cpg"):
            handle = getattr(r, attr, None)
            if handle is not None and hasattr(handle, "close"):
                try:
                    handle.close()
                except Exception:
                    pass


def as_int(value) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def as_float(value) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def convert_zip(zip_path: Path, writers: dict[str, ChunkedNdjsonWriter], counts: dict[str, int]) -> None:
    m = DISTRICT_ZIP_RE.match(zip_path.name)
    if not m:
        return
    reg_cd, ins_cd = m.group(1), m.group(2)

    extract_root = ROOT / "data" / "bdl" / "extracted"
    extract_root.mkdir(parents=True, exist_ok=True)
    tmp_path = extract_root / zip_path.stem
    if tmp_path.exists():
        shutil.rmtree(tmp_path, ignore_errors=True)
    tmp_path.mkdir(parents=True, exist_ok=True)

    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(tmp_path)

        folders = [p for p in tmp_path.iterdir() if p.is_dir()]
        folder = folders[0] if folders else tmp_path
        inspectorate_id = read_inspectorate_id(folder, reg_cd, ins_cd)

        fr = folder / "G_FOREST_RANGE.shp"
        if fr.exists():
            for rec, geom in iter_features(fr):
                feat = {
                    "type": "Feature",
                    "properties": {
                        "id": as_int(rec.get("a_i_num")),
                        "inspectorate_id": inspectorate_id,
                        "name": rec.get("f_r_name"),
                        "adr_for": rec.get("adr_for"),
                        "a_year": as_int(rec.get("a_year")),
                    },
                    "geometry": geom,
                }
                if feat["properties"]["id"] is None:
                    continue
                writers["forest_ranges"].write((json.dumps(feat, ensure_ascii=False) + "\n").encode("utf-8"))
                counts["forest_ranges"] += 1

        comp = folder / "G_COMPARTMENT.shp"
        if comp.exists():
            for rec, geom in iter_features(comp):
                feat = {
                    "type": "Feature",
                    "properties": {
                        "id": as_int(rec.get("a_i_num")),
                        "inspectorate_id": inspectorate_id,
                        "adr_for": rec.get("adr_for"),
                        "a_year": as_int(rec.get("a_year")),
                    },
                    "geometry": geom,
                }
                if feat["properties"]["id"] is None:
                    continue
                writers["compartments"].write((json.dumps(feat, ensure_ascii=False) + "\n").encode("utf-8"))
                counts["compartments"] += 1

        sub = folder / "G_SUBAREA.shp"
        if sub.exists():
            for rec, geom in iter_features(sub):
                feat = {
                    "type": "Feature",
                    "properties": {
                        "id": as_int(rec.get("a_i_num")),
                        "inspectorate_id": inspectorate_id,
                        "adr_for": rec.get("adr_for"),
                        "area_type": rec.get("area_type"),
                        "site_type": rec.get("site_type"),
                        "silviculture": rec.get("silvicult"),
                        "forest_func": rec.get("forest_fun"),
                        "stand_struct": rec.get("stand_stru"),
                        "rotation_age": as_int(rec.get("rotat_age")),
                        "area_ha": as_float(rec.get("sub_area")),
                        "prot_category": rec.get("prot_categ"),
                        "species_cd": rec.get("species_cd"),
                        "part_cd": rec.get("part_cd"),
                        "species_age": as_int(rec.get("spec_age")),
                        "a_year": as_int(rec.get("a_year")),
                    },
                    "geometry": geom,
                }
                if feat["properties"]["id"] is None:
                    continue
                writers["subareas"].write((json.dumps(feat, ensure_ascii=False) + "\n").encode("utf-8"))
                counts["subareas"] += 1
    finally:
        shutil.rmtree(tmp_path, ignore_errors=True)


def main() -> int:
    SEED.mkdir(parents=True, exist_ok=True)
    zips = sorted(ZIPS.glob("BDL_*_*_*_2026.zip"))
    zips = [z for z in zips if not z.name.upper().startswith("BDL_ZASIEGI")]
    print(f"Converting {len(zips)} district zips -> {SEED}", flush=True)

    for pattern in (
        "forest_ranges.geojson",
        "compartments.geojson",
        "subareas.geojson",
        "forest_ranges.ndjson.gz",
        "compartments.ndjson.gz",
        "subareas.ndjson.gz",
        "forest_ranges-*.ndjson.gz",
        "compartments-*.ndjson.gz",
        "subareas-*.ndjson.gz",
    ):
        for p in SEED.glob(pattern):
            p.unlink()

    writers = {
        "forest_ranges": ChunkedNdjsonWriter("forest_ranges"),
        "compartments": ChunkedNdjsonWriter("compartments"),
        "subareas": ChunkedNdjsonWriter("subareas"),
    }
    counts = {k: 0 for k in writers}

    try:
        for i, zip_path in enumerate(zips, 1):
            print(f"[{i}/{len(zips)}] {zip_path.name}", flush=True)
            try:
                convert_zip(zip_path, writers, counts)
            except Exception as exc:  # noqa: BLE001 — continue other districts
                print(f"  FAIL {zip_path.name}: {exc}", file=sys.stderr, flush=True)
            if i % 25 == 0:
                print(f"  counts so far: {counts}", flush=True)
    finally:
        for w in writers.values():
            w.close()

    print(f"DONE {counts}", flush=True)
    for key, writer in writers.items():
        for path in writer.paths:
            mb = path.stat().st_size / 1e6
            print(f"  {path.name}: {mb:.1f} MB", flush=True)
            if mb >= 100:
                print(f"  ERROR: {path.name} exceeds 100MB", file=sys.stderr, flush=True)
                return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
