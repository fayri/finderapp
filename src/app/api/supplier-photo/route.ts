// Product photo from the supplier's own website (owner, 15 Dec 2026: "if there's no image in the xlsx, first check the
// image from the supplier using title or EAN, then search on Amazon"; "photos are usually there without a login - if a
// login is needed, skip it and say so"). The server opens the site's search page for the EAN or title, then the first
// product page that fits, and takes its main photo (og:image / product data).
//   GET ?site=<supplier address or a search page address>&code=<supplier's code>&q=<EAN>&q=<title>
//     -> {ok:true, image, page} | {ok:false, login?:true, error}
import { dbUrl, sql } from "@/lib/db";
import { realEan, searchLink, searchTemplate } from "@/lib/supplier-site";
import { weightOnPage } from "@/lib/product-weight";

export const maxDuration = 60;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?|\[?f[cd])/i;
const LOGIN = /\/(log-?in|sign-?in|account\/login|customer\/account\/login|my-account|auth)\b/i;

function searchUrls(site: string, q: string): string[] {
  const enc = encodeURIComponent(q);
  const template = searchTemplate(site);
  if (template) return [searchLink(template, q)];
  const o = new URL(site).origin; // only the website's address: the usual search addresses are tried
  return [`${o}/search?q=${enc}`, `${o}/catalogsearch/result/?q=${enc}`, `${o}/search?type=product&q=${enc}`, `${o}/?s=${enc}&post_type=product`, `${o}/search?query=${enc}`];
}

async function get(url: string): Promise<{ html: string; url: string; status: number }> {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml", "accept-language": "en-GB,en;q=0.9" },
    redirect: "follow", signal: AbortSignal.timeout(15_000) });
  const html = (await r.text()).slice(0, 1_500_000);
  return { html, url: r.url || url, status: r.status };
}

// A login is needed only when the site sends you to its login page or says products are for customers only. A "Log in"
// link or form in the header is normal on trade sites that show products to everyone (Pricecheck: "Log In for prices").
const needsLogin = (p: { html: string; url: string; status: number }) =>
  p.status === 401 || LOGIN.test(new URL(p.url).pathname)
  || /(log ?in|sign ?in|register)\s+(to|in order to)\s+(view|see|browse|access)\s+(our\s+)?(products|catalogue|catalog|the site|this page)|(trade|registered)\s+customers\s+only|members\s+only/i.test(p.html.replace(/<[^>]+>/g, " "));

const abs = (href: string, base: string) => { try { return new URL(href.replace(/&amp;/g, "&"), base).toString(); } catch { return ""; } };
function productPhoto(html: string, base: string): string {
  const og = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      for (const x of (Array.isArray(j) ? j : j["@graph"] || [j])) {
        if (/Product/i.test(String(x?.["@type"]))) { const im = Array.isArray(x.image) ? x.image[0] : x.image?.url || x.image; if (im) return abs(String(im), base); }
      }
    } catch { /* not JSON */ }
  }
  return og ? abs(og[1], base) : "";
}
const isProductPage = (html: string) => /<meta[^>]+og:type["'][^>]+content=["'](?:og:)?product/i.test(html) || /"@type"\s*:\s*"Product"/.test(html);
const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !/^\d+(ml|g|l|s)?$/.test(w));
type Ask = { q: string; code?: boolean; title: string };
// The supplier's code: the product page's address ends with it (Regal: /centrefeed-2ply-blue-110m-p-6663) or the page gives
// it as its code. A bare number somewhere on the page proves nothing.
function codeFits(html: string, url: string, code: string): boolean {
  const c = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let path = url; try { path = decodeURIComponent(new URL(url).pathname); } catch { /* as it is */ }
  return new RegExp(`(^|[-_/])${c}(\\.html?)?/?$`, "i").test(path)
    || new RegExp(`(sku|mpn|code|ref|reference|item no\\.?|product no\\.?)["'\\s:#.]{0,6}${c}(?![\\w-])`, "i").test(html.replace(/<[^>]+>/g, " ")) || new RegExp(`"(sku|mpn|productID)"\\s*:\\s*"?${c}["\\s,}]`, "i").test(html);
}
function fits(html: string, url: string, { q, code, title }: Ask): boolean {
  const text = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "") + " " + (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "");
  if (code) { // the code, and at least a third of the title's words when a title is known (a code can be another shop's number)
    const t = words(title), have = new Set(words(text.replace(/<[^>]+>/g, " ")));
    return codeFits(html, url, q) && (!t.length || t.filter((w) => have.has(w)).length / t.length >= 0.34);
  }
  if (/^\d{8,14}$/.test(q)) return html.includes(q) || html.includes(q.replace(/^0+/, ""));
  const want = words(q), have = new Set(words(text.replace(/<[^>]+>/g, " ")));
  return want.length > 0 && want.filter((w) => have.has(w)).length / want.length >= 0.5;
}

