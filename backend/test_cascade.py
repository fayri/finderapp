"""Tests for the owner's search order (search_cascade.py), the brand finder, the Obscura fetcher and the MCP server.
Amazon is never contacted: pages are built here."""
from __future__ import annotations

import json
import os
import stat
import tempfile
import unittest
from urllib.parse import parse_qs, urlparse

os.environ.setdefault("AMAZON_SET_UK_LOCATION", "0")  # no network in tests
import main
import search_cascade
from brand_finder import find_brand


def card(asin: str, title: str, price: str = "£3.00") -> str:
    return (
        f'<div data-component-type="s-search-result" data-asin="{asin}">'
        f'<h2><a href="/dp/{asin}"><span>{title}</span></a></h2>'
        f'<img class="s-image" src="https://m.media-amazon.com/images/I/{asin}.jpg">'
        f'<span class="a-price"><span class="a-offscreen">{price}</span></span></div>'
    )


def page(cards: list[str], next_page: bool = False, no_results: bool = False) -> str:
    head = "<div>No results for your search query.</div><h2>Results for similar searches</h2>" if no_results else ""
    nav = '<a class="s-pagination-next" href="?page=2">Next</a>' if next_page else (
        '<span class="s-pagination-next s-pagination-disabled">Next</span>')
    return f"<html><body>{head}{''.join(cards)}{nav}</body></html>"


class FakeAmazon:
    def __init__(self, pages: dict[tuple[str, int], str]):
        self.pages = pages
        self.calls: list[tuple[str, int]] = []

    def __call__(self, url: str, _message: str) -> str:
        q = parse_qs(urlparse(url).query)
        key = (q["k"][0], int(q.get("page", ["1"])[0]))
        self.calls.append(key)
        return self.pages.get(key, page([], no_results=True))


def product(**kw) -> main.MatchRequest:
    base = {"title": "CAREX HANDWASH - SENSITIVE ANTI-BAC (No ROI)", "size": "250ml", "pack": "6",
            "regal_image_url": "https://regalsales.co.uk/product/image/mediumsmall/31174_0.jpeg"}
    base.update(kw)
    return main.MatchRequest(**base)


class CascadeTests(unittest.TestCase):
    Q1 = "Carex HANDWASH SENSITIVE ANTI BAC 250ml"   # brand + title + size
    Q2 = "Carex 250ml"                               # brand + size

    def test_specific_search_first_keeps_only_brand_and_size_and_stops_on_close_match(self):
        amazon = FakeAmazon({
            (self.Q1, 1): page([
                card("B000000001", "Carex Sensitive Antibacterial Hand Wash 250ml"),
                card("B000000002", "Carex Sensitive Anti-Bac Hand Wash 6 x 250ml"),
                card("B000000003", "Carex Sensitive Hand Wash 500ml"),
                card("B000000004", "Dettol Sensitive Hand Wash 250ml"),
            ], next_page=True),
            (self.Q1, 2): page([card("B000000005", "Carex Aloe Vera Hand Wash 250 ml Pack of 12")]),
        })
        r = search_cascade.run_cascade(product(), fetch=amazon, max_pages=20)
        asins = [c["asin"] for c in r["candidates"]]
        self.assertEqual(r["option"], "option-1 brand+size+title")
        self.assertEqual(set(asins), {"B000000001", "B000000002", "B000000005"})  # 500ml and Dettol dropped
        self.assertEqual(amazon.calls, [(self.Q1, 1), (self.Q1, 2)])  # every page, close match found: stop
        self.assertEqual(asins[-1], "B000000005")  # other scent last
        self.assertEqual(r["candidates"][0]["titleHit"], 1.0)
        self.assertEqual(r["imageCheck"], "compare the supplier photo with each Amazon photo")

    def test_brand_and_size_without_title_words_runs_the_next_search_and_keeps_both(self):
        amazon = FakeAmazon({
            (self.Q1, 1): page([card("B000000009", "Carex Aloe Vera Hand Wash 250ml")]),
            (self.Q2, 1): page([card("B000000010", "Carex Sensitive Anti-Bac Handwash 250ml"),
                                card("B000000009", "Carex Aloe Vera Hand Wash 250ml")]),
        })
        r = search_cascade.run_cascade(product(), fetch=amazon, max_pages=20)
        self.assertEqual(r["option"], "option-1 brand+size+title + option-2 brand+size")
        self.assertEqual([c["asin"] for c in r["candidates"]], ["B000000010", "B000000009"])  # closest title first
        self.assertEqual(len(amazon.calls), 2)  # option 3 not needed

    def test_no_results_reads_more_results(self):
        amazon = FakeAmazon({(self.Q1, 1): page([card("B000000011", "Carex Sensitive Anti Bac Hand Wash 250ml")], no_results=True)})
        r = search_cascade.run_cascade(product(), fetch=amazon, max_pages=20)
        self.assertTrue(r["searchedQueries"][0]["amazonNoResults"])
        self.assertEqual(r["option"], "option-1 brand+size+title")
        self.assertTrue(r["candidates"][0]["fromMoreResults"])

    def test_all_options_fail(self):
        amazon = FakeAmazon({})
        r = search_cascade.run_cascade(product(), fetch=amazon, max_pages=20)
        self.assertEqual(r["status"], "not-found")
        self.assertEqual([s["stage"] for s in r["searchedQueries"]],
                         ["option-1 brand+size+title", "option-2 brand+size", "option-3 brand+size+pack+title"])
        self.assertIn("pack of 6", r["searchedQueries"][2]["query"])

    def test_pack_one_has_no_option_3_and_no_photo_skips_image(self):
        r = search_cascade.run_cascade(product(pack="1", regal_image_url=""), fetch=FakeAmazon({}), max_pages=2)
        self.assertEqual(len(r["searchedQueries"]), 2)
        self.assertEqual(r["imageCheck"], "skipped: no supplier photo")

    def test_blocked_stops(self):
        def blocked(_url, _msg):
            raise main.AmazonBlocked("Amazon is showing a CAPTCHA")
        r = search_cascade.run_cascade(product(), fetch=blocked)
        self.assertEqual(r["status"], "blocked")

    def test_missing_price_is_read_from_the_product_page_in_pounds_only(self):
        q1 = "Carex HANDWASH SENSITIVE ANTI BAC 250ml"
        pages = {
            (q1, 1): page([card("B000000021", "Carex Sensitive Anti-Bac Hand Wash 250ml", price=""),
                           card("B000000022", "Carex Sensitive Anti Bac Hand Wash 6 x 250ml", price="$9.99")]),
        }
        dp = {
            "B000000021": '<span id="productTitle">x</span><div id="corePrice_feature_div"><span class="a-offscreen">£1.75</span></div>',
            "B000000022": '<span id="productTitle">x</span><div id="corePrice_feature_div"><span class="a-offscreen">US$9.99</span></div>',
        }
        search = FakeAmazon(pages)

        def fetch(url, msg):
            if "/dp/" in url:
                return dp[url.rsplit("/", 1)[1]]
            return search(url, msg)

        r = search_cascade.run_cascade(product(), fetch=fetch, max_pages=5)
        prices = {c["asin"]: (c["price"], c.get("priceSource")) for c in r["candidates"]}
        self.assertEqual(prices["B000000021"], ("£1.75", "product page"))
        self.assertEqual(prices["B000000022"], ("", "no £ price on the product page"))  # $ never shown as £

    def test_counted_sizes(self):
        self.assertEqual(search_cascade.size_for_matching("48's"), ("48pk", True))
        self.assertEqual(search_cascade.size_for_query("6pk"), "6 pack")
        self.assertEqual(search_cascade.size_for_matching("SINGLE")[1], False)


