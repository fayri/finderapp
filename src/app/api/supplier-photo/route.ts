// Product photo from the supplier's own website (owner, 15 Dec 2026: "if there's no image in the xlsx, first check the
// image from the supplier using title or EAN, then search on Amazon"; "photos are usually there without a login - if a
// login is needed, skip it and say so"). The server opens the site's search page for the EAN or title, then the first
// product page that fits, and takes its main photo (og:image / product data).
//   GET ?site=<supplier address or a search page address>&q=<EAN or title>
//     -> {ok:true, image, page} | {ok:false, login?:true, error}
export const maxDuration = 45;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?|\[?f[cd])/i;
const LOGIN = /\/(log-?in|sign-?in|account\/login|customer\/account\/login|my-account|auth)\b/i;

function searchUrls(site: string, q: string): string[] {
  const enc = encodeURIComponent(q);
  if (site.includes("{q}")) return [site.replace("{q}", enc)];
  const u = new URL(site);
  const key = ["q", "s", "search", "query", "keyword", "keywords", "k", "term", "text", "search_query"].find((k) => u.searchParams.has(k));
  if (key) { u.searchParams.set(key, q); return [u.toString()]; }
  const o = u.origin;
  return [`${o}/search?q=${enc}`, `${o}/search?type=product&q=${enc}`, `${o}/?s=${enc}&post_type=product`, `${o}/catalogsearch/result/?q=${enc}`, `${o}/search?query=${enc}`];
}

async function get(url: string): Promise<{ html: string; url: string; status: number }> {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml", "accept-language": "en-GB,en;q=0.9" },
    redirect: "follow", signal: AbortSignal.timeout(15_000) });
  const html = (await r.text()).slice(0, 1_500_000);
  return { html, url: r.url || url, status: r.status };
}

const needsLogin = (p: { html: string; url: string; status: number }) =>
  p.status === 401 || p.status === 403 && /log ?in|sign ?in/i.test(p.html) || LOGIN.test(new URL(p.url).pathname)
  || (/<input[^>]+type=["']?password/i.test(p.html) && !/<meta[^>]+og:type[^>]+product/i.test(p.html) && /log ?in|sign ?in/i.test(p.html.slice(0, 200_000)) && !/product/i.test(new URL(p.url).pathname));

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
function fits(html: string, q: string): boolean {
  const text = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "") + " " + (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "");
  if (/^\d{8,14}$/.test(q)) return html.includes(q) || html.includes(q.replace(/^0+/, ""));
  const want = words(q), have = new Set(words(text.replace(/<[^>]+>/g, " ")));
  return want.length > 0 && want.filter((w) => have.has(w)).length / want.length >= 0.5;
}

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const q = (p.get("q") || "").trim().slice(0, 200);
  let site = (p.get("site") || "").trim();
  if (site && !/^https?:\/\//i.test(site)) site = "https://" + site;
  let host = "";
  try { host = new URL(site).hostname; } catch { /* checked below */ }
  if (!q || !host || PRIVATE.test(host)) return Response.json({ ok: false, error: "Type the supplier's website address (https://…)." });
  try {
    for (const url of searchUrls(site, q)) {
      let page;
      try { page = await get(url); } catch { continue; }
      if (needsLogin(page)) return Response.json({ ok: false, login: true, error: "the supplier's website needs a login to show products" });
      if (page.status >= 400) continue;
      // the search went straight to the product
      if (isProductPage(page.html) && fits(page.html, q)) {
        const image = productPhoto(page.html, page.url);
        if (image) return Response.json({ ok: true, image, page: page.url });
      }
      // first few product links on the results page
      const origin = new URL(page.url).origin, seen = new Set<string>();
      const links = [...page.html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)].map((m) => abs(m[1], page.url))
        .filter((h) => h.startsWith(origin) && /\/(products?|p|item|items|shop|product-page)\/|\.html?(\?|$)|[?&](product_id|pid|id)=/i.test(h) && !/\/(cart|basket|account|login|search|category|categories|collections\/?$)/i.test(h))
        .filter((h) => (seen.has(h) ? false : (seen.add(h), true))).slice(0, 4);
      for (const link of links) {
        let prod;
        try { prod = await get(link); } catch { continue; }
        if (needsLogin(prod)) return Response.json({ ok: false, login: true, error: "the supplier's website needs a login to show products" });
        if (!fits(prod.html, q)) continue;
        const image = productPhoto(prod.html, prod.url);
        if (image) return Response.json({ ok: true, image, page: prod.url });
      }
      if (links.length) break; // the search worked but nothing fitted: don't try other search addresses
    }
    return Response.json({ ok: false, error: "no matching product found on the supplier's website" });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) });
  }
}
