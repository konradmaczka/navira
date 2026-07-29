"""Split oversized BDL NDJSON.gz seed files into <100MB GitHub-safe shards."""
from __future__ import annotations

import gzip
import sys
from pathlib import Path

SEED = Path(__file__).resolve().parents[1] / "data" / "seed" / "bdl"
MAX_BYTES = 90 * 1024 * 1024  # stay under GitHub's 100MB hard limit
CHECK_EVERY = 5_000


def split_file(src: Path, prefix: str) -> list[Path]:
    if not src.exists():
        print(f"skip missing {src.name}", flush=True)
        return []

    # remove previous shards for this prefix
    for old in sorted(SEED.glob(f"{prefix}-*.ndjson.gz")):
        old.unlink()

    part = 0
    lines_in_part = 0
    total = 0
    out_paths: list[Path] = []

    def open_part(n: int):
        path = SEED / f"{prefix}-{n:03d}.ndjson.gz"
        raw = open(path, "wb")
        gz = gzip.GzipFile(fileobj=raw, mode="wb", compresslevel=6)
        out_paths.append(path)
        return path, raw, gz

    path, raw, gz = open_part(part)
    print(f"Splitting {src.name} -> {prefix}-*.ndjson.gz", flush=True)

    with gzip.open(src, "rb") as fh:
        for line in fh:
            if not line.strip():
                continue
            if not line.endswith(b"\n"):
                line = line + b"\n"
            gz.write(line)
            lines_in_part += 1
            total += 1

            if lines_in_part % CHECK_EVERY == 0:
                gz.flush()
                if raw.tell() >= MAX_BYTES:
                    gz.close()
                    raw.close()
                    print(f"  {path.name}: {path.stat().st_size / 1e6:.1f} MB ({lines_in_part} lines)", flush=True)
                    part += 1
                    lines_in_part = 0
                    path, raw, gz = open_part(part)

    gz.close()
    raw.close()
    if path.exists() and path.stat().st_size == 0:
        path.unlink()
        out_paths.pop()
    elif path.exists():
        print(f"  {path.name}: {path.stat().st_size / 1e6:.1f} MB ({lines_in_part} lines)", flush=True)

    src.unlink()
    print(f"  total lines={total}, parts={len(out_paths)}", flush=True)
    return out_paths


def main() -> int:
    SEED.mkdir(parents=True, exist_ok=True)
    for prefix in ("forest_ranges", "compartments", "subareas"):
        src = SEED / f"{prefix}.ndjson.gz"
        if src.exists():
            split_file(src, prefix)
        else:
            existing = list(SEED.glob(f"{prefix}-*.ndjson.gz"))
            print(f"{prefix}: already sharded ({len(existing)} files)" if existing else f"{prefix}: nothing to split", flush=True)

    print("Sizes:", flush=True)
    for p in sorted(SEED.glob("*.gz")):
        mb = p.stat().st_size / 1e6
        flag = " OK" if mb < 100 else " TOO BIG"
        print(f"  {p.name}: {mb:.1f} MB{flag}", flush=True)
        if mb >= 100:
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