class BrandTests(unittest.TestCase):
    def test_brands(self):
        self.assertEqual(find_brand("CAREX HANDWASH - SENSITIVE ANTI-BAC (No ROI)")["brand"], "Carex")
        self.assertEqual(find_brand("IMPERIAL LEATHER BATH - MUSCLE SOAK")["brand"], "Imperial Leather")
        self.assertEqual(find_brand("MR MUSCLE KITCHEN 500ml")["brand"], "Mr Muscle")
        self.assertEqual(find_brand("DR WHATEVER CREAM")["brand"], "Dr Whatever")


class ObscuraFetchTests(unittest.TestCase):
    def _fake_bin(self, url: str, html: str) -> str:
        d = tempfile.mkdtemp()
        path = os.path.join(d, "obscura")
        with open(path, "w") as f:
            f.write("#!/usr/bin/env python3\nimport json\nprint(json.dumps(%r))\n" % ({"url": url, "html": html},))
        os.chmod(path, os.stat(path).st_mode | stat.S_IEXEC)
        return path

    def test_page_and_captcha(self):
        import amazon_fetch
        amazon_fetch.OBSCURA_BIN = self._fake_bin("https://www.amazon.co.uk/s?k=x", "<html>ok</html>")
        self.assertEqual(amazon_fetch.fetch_with_obscura("https://www.amazon.co.uk/s?k=x"), "<html>ok</html>")
        amazon_fetch.OBSCURA_BIN = self._fake_bin("https://www.amazon.co.uk/errors/validateCaptcha", "<form action='/errors/validateCaptcha'>")
        with self.assertRaises(amazon_fetch.AmazonPageBlocked):
            amazon_fetch.fetch_with_obscura("https://www.amazon.co.uk/s?k=x")
        amazon_fetch.OBSCURA_BIN = self._fake_bin("https://www.amazon.co.uk/ap/signin", "<html>Sorry! Something went wrong!</html>")
        with self.assertRaises(amazon_fetch.AmazonPageBlocked):
            amazon_fetch.fetch_with_obscura("https://www.amazon.co.uk/s?k=x")


class McpTests(unittest.TestCase):
    def test_tools_over_http(self):
        os.environ["MCP_TOKEN"] = "testtoken"
        import server  # first import adds /mcp/<MCP_TOKEN>
        amazon = FakeAmazon({("Carex HANDWASH SENSITIVE ANTI BAC 250ml", 1): page([card("B000000001", "Carex Sensitive Anti-Bac Hand Wash 250ml")])})
        original = main.fetch_amazon_page
        main.fetch_amazon_page = amazon
        try:
            from fastapi.testclient import TestClient
            headers = {"accept": "application/json, text/event-stream", "content-type": "application/json"}
            with TestClient(server.app) as client:
                listed = client.post("/mcp/testtoken", headers=headers,
                                     json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).json()
                names = {t["name"] for t in listed["result"]["tools"]}
                self.assertEqual(names, {"find_brand", "search_amazon_uk"})
                called = client.post("/mcp/testtoken", headers=headers, json={
                    "jsonrpc": "2.0", "id": 2, "method": "tools/call",
                    "params": {"name": "search_amazon_uk",
                               "arguments": {"title": "CAREX HANDWASH - SENSITIVE ANTI-BAC (No ROI)", "size": "250ml", "pack": "6"}}}).json()
                data = json.loads(called["result"]["content"][0]["text"])
                self.assertEqual(data["candidates"][0]["asin"], "B000000001")
                self.assertEqual(client.post("/mcp/wrong", headers=headers, json={}).status_code, 404)
        finally:
            main.fetch_amazon_page = original


if __name__ == "__main__":
    unittest.main()
