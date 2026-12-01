"""Build the in-browser runner for a supplier file.

    python agent/build_runner.py SUPPLIER.xlsx|csv OUT.js [--start N] [--limit N] [--gap-ms 3000] [--max-pages 20]

Columns read by header name (case-insensitive): Title, Size, Pack, EAN, Image URL, Brand (optional).
The agent pastes OUT.js into an amazon.co.uk tab (javascript_tool) and polls window.__finder.
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read_rows(path: Path) -> list[dict]:
    if path.suffix.lower() in {".xlsx", ".xlsm"}:
        import openpyxl

        ws = openpyxl.load_workbook(path, read_only=True, data_only=True).active
        rows = list(ws.iter_rows(values_only=True))
        header = [str(h or "").strip().lower() for h in rows[0]]
        body = rows[1:]
    else:
        with path.open(newline="", encoding="utf-8-sig") as handle:
            data = list(csv.reader(handle))
        header = [h.strip().lower() for h in data[0]]
        body = data[1:]

    def col(*names):
        for name in names:
            if name in header:
                return header.index(name)
        return None

    idx = {k: col(*v) for k, v in {
        "title": ("title", "description", "product"), "size": ("size",), "pack": ("pack", "case size"),
        "ean": ("ean", "barcode"), "image": ("image url", "image", "photo"), "brand": ("brand",),
    }.items()}
    out = []
    for n, row in enumerate(body, start=2):
        get = lambda k: "" if idx[k] is None or idx[k] >= len(row) or row[idx[k]] is None else str(row[idx[k]]).strip()
        ean = get("ean")
        if ean.endswith(".0"):
            ean = ean[:-2]
        if not get("title"):
            continue
        out.append({"row": n, "title": get("title"), "size": get("size"), "pack": get("pack"), "ean": ean,
                    "image": get("image"), "brand": get("brand")})
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("source")
    ap.add_argument("out")
    ap.add_argument("--start", type=int, default=0)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--gap-ms", type=int, default=3000)
    ap.add_argument("--max-pages", type=int, default=20)
    ap.add_argument("--postcode", default="EC1A 1BB")
    a = ap.parse_args()
    rows = read_rows(Path(a.source))[a.start:]
    if a.limit:
        rows = rows[: a.limit]
    brands = json.loads((HERE.parent / "backend" / "brands.json").read_text(encoding="utf-8"))
    js = (HERE / "amazon_search_runner.template.js").read_text(encoding="utf-8")
    js = (js.replace("__PRODUCTS__", json.dumps(rows, ensure_ascii=False))
            .replace("__BRANDS__", json.dumps({k: brands[k] for k in ("multiWordBrands", "weakFirstWords")}))
            .replace("__GAP_MS__", str(a.gap_ms)).replace("__MAX_PAGES__", str(a.max_pages))
            .replace("__POSTCODE__", a.postcode))
    Path(a.out).write_text(js, encoding="utf-8")
    print(f"{len(rows)} products -> {a.out} ({len(js)} bytes)")


if __name__ == "__main__":
    main()
