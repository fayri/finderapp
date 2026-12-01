"""Amazon UK title search in the owner's priority order (owner, 1 Dec 2026).

    Option 1  Brand + Size
    Option 2  Brand + Size + Title
    Option 3  Brand + Size + Pack + Title
    Option 4  Image: the supplier photo is shown next to every Amazon photo for the visual check
              (skipped when the supplier row has no photo).

- Brand AND size must both be in the Amazon listing, otherwise it is a different product and is dropped.
- Pack differences are the same product (6 x 500ml, 500ml x 6, 500ml - 6 pack, pack of 12): kept, pack shown.
- Every results page of an option is read (up to AMAZON_MAX_PAGES), including Amazon's extra results
  ("Results for similar searches", "More results") shown when Amazon says "No results for ...".
- The next option runs only when the current one found no listing with the brand and the size.
- No cap on how many matches are returned (not 5 only).
"""
from __future__ import annotations

import os
import re
import urllib.parse
from typing import Any, Callable

from bs4 import BeautifulSoup

import main
from brand_finder import find_brand

MAX_PAGES = int(os.environ.get("AMAZON_MAX_PAGES", "20"))
NO_RESULTS_MARKERS = ("no results for", "did not match any products")
_PARENS = re.compile(r"\([^)]*\)")
_SIZE_TOKEN = re.compile(
    r"\b\d+(?:[.,]\d+)?\s*(?:ml|cl|l|ltr|g|kg|mg|oz|pk|pack|pcs?|sht|sheets?|ply|'s|s)\b|\bco:\w+|\bpm\s?\d+(?:\.\d+)?|\bFSC\b|[®^]",
    re.IGNORECASE,
)


def size_for_matching(size: str) -> tuple[str, bool]:
    """Turn the supplier Size into something the matcher can check. Returns (size, checkable)."""
    value = (size or "").strip()
    counted = re.fullmatch(r"(\d+)\s*'?\s*s", value, re.IGNORECASE)  # 48's, 6's, 5s -> 48pk
    if counted:
        value = f"{counted.group(1)}pk"
    if not value:
        return "", False
    return value, bool(main.measurements(value))


def size_for_query(size: str) -> str:
    counted = re.fullmatch(r"(\d+)\s*'?\s*s", (size or "").strip(), re.IGNORECASE)
    if counted:
        return counted.group(1)
    match = re.fullmatch(r"(\d+)\s*pk", (size or "").strip(), re.IGNORECASE)
    if match:
        return f"{match.group(1)} pack"
    return (size or "").strip()


def title_words(title: str, brand: str) -> str:
    """Supplier title without the brand, bracketed notes, sizes, codes and dashes."""
    text = _PARENS.sub(" ", title or "")
    text = _SIZE_TOKEN.sub(" ", text)
    text = re.sub(r"[-/:]", " ", text)
    brand_words = set(brand.lower().split())
    words = [w for w in text.split() if w.lower() not in brand_words]
    return " ".join(words)


def build_options(brand: str, size: str, pack: str, title: str) -> list[tuple[str, str]]:
    query_size = size_for_query(size)
    words = title_words(title, brand)
    pack_n = re.sub(r"\D", "", str(pack or ""))
    options = [
        ("option-1 brand+size", f"{brand} {query_size}"),
        ("option-2 brand+size+title", f"{brand} {query_size} {words}"),
    ]
    if pack_n and pack_n != "1":
        options.append(("option-3 brand+size+pack+title", f"{brand} {query_size} pack of {pack_n} {words}"))
    out, seen = [], set()
    for stage, query in options:
        query = " ".join(query.split())[:220]
        if query and query.casefold() not in seen and brand:
            seen.add(query.casefold())
            out.append((stage, query))
    return out


def has_next_page(html: str) -> bool:
    soup = BeautifulSoup(html, "html.parser")
    nxt = soup.select_one("a.s-pagination-next")
    return bool(nxt and "s-pagination-disabled" not in (nxt.get("class") or []))


