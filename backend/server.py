"""Web entry point: the FastAPI matcher (main.app) plus an MCP server for Claude.

MCP endpoint: /mcp/<MCP_TOKEN>   (streamable HTTP; add it as a custom connector in Claude).
Set MCP_TOKEN on the host so only people with the link can use it. Nothing is stored on the server.
"""
from __future__ import annotations

import contextlib
import os

from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings

import main
from brand_finder import find_brand as _find_brand
from search_cascade import run_cascade

MCP_TOKEN = os.environ.get("MCP_TOKEN", "").strip()

mcp = FastMCP(
    "amazon-uk-product-search",
    instructions=(
        "Search Amazon UK for a supplier product by title. Order: brand+size, then brand+size+title, then "
        "brand+size+pack+title; brand and size must both match; pack differences are the same product. "
        "Show the supplier photo next to each Amazon photo so the user can pick the right listings."
    ),
    stateless_http=True,
    json_response=True,
    streamable_http_path=f"/mcp/{MCP_TOKEN or 'disabled'}",
    transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
)


@mcp.tool()
def find_brand(title: str) -> dict:
    """Read a supplier title and return its brand (known multi-word brands first, else the first word)."""
    return _find_brand(title)


@mcp.tool()
def search_amazon_uk(
    title: str,
    size: str = "",
    pack: str = "",
    brand: str = "",
    ean: str = "",
    image_url: str = "",
) -> dict:
    """Find Amazon UK listings for one supplier product.

    title: supplier title. size: e.g. 250ml, 6pk, 48's. pack: supplier pack/case quantity.
    brand: leave empty to read it from the title. image_url: supplier photo (regalsales.co.uk) for the visual check.
    Returns every listing whose title has the brand and the size, best first, with ASIN, title, image, price,
    pack details, which search option found it, and what each option searched.
    """
    product = main.MatchRequest(title=title, size=size, pack=str(pack), brand=brand, ean=ean, regal_image_url=image_url)
    result = run_cascade(product)
    keep = ("asin", "title", "amazonTitle", "productUrl", "imageUrl", "price", "seller", "tier", "reason",
            "brandMatch", "sizeMatch", "variantMatch", "packMatchType", "amazonPackCount", "amazonPackBreakdown", "amazonUnitPrice", "searchedBy",
            "fromMoreResults", "titleHit", "priceSource")
    result["candidates"] = [{k: c.get(k) for k in keep if k in c} for c in result.get("candidates", [])]
    result.pop("bestCandidate", None)
    return result


app = main.app


@contextlib.asynccontextmanager
async def _lifespan(_app):
    async with mcp.session_manager.run():
        yield


app.router.lifespan_context = _lifespan
if MCP_TOKEN:
    # Add the MCP route to the app itself (no sub-mount, so no trailing-slash redirects behind the Next.js proxy).
    app.router.routes.extend(mcp.streamable_http_app().routes)