type Found = { image: string; page: string; html: string } | { login: true } | null;
const LOGIN_ERR = "the supplier's website needs a login to show products";
// anyPage: the product page is wanted even without a photo (for its weight)
async function findPhoto(site: string, ask: Ask, anyPage = false): Promise<Found> {
    const { q } = ask;
    for (const url of searchUrls(site, q)) {
      let page;
      try { page = await get(url); } catch { continue; }
      if (needsLogin(page)) return { login: true };
      if (page.status >= 400) continue;
      // the search went straight to the product
      const moved = new URL(page.url).pathname !== new URL(url).pathname; // Regal goes from the search to the product by itself
      if ((isProductPage(page.html) || moved) && fits(page.html, page.url, ask)) {
        const image = productPhoto(page.html, page.url);
        if (image || anyPage) return { image, page: page.url, html: page.html };
      }
      // first few product links on the results page
      // links to products: by the words / code / EAN in the link or its text first, then the usual product addresses
      const origin = new URL(page.url).origin, seen = new Set<string>();
      const want = /^\d{8,14}$/.test(q) ? [] : words(q), code = q.toLowerCase();
      const links = [...page.html.matchAll(/(<a\b[^>]*href=["']([^"'#]+)["'][^>]*>)([\s\S]{0,600}?)<\/a>/gi)]
        .map((m) => ({ href: abs(m[2], page.url), text: (m[1].match(/title=["']([^"']*)/i)?.[1] || "") + " " + m[3].replace(/<[^>]+>/g, " "),
          tile: /class=["'][^"']*product/i.test(m[1]) || /<img\b/i.test(m[3]) }))
        .filter((l) => l.href.startsWith(origin) && !/\/(cart|basket|checkout|account|customer|login|search|catalogsearch|wishlist|compare)(\/|\?|$)/i.test(l.href))
        .map((l) => {
          const hay = (l.href + " " + l.text).toLowerCase().replace(/[^a-z0-9]+/g, " ");
          const hits = want.filter((w) => hay.includes(w)).length;
          const score = (code.length >= (ask.code ? 3 : 5) && !/\s/.test(code) && hay.replace(/\s/g, "").includes(code.replace(/[^a-z0-9]/g, "")) ? 10 : 0)
            + (want.length ? hits / want.length : 0) * 5 + (/\/(products?|p|item|items|product-page)\/|\.html?(\?|$)/i.test(l.href) ? 1 : 0)
            + (l.tile ? 1.5 : 0); // a product tile on the results page (photo / "product" link)
          return { href: l.href, score };
        })
        .filter((l) => l.score >= (want.length ? 2.5 : 1)).sort((a, b) => b.score - a.score).map((l) => l.href)
        .filter((h) => (seen.has(h) ? false : (seen.add(h), true))).slice(0, 4);
      for (const link of links) {
        let prod;
        try { prod = await get(link); } catch { continue; }
        if (needsLogin(prod)) return { login: true };
        if (!fits(prod.html, prod.url, ask)) continue;
        const image = productPhoto(prod.html, prod.url);
        if (image || anyPage) return { image, page: prod.url, html: prod.html };
      }
      // nothing fitted: the next search address (Pricecheck's /search?q= shows no results; /catalogsearch/result/?q= does)
    }
  return null;
}

// Photos found are kept in Neon by website + EAN / product code / title (owner, 17 Dec 2026: a restart must not look
// up every photo again); "not found" is not kept, so those are tried again next time
const cacheKey = (host: string, q: string) => `${host.replace(/^www\./, "")}|${q.toLowerCase().replace(/\s+/g, " ").trim()}`;

//   GET ?site=<address>&code=<code>&q=<EAN>&q=<title>  (tried in that order) -> {ok, image, page, saved?} | {ok:false, login?, error}
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const code = (p.get("code") || "").trim().slice(0, 40);
  // a barcode of zeros is not searched: it "fits" every product
  const words_ = [...new Set(p.getAll("q").map((x) => x.trim().slice(0, 200)).filter((x) => x && (!/^\d+$/.test(x) || realEan(x))))].slice(0, 3);
  const title = words_.find((x) => !/^\d+$/.test(x)) || "";
  const asks: Ask[] = [...(/^[\w./-]{3,40}$/.test(code) && /\d/.test(code) ? [{ q: code, code: true, title }] : []), ...words_.map((q) => ({ q, title }))];
  let site = (p.get("site") || "").trim();
  if (site && !/^https?:\/\//i.test(site)) site = "https://" + site;
  let host = "";
  try { host = new URL(site).hostname; } catch { /* checked below */ }
  if (!asks.length || !host || PRIVATE.test(host)) return Response.json({ ok: false, error: "Type the supplier's website address (https://…)." });
  const keys = asks.map((a) => cacheKey(host, a.code ? `code:${a.q}` : a.q));
  // &want=weight -> {ok, weight:{kg, pack}, page} | {ok:false, page?, login?, error}: the weight on the product page
  if (p.get("want") === "weight") {
    try {
      for (const a of asks) {
        const f = await findPhoto(site, a, true);
        if (f && "login" in f) return Response.json({ ok: false, login: true, error: LOGIN_ERR });
        if (f) { const weight = weightOnPage(f.html); return Response.json(weight ? { ok: true, weight, page: f.page } : { ok: false, page: f.page, error: "no weight on the product page" }); }
      }
      return Response.json({ ok: false, error: "no matching product found on the supplier's website" });
    } catch (e) { return Response.json({ ok: false, failed: true, error: String((e as Error)?.message || e).slice(0, 200) }); }
  }
  let cache: ReturnType<typeof sql> | null = null;
  if (dbUrl()) {
    try {
      cache = sql(); await cache.ready;
      const rows = (await cache.q`select key, image, page from finder.supplier_photos where key = any(${keys})`) as Array<{ key: string; image: string; page: string }>;
      const hit = keys.map((k) => rows.find((r) => r.key === k)).find(Boolean);
      if (hit) return Response.json({ ok: true, image: hit.image, page: hit.page, saved: true });
    } catch { cache = null; }
  }
  try {
    for (const [i, a] of asks.entries()) {
      const f = await findPhoto(site, a);
      if (f && "login" in f) return Response.json({ ok: false, login: true, error: LOGIN_ERR });
      if (f) {
        // kept under the barcode only when the barcode found it: two products can share one barcode
        if (cache) for (const k of keys.filter((_k, j) => j === i || !realEan(asks[j].q) || asks[j].code)) await cache.q`insert into finder.supplier_photos (key, image, page) values (${k}, ${f.image}, ${f.page}) on conflict (key) do update set image = excluded.image, page = excluded.page, found_at = now()`.catch(() => {});
        return Response.json({ ok: true, image: f.image, page: f.page });
      }
    }
    return Response.json({ ok: false, error: "no matching product found on the supplier's website" });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) });
  }
}

// Photos found before, for a whole file at once (owner, 28 Dec 2026: the page should show the photos as soon as a file is loaded)
//   POST {site, items:[{code, q:[EAN, title]}]} -> {ok, photos:[{image, page} | null, ...]} in the order of the items
export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, photos: [] });
  try {
    const b = (await req.json()) as { site?: unknown; items?: unknown };
    let site = String(b.site ?? "").trim();
    if (!/^https?:\/\//i.test(site)) site = "https://" + site;
    const host = new URL(site).hostname;
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 1000) as Array<{ code?: unknown; q?: unknown }>;
    const keys = items.map((i) => {
      const code = String(i.code ?? "").trim().slice(0, 40), q = (Array.isArray(i.q) ? i.q : []).slice(0, 3).map((x) => String(x ?? "").trim().slice(0, 200));
      return [...(/^[\w./-]{3,40}$/.test(code) && /\d/.test(code) ? [cacheKey(host, `code:${code}`)] : []), ...q.filter((x) => x && (!/^\d+$/.test(x) || realEan(x))).map((x) => cacheKey(host, x))];
    });
    const all = [...new Set(keys.flat())];
    if (!all.length) return Response.json({ ok: true, photos: items.map(() => null) });
    const { q, ready } = sql();
    await ready;
    const rows = (await q`select key, image, page from finder.supplier_photos where key = any(${all}::text[])`) as Array<{ key: string; image: string; page: string }>;
    const found = new Map(rows.map((r) => [r.key, { image: r.image, page: r.page }]));
    return Response.json({ ok: true, photos: keys.map((ks) => ks.map((k) => found.get(k)).find(Boolean) ?? null) });
  } catch (e) {
    return Response.json({ ok: false, photos: [], error: String((e as Error)?.message || e).slice(0, 200) });
  }
}