def read_option(query: str, ean: str, fetch: Callable[[str, str], str], max_pages: int) -> dict[str, Any]:
    """Read every results page for one query. Raises main.AmazonBlocked when Amazon blocks."""
    candidates: list[dict[str, Any]] = []
    seen: set[str] = set()
    pages = 0
    amazon_no_results = False
    for page in range(1, max_pages + 1):
        url = f"{main.AMAZON_ORIGIN}/s?{urllib.parse.urlencode({'k': query, 'page': page})}"
        html = fetch(url, "The Amazon UK search could not be reached. Try again later.")
        pages += 1
        lowered = html.lower()
        no_results_page = any(marker in lowered for marker in NO_RESULTS_MARKERS)
        if page == 1 and no_results_page:
            amazon_no_results = True
        for card in main.extract_amazon_candidates(html, ean):
            key = card.get("asin") or card.get("productUrl") or card.get("title", "").casefold()
            if key in seen:
                continue
            seen.add(key)
            card["moreResults"] = no_results_page  # Amazon's "similar searches / more results" block
            candidates.append(card)
        if no_results_page or not has_next_page(html):
            break
    return {"pages": pages, "amazonNoResults": amazon_no_results, "candidates": candidates}


def run_cascade(
    product: "main.MatchRequest",
    fetch: Callable[[str, str], str] | None = None,
    max_pages: int | None = None,
) -> dict[str, Any]:
    fetch = fetch or main.fetch_amazon_page
    max_pages = max_pages or MAX_PAGES
    brand_info = {"brand": product.brand, "source": "supplier-file", "alternatives": []}
    if not product.brand:
        brand_info = find_brand(product.title)
    brand = brand_info["brand"]
    raw_size = product.size or main.source_size_text(product)
    match_size, size_checkable = size_for_matching(raw_size)
    effective = product.model_copy(update={"brand": brand, "size": match_size if size_checkable else ""})
    image_url = main.safe_regal_url(product.regal_image_url) if product.regal_image_url else ""

    base = {
        "regalImageUrl": image_url,
        "imageCheck": "compare the supplier photo with each Amazon photo" if image_url else "skipped: no supplier photo",
        "discoveredBrand": brand if brand_info["source"] != "supplier-file" else "",
        "brand": brand_info,
        "size": raw_size,
        "sizeChecked": size_checkable,
    }
    if not brand:
        return {**base, "status": "not-found", "message": "No brand could be read from the title.", "bestCandidate": None,
                "candidates": [], "scannedCandidateCount": 0, "searchedQueries": [], "option": ""}

    searched: list[dict[str, Any]] = []
    scanned = 0
    matches: list[dict[str, Any]] = []
    used_option = ""
    try:
        for stage, query in build_options(brand, raw_size, product.pack, product.title):
            result = read_option(query, product.ean, fetch, max_pages)
            scanned += len(result["candidates"])
            kept = []
            for card in result["candidates"]:
                classified = main.classify_candidate(effective, card)
                if classified["brandMatch"] and (classified["sizeMatch"] or not size_checkable):
                    classified["searchedBy"] = stage
                    classified["fromMoreResults"] = bool(card.get("moreResults"))
                    kept.append(classified)
            searched.append({"stage": stage, "query": query, "pages": result["pages"],
                             "amazonNoResults": result["amazonNoResults"], "listings": len(result["candidates"]),
                             "brandAndSizeMatches": len(kept)})
            if kept:
                matches, used_option = kept, stage
                break
    except main.AmazonBlocked as error:
        return {**base, "status": "blocked", "message": str(error), "bestCandidate": None, "candidates": matches,
                "scannedCandidateCount": scanned, "searchedQueries": searched, "option": used_option}
    except (RuntimeError, ValueError) as error:
        return {**base, "status": "error", "message": str(error), "bestCandidate": None, "candidates": matches,
                "scannedCandidateCount": scanned, "searchedQueries": searched, "option": used_option}

    if not matches:
        return {**base, "status": "not-found",
                "message": f"No Amazon UK listing has the brand {brand} and the size {raw_size or '(none given)'} "
                           f"after {len(searched)} search option(s).",
                "bestCandidate": None, "candidates": [], "scannedCandidateCount": scanned,
                "searchedQueries": searched, "option": ""}
    matches.sort(key=main.candidate_sort_key, reverse=True)
    best = matches[0]
    note = "" if size_checkable else f" Size '{raw_size}' could not be checked automatically; check it by eye."
    return {**base, "status": best["tier"],
            "message": f"{len(matches)} listing(s) with brand {brand} and size {raw_size} found by {used_option}.{note}",
            "bestCandidate": best, "candidates": matches, "scannedCandidateCount": scanned,
            "searchedQueries": searched, "option": used_option}
