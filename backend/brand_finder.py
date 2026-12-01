"""Brand finder: reads a supplier title and says which brand it is.

Rule (owner, 1 Dec 2026): the brand is usually the first word(s) of the title.
1. A known multi-word brand the title starts with (brands.json, longest first): "IMPERIAL LEATHER BATH - ..." -> IMPERIAL LEATHER.
2. Otherwise the first word, or the first two when the first word is too short or generic ("MR", "DR", "OLD", "LA").
The result also lists the alternatives (first 1, 2 and 3 words) so a caller can confirm against Amazon's "Brand:" line.
Add brands to brands.json as new suppliers come in.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

_DATA = Path(__file__).resolve().parent / "brands.json"


def _norm(text: str) -> str:
    text = text.upper().replace("’", "'")
    text = re.sub(r"[^A-Z0-9&'.+\- ]", " ", text)
    return " ".join(text.split())


@lru_cache(maxsize=1)
def _brand_data() -> tuple[list[str], set[str]]:
    data = json.loads(_DATA.read_text(encoding="utf-8"))
    brands = sorted({_norm(b) for b in data.get("multiWordBrands", []) if b.strip()}, key=len, reverse=True)
    weak = {_norm(w) for w in data.get("weakFirstWords", [])}
    return brands, weak


def _words(title: str) -> list[str]:
    head = re.sub(r"\([^)]*\)", " ", title)  # drop "(No ROI)", "(c)" and the like
    return [w for w in _norm(head).split() if w != "-"]


def find_brand(title: str) -> dict:
    """Return {"brand", "source", "alternatives"}; brand is "" when the title is empty."""
    words = _words(title or "")
    if not words:
        return {"brand": "", "source": "empty-title", "alternatives": []}
    text = " ".join(words)
    brands, weak = _brand_data()
    alternatives = [" ".join(words[:n]) for n in (1, 2, 3) if len(words) >= n]
    for brand in brands:
        if text == brand or text.startswith(brand + " "):
            return {"brand": brand.title(), "source": "known-brand-list", "alternatives": alternatives}
    first = words[0]
    if (first in weak or len(first) <= 2) and len(words) >= 2 and not re.search(r"\d", words[1]):
        return {"brand": f"{first} {words[1]}".title(), "source": "first-two-words", "alternatives": alternatives}
    return {"brand": first.title(), "source": "first-word", "alternatives": alternatives}


if __name__ == "__main__":
    import sys

    for line in sys.argv[1:] or sys.stdin.read().splitlines():
        print(json.dumps({"title": line, **find_brand(line)}))
