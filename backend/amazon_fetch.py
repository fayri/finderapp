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


def fetch_with_obscura(url: str) -> str:
    """Load url in Obscura and return the rendered HTML. Raises AmazonPageBlocked / AmazonPageError."""
    if not obscura_available():
        raise AmazonPageError("The Obscura browser is not installed on this server (OBSCURA_BIN).")
    os.makedirs(OBSCURA_STORAGE_DIR, exist_ok=True)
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
