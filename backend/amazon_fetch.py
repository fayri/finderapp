"""Fetch Amazon UK pages with the Obscura headless browser (https://github.com/h4ckf0r0day/obscura).

Rules (owner, 1 Dec 2026):
- Obscura runs WITHOUT --stealth. We do not hide automation or get around Amazon's bot checks.
- A CAPTCHA, an "automated access" notice, a sign-in redirect or Amazon's "Sorry! Something went wrong" page
  stops the lookup (AmazonPageBlocked). Nothing is retried around a block.
- Requests stay at least AMAZON_MIN_GAP_SECONDS apart (enforced by the caller in main.py).

Set FETCHER=requests to use the old plain-HTTP fetch instead (main.py keeps it).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from urllib.parse import urlparse

OBSCURA_BIN = os.environ.get("OBSCURA_BIN", "obscura")
OBSCURA_STORAGE_DIR = os.environ.get("OBSCURA_STORAGE_DIR", "/tmp/obscura-profile")
OBSCURA_TIMEOUT_SECONDS = int(os.environ.get("OBSCURA_TIMEOUT_SECONDS", "30"))
AMAZON_HOSTS = {"amazon.co.uk", "www.amazon.co.uk"}

BLOCK_MARKERS = (
    "validatecaptcha",
    "type the characters you see in this image",
    "enter the characters you see below",
    "to discuss automated access to amazon data",
    "sorry! something went wrong",
    "api-services-support@amazon.com",
)

# Runs inside the page after it settles; prints {url, html} as JSON.
_EVAL = "({url: location.href, html: document.documentElement.outerHTML})"


class AmazonPageBlocked(Exception):
    pass


class AmazonPageError(Exception):
    pass


def obscura_available() -> bool:
    return bool(shutil.which(OBSCURA_BIN) or os.path.isfile(OBSCURA_BIN))


def page_is_blocked(html: str) -> bool:
    lowered = html.lower()
    return any(marker in lowered for marker in BLOCK_MARKERS)


UK_POSTCODE = os.environ.get("AMAZON_UK_POSTCODE", "EC1A 1BB")
_uk_state: dict = {"done": False, "result": ""}

# Sets a UK delivery address and GBP on the Amazon session (like a visitor typing a postcode in "Deliver to").
# Without it a server outside the UK (Render Frankfurt) gets search pages without prices.
_UK_EVAL = (
    "(async()=>{const r=await fetch('/portal-migration/hz/glow/get-rendered-address-selections?deviceType=desktop"
    "&pageType=Search&actionSource=glow',{credentials:'include'});const t=await r.text();"
    "const m=t.match(/anti-csrftoken-a2z[^>]*content=\\\"([^\\\"]+)\\\"/)||t.match(/anti-csrftoken-a2z\\\"\\s*:\\s*\\\"([^\\\"]+)/);"
    "if(!m)return 'no-token '+r.status;"
    "const b=new URLSearchParams({locationType:'LOCATION_INPUT',zipCode:'%s',storeContext:'generic',deviceType:'web',"
    "pageType:'Search',actionSource:'glow',almBrandId:'undefined'});"
    "const p=await fetch('/portal-migration/hz/glow/address-change?actionSource=glow',{method:'POST',credentials:'include',"
    "headers:{'anti-csrftoken-a2z':m[1],'content-type':'application/x-www-form-urlencoded'},body:b.toString()});"
    "document.cookie='i18n-prefs=GBP; domain=.amazon.co.uk; path=/';"
    "return 'address-change '+p.status+' '+(await p.text()).slice(0,120)})()"
    ".then(v=>document.documentElement.setAttribute('data-uk-result',v),e=>document.documentElement.setAttribute('data-uk-result','error '+e))"
)


def ensure_uk_location(force: bool = False) -> str:
    """Best effort, once per server start (or when forced). Returns what happened."""
    if _uk_state["done"] and not force:
        return _uk_state["result"]
    _uk_state["done"] = True
    try:
        os.makedirs(OBSCURA_STORAGE_DIR, exist_ok=True)
        # A bare --eval returns a pending promise at once; with --dump Obscura keeps running the page
        # (--wait seconds) before dumping, so the async requests finish and the result lands in the HTML.
        out = subprocess.run(
            [OBSCURA_BIN, "fetch", "https://www.amazon.co.uk/", "--quiet", "--storage-dir", OBSCURA_STORAGE_DIR,
             "--timeout", str(OBSCURA_TIMEOUT_SECONDS), "--wait", "12", "--eval", _UK_EVAL % UK_POSTCODE,
             "--dump", "html"],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=OBSCURA_TIMEOUT_SECONDS + 45, check=False,
        )
        import html as _html
        import re as _re

        found = _re.search(r'data-uk-result="([^"]*)"', out.stdout or "")
        _uk_state["result"] = (_html.unescape(found.group(1)) if found else
                               "no result in page " + (out.stderr.strip()[-200:] or str(len(out.stdout or ""))))[:300]
    except Exception as error:  # noqa: BLE001 - never stop a search over this
        _uk_state["result"] = f"{type(error).__name__}: {error}"
    return _uk_state["result"]


def fetch_with_obscura(url: str) -> str:
    """Load url in Obscura and return the rendered HTML. Raises AmazonPageBlocked / AmazonPageError."""
    if not obscura_available():
        raise AmazonPageError("The Obscura browser is not installed on this server (OBSCURA_BIN).")
    os.makedirs(OBSCURA_STORAGE_DIR, exist_ok=True)
    if os.environ.get("AMAZON_SET_UK_LOCATION", "1") == "1":
        ensure_uk_location()
    command = [
        OBSCURA_BIN,
        "fetch",
        url,
        "--quiet",
        "--storage-dir",
        OBSCURA_STORAGE_DIR,  # keeps Amazon's session cookies between lookups, like a normal browser
        "--timeout",
        str(OBSCURA_TIMEOUT_SECONDS),
        "--eval",
        _EVAL,
    ]
    try:
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=OBSCURA_TIMEOUT_SECONDS + 20,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise AmazonPageError("Amazon UK took too long to load.") from error
    except OSError as error:  # binary missing, not executable, or a library it needs is missing
        raise AmazonPageError(f"Obscura could not start: {error}") from error
    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "").strip().splitlines()[-1:] or [""]
        raise AmazonPageError(f"Obscura could not load the page: {detail[0][:200]}")
    try:
        payload = json.loads(completed.stdout.strip())
    except json.JSONDecodeError as error:
        raise AmazonPageError("Obscura returned an unreadable page.") from error
    if isinstance(payload, str):  # some builds print the value as a JSON string
        payload = json.loads(payload)
    if not isinstance(payload, dict):
        raise AmazonPageError("Obscura returned an unexpected page result.")
    final_url = str(payload.get("url", ""))
    html = str(payload.get("html", ""))
    if urlparse(final_url).hostname not in AMAZON_HOSTS:
        raise AmazonPageBlocked("Amazon redirected the lookup to a security or sign-in page.")
    if page_is_blocked(html):
        raise AmazonPageBlocked(
            "Amazon is showing a CAPTCHA or an automated-access page. The lookup stopped without retrying."
        )
    return html


def obscura_selftest() -> dict:
    """Used by /health?deep=1: is the binary there, does it start, can it load a page."""
    info: dict = {"bin": OBSCURA_BIN, "found": obscura_available()}
    try:
        out = subprocess.run([OBSCURA_BIN, "--version"], capture_output=True, text=True, encoding="utf-8",
                             errors="replace", timeout=20, check=False)
        info["version"] = (out.stdout or out.stderr).strip()[:200]
        info["versionExit"] = out.returncode
    except Exception as error:  # noqa: BLE001 - report anything
        info["versionError"] = f"{type(error).__name__}: {error}"
    info["ukLocation"] = ensure_uk_location(force=True)
    try:
        probe = ("JSON.stringify({deliver:(document.querySelector('#glow-ingress-line2')||{}).textContent||'',"
                 "prices:document.querySelectorAll('.s-search-result .a-price .a-offscreen').length,"
                 "cards:document.querySelectorAll('[data-component-type=s-search-result]').length})")
        out = subprocess.run([OBSCURA_BIN, "fetch", "https://www.amazon.co.uk/s?k=zoflora+120ml", "--quiet", "--timeout", "25",
                              "--storage-dir", OBSCURA_STORAGE_DIR, "--eval", probe],
                             capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=45, check=False)
        info["searchProbe"] = out.stdout.strip()[:300] or out.stderr.strip()[-300:]
    except Exception as error:  # noqa: BLE001
        info["searchProbeError"] = f"{type(error).__name__}: {error}"
    try:
        out = subprocess.run([OBSCURA_BIN, "fetch", "https://www.amazon.co.uk/", "--quiet", "--timeout", "25",
                              "--storage-dir", OBSCURA_STORAGE_DIR, "--eval", "document.title"],
                             capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=45, check=False)
        info["amazonTitle"] = out.stdout.strip()[:200]
        info["amazonExit"] = out.returncode
        info["amazonStderr"] = out.stderr.strip()[-300:]
    except Exception as error:  # noqa: BLE001
        info["amazonError"] = f"{type(error).__name__}: {error}"
    return info
