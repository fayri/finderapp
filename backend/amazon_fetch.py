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

# Sets a UK delivery address and GBP on the Amazon session, as a visitor does by typing a postcode in "Deliver to".
# Without it a server outside the UK (Render Frankfurt) gets search pages without prices.
# Done with a plain HTTP session (Amazon's own address form endpoints), then the session cookies are written
# into Obscura's profile (cookies.json, the documented format), so every later Obscura page load uses them.
_GLOW = "https://www.amazon.co.uk/portal-migration/hz/glow"
_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
       "Chrome/121.0.0.0 Safari/537.36")


def ensure_uk_location(force: bool = False) -> str:
    """Best effort, once per server start (or when forced). Returns what happened."""
    if _uk_state["done"] and not force:
        return _uk_state["result"]
    _uk_state["done"] = True
    try:
        import re as _re

        import requests

        session = requests.Session()
        session.headers.update({"User-Agent": _UA, "Accept-Language": "en-GB,en;q=0.9"})
        home = session.get("https://www.amazon.co.uk/", timeout=20)
        if page_is_blocked(home.text):
            _uk_state["result"] = "Amazon showed a check page; postcode not set"
            return _uk_state["result"]
        selections = session.get(f"{_GLOW}/get-rendered-address-selections",
                                 params={"deviceType": "desktop", "pageType": "Gateway", "actionSource": "glow"},
                                 headers={"Accept": "text/html,*/*"}, timeout=20)
        token = _re.search(r'anti-csrftoken-a2z[^>]*content="([^"]+)"', selections.text) or \
            _re.search(r'anti-csrftoken-a2z"\s*:\s*"([^"]+)"', selections.text)
        if not token:
            _uk_state["result"] = f"no address token (HTTP {selections.status_code})"
            return _uk_state["result"]
        change = session.post(
            f"{_GLOW}/address-change", params={"actionSource": "glow"}, timeout=20,
            headers={"anti-csrftoken-a2z": token.group(1), "Content-Type": "application/x-www-form-urlencoded",
                     "X-Requested-With": "XMLHttpRequest"},
            data={"locationType": "LOCATION_INPUT", "zipCode": UK_POSTCODE, "storeContext": "generic",
                  "deviceType": "web", "pageType": "Gateway", "actionSource": "glow", "almBrandId": "undefined"},
        )
        session.cookies.set("i18n-prefs", "GBP", domain=".amazon.co.uk", path="/")
        jar = []
        for c in session.cookies:
            if "amazon.co.uk" not in (c.domain or ""):
                continue
            jar.append({"name": c.name, "value": c.value or "", "domain": (c.domain or "").lstrip("."),
                        "path": c.path or "/", "secure": bool(c.secure),
                        "httpOnly": bool(c.has_nonstandard_attr("HttpOnly")), "sameSite": "",
                        "expires": c.expires, "hostOnly": False})
        os.makedirs(OBSCURA_STORAGE_DIR, exist_ok=True)
        with open(os.path.join(OBSCURA_STORAGE_DIR, "cookies.json"), "w", encoding="utf-8") as handle:
            json.dump(jar, handle)
        _uk_state["result"] = f"address-change HTTP {change.status_code}: {change.text[:100]} ({len(jar)} cookies saved)"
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
