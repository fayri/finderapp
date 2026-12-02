// Product Finder search runner. The extension injects finderRun() into an amazon.co.uk tab (main world),
// so Amazon sees the user's own Chrome: UK connection, their cookies, £ prices. Same rules as
// agent/amazon_search_runner.template.js (owner, 1-2 Dec 2026).
function finderRun(PRODUCTS, BRANDS, OPTS) {
  // (Kept inside each injected function: chrome.scripting sends only the function itself to the page.)
  // Reads a product page (Document): £ price, category breadcrumb and the large photo. Used by finderRun and by the
  // on-demand "Get price & category" button (finderDetails).
  function finderReadDetails(doc) {
    const pounds = (t) => (t && t.includes("£") ? t.trim() : "");
    let price = "";
    for (const sel of ["#corePrice_feature_div .a-offscreen", "#corePriceDisplay_desktop_feature_div .a-offscreen",
      "#apex_desktop .a-price .a-offscreen", "#tabular-buybox .a-offscreen", "#price_inside_buybox"]) {
      const el = doc.querySelector(sel);
      price = pounds(el ? el.textContent : "");
      if (price) break;
    }
    const crumbs = [...doc.querySelectorAll("#wayfinding-breadcrumbs_feature_div li a")].map((a) => a.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
    const sub = doc.querySelector("#nav-subnav");
    const breadcrumb = crumbs.length ? crumbs.join(" > ") : (sub && sub.getAttribute("data-category")) || "";
    // Amazon's fee category is closest to the Best Sellers Rank root ("#563 in Grocery (See Top 100 in Grocery)"),
    // which can differ from the breadcrumb; sellerassistant.app / Seller Central use that one (owner, 2 Dec 2026).
    const details = ["#detailBulletsWrapper_feature_div", "#productDetails_detailBullets_sections1", "#prodDetails", "#SalesRank", "#detailBullets_feature_div"]
      .map((q) => (doc.querySelector(q) || {}).textContent || "").join(" ").replace(/\s+/g, " ");
    const bsr = details.match(/Best Sellers Rank:?\s*#?[\d,]+\s+in\s+([^(#]+?)\s*\(/i);
    const category = bsr ? bsr[1].trim() : breadcrumb;
    const img = doc.querySelector("#landingImage, #imgTagWrapperId img");
    const image = img ? img.getAttribute("data-old-hires") || img.getAttribute("src") || "" : "";
    return { price, category, breadcrumb, image };
  }
  if (window.__finder && window.__finder.state === "running") return "already running";

  
  
  const GAP_MS = OPTS.gapMs || 3000;
  const MAX_PAGES = OPTS.maxPages || 20;
  const CLOSE = 0.66;

  const F = (window.__finder = {
    state: "running", started: Date.now(), done: 0, total: PRODUCTS.length, requests: 0,
    results: [], error: "", deliver: "",
  });

  let last = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  class Blocked extends Error {}

  async function get(path) {
    const wait = GAP_MS - (Date.now() - last);
    if (wait > 0) await sleep(wait);
    last = Date.now();
    F.requests++;
    let res;
    for (let attempt = 0; ; attempt++) {
      try { res = await fetch(path, { credentials: "include" }); break; }
      catch (e) { // network drop (not an Amazon check page): wait and try again, 3 times
        if (attempt >= 3) throw e;
        F.retries = (F.retries || 0) + 1;
        await sleep([10000, 30000, 60000][attempt]);
      }
    }
    const text = await res.text();
    const low = text.toLowerCase();
    if (res.url.includes("validateCaptcha") || low.includes("enter the characters you see below") ||
        low.includes("type the characters you see in this image") || low.includes("to discuss automated access to amazon data") ||
        low.includes("click the button below to continue shopping")) {
      throw new Blocked("Amazon is showing a CAPTCHA / automated-access page. The run stopped without retrying.");
    }
    if (res.status === 503 || low.includes("sorry! something went wrong")) {
      throw new Blocked(`Amazon returned an error page (HTTP ${res.status}). The run stopped.`);
    }
    return new DOMParser().parseFromString(text, "text/html");
  }

  // ---------- text helpers ----------
  const norm = (s) => (s || "").toUpperCase().replace(/’/g, "'").replace(/[^A-Z0-9&'.+\- ]/g, " ").replace(/\s+/g, " ").trim();
  const compact = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const brandList = BRANDS.multiWordBrands.map(norm).sort((a, b) => b.length - a.length);
  const weak = new Set(BRANDS.weakFirstWords.map(norm));

  function findBrand(title) {
    // "DUO / SUPERBRIGHT - ..." : the brand is after the slash
    const head = (title || "").split(" - ")[0];
    const named = head.includes("/") ? head.split("/").pop() + " " + (title || "").slice(head.length) : title;
    const words = norm((named || "").replace(/\([^)]*\)/g, " ")).split(" ").filter((w) => w && w !== "-");
    if (!words.length) return "";
    const text = words.join(" ");
    for (const b of brandList) if (text === b || text.startsWith(b + " ")) return b;
    if ((weak.has(words[0]) || words[0].length <= 2) && words[1] && !/\d/.test(words[1])) return `${words[0]} ${words[1]}`;
    return words[0];
  }

  const UNITS = { ml: ["vol", 1], cl: ["vol", 10], l: ["vol", 1000], ltr: ["vol", 1000], litre: ["vol", 1000], g: ["wt", 1], kg: ["wt", 1000], oz: ["wt", 28.35] };
  const COUNT_WORDS = "pk|pack|packs|pcs|pieces|count|ct|rolls?|tablets?|tabs|wipes|sheets?|sht|scourers?|sponges?|bags?|pods|capsules?|caps|pads?|cloths?|bars?|sachets?|pairs?|liners?|towels?";

  function supplierSize(size) {
    const s = (size || "").trim().toLowerCase();
    let m = s.match(/^(\d+(?:[.,]\d+)?)\s*(ml|cl|l|ltr|litre|g|kg|oz)$/);
    if (m) { const [kind, f] = UNITS[m[2]]; return { kind, value: parseFloat(m[1].replace(",", ".")) * f, text: size }; }
    m = s.match(/^(\d+)\s*(?:'?s|pk|pack|sht|sheets?|pcs)$/);
    if (m) return { kind: "count", value: +m[1], text: size };
    return { kind: "unchecked", text: size };
  }

  function sizeMatches(sz, title) {
    if (sz.kind === "unchecked") return true;
    const t = (title || "").toLowerCase();
    if (sz.kind === "count") {
      const n = sz.value;
      return new RegExp(`(^|[^0-9.])${n}\\s*(x\\b|-?\\s*(${COUNT_WORDS})\\b)|pack of ${n}\\b|\\b${n}'s\\b|\\(${n}\\)`).test(t);
    }
    const re = /(\d+(?:[.,]\d+)?)\s*(ml|cl|ltr|litre|liter|l|kg|g|oz)\b/g;
    let m;
    while ((m = re.exec(t))) {
      const unit = m[2] === "liter" ? "litre" : m[2];
      const [kind, f] = UNITS[unit] || [];
      if (kind === sz.kind && Math.abs(parseFloat(m[1].replace(",", ".")) * f - sz.value) <= sz.value * 0.05) return true;
    }
    return false;
  }

  const SIZE_TOKEN = /\b\d+(?:[.,]\d+)?\s*(?:ml|cl|l|ltr|g|kg|mg|oz|pk|pack|pcs?|sht|sheets?|ply|'s|s)\b|\bco:\w+|\bpm\s?\d+(?:\.\d+)?|\bFSC\b|[®^]/gi;
  const GENERIC = new Set(["the", "and", "for", "with", "pack", "of", "new", "orig", "wsl"]);
  function titleWords(title, brand) {
    const bw = new Set(brand.toLowerCase().split(" "));
    return (title || "").replace(/\([^)]*\)/g, " ").replace(SIZE_TOKEN, " ").replace(/[-/:]/g, " ")
      .split(/\s+/).filter((w) => w && !bw.has(w.toLowerCase())).join(" ");
  }
  function titleHit(words, candidateTitle) {
    const wanted = (words.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !GENERIC.has(w));
    if (!wanted.length) return 1;
    const c = compact(candidateTitle);
    return Math.round((wanted.filter((w) => c.includes(w)).length / wanted.length) * 1000) / 1000;
  }
  // The brand must be among the first 5 words of the Amazon title (where Amazon puts it), written as one word or
  // several ("Superbright" = "Super Bright"). A brand word late in the title ("... Super Bright LED") does not count.
  function brandMatches(brand, title) {
    const head = compact((title || "").split(/\s+/).slice(0, 5).join(" "));
    return head.includes(compact(brand));
  }
  function packCount(title) {
    const t = (title || "").toLowerCase();
    const m = t.match(/pack of (\d+)/) || t.match(/(\d+)\s*x\s*\d/) || t.match(/\d+(?:\.\d+)?\s*(?:ml|g|l|kg)\s*x\s*(\d+)/) ||
      t.match(/(\d+)\s*-?\s*pack\b/) || t.match(/\bx\s*(\d+)\b/);
    return m ? +m[1] : 1;
  }
  const pounds = (s) => (s && s.includes("£") ? s.trim() : "");

  // ---------- Amazon pages ----------
  function readCards(doc) {
    const out = [];
    for (const el of doc.querySelectorAll('[data-component-type="s-search-result"][data-asin]')) {
      const asin = el.getAttribute("data-asin");
      if (!/^[A-Z0-9]{10}$/.test(asin || "")) continue;
      // Many cards have two headings: the brand ("Cushelle") and the product line. Read them all, not just the first.
      const heads = [...el.querySelectorAll("h2")].map((h) => (h.getAttribute("aria-label") || h.textContent || "").trim()).filter(Boolean);
      const title = [...new Set(heads)].join(" ").replace(/^Sponsored Ad - /, "").replace(/\s+/g, " ").trim();
      const priceEl = el.querySelector(".a-price:not(.a-text-price) .a-offscreen");
      const img = el.querySelector("img.s-image");
      out.push({ asin, title, url: `https://www.amazon.co.uk/dp/${asin}`, image: img ? img.getAttribute("src") : "",
        price: pounds(priceEl ? priceEl.textContent : ""), sponsored: /sponsored/i.test(el.textContent.slice(0, 200)) });
    }
    return out;
  }
  const hasNext = (doc) => { const n = doc.querySelector(".s-pagination-next"); return !!(n && n.tagName === "A" && !n.classList.contains("s-pagination-disabled")); };
  const noResults = (doc) => /no results for|did not match any products/i.test(doc.body ? doc.body.textContent.slice(0, 20000) : "");

  async function readQuery(query, maxPages) {
    const cards = [], seen = new Set();
    let pages = 0, amazonNoResults = false;
    for (let page = 1; page <= (maxPages || MAX_PAGES); page++) {
      const doc = await get(`/s?k=${encodeURIComponent(query)}&page=${page}`);
      pages++;
      if (page === 1) F.deliver = (doc.querySelector("#glow-ingress-line2") || {}).textContent?.trim() || F.deliver;
      const nr = noResults(doc);
      if (page === 1 && nr) amazonNoResults = true;
      for (const c of readCards(doc)) if (!seen.has(c.asin)) { seen.add(c.asin); c.fromMoreResults = nr; cards.push(c); }
      if (nr || !hasNext(doc)) break;
    }
    return { cards, pages, amazonNoResults };
  }

  // Product page: £ price, category (breadcrumb, for the referral fee) and the large photo.
  async function productDetails(asin) {
    const doc = await get(`/dp/${asin}`);
    return finderReadDetails(doc);
  }

  async function searchProduct(p) {
    const brand = norm(p.brand || "") || findBrand(p.title);
    const sz = supplierSize(p.size);
    const words = titleWords(p.title, brand);
    const qsize = sz.kind === "count" ? (p.size.match(/\d+/) || [""])[0] + (/(pk|pack)/i.test(p.size) ? " pack" : "") : (p.size || "");
    const packN = String(p.pack || "").replace(/\D/g, "");
    // Supplier titles are often "PRODUCT - VARIANT" (ZOFLORA DISINFECTANT - LEMON ZING): Amazon titles lead with the
    // variant ("Zoflora Lemon Zing ..."), so brand + variant + size is searched too (owner, 1 Dec 19:43).
    const variant = p.title.includes(" - ") ? titleWords(p.title.split(" - ").slice(1).join(" "), brand) : "";
    const options = [["brand+title+size", `${brand} ${words} ${qsize}`]];
    if (variant && variant !== words) options.push(["brand+variant+size", `${brand} ${variant} ${qsize}`]);
    options.push(["brand+size", `${brand} ${qsize}`]);
    if (packN && packN !== "1") options.push(["brand+size+pack+title", `${brand} ${qsize} pack of ${packN} ${words}`]);
    const out = { ...p, brand, brandSource: p.brand ? "file" : "title", sizeChecked: sz.kind !== "unchecked",
      status: "", message: "", searches: [], candidates: [] };
    if (!brand) { out.status = "not-found"; out.message = "No brand could be read from the title."; return out; }
    const found = new Map(), seenQ = new Set();
    for (const [stage, q0] of options) {
      const query = q0.replace(/\s+/g, " ").trim().slice(0, 220);
      if (seenQ.has(query.toLowerCase())) continue;
      seenQ.add(query.toLowerCase());
      const r = await readQuery(query);
      let kept = 0, close = 0;
      for (const c of r.cards) {
        if (!brandMatches(brand, c.title) || !sizeMatches(sz, c.title)) continue;
        kept++;
        c.titleHit = titleHit(words, c.title);
        if (c.titleHit >= CLOSE) close++;
        if (!found.has(c.asin)) found.set(c.asin, { ...c, searchedBy: stage, packCount: packCount(c.title), priceSource: c.price ? "search page" : "" });
      }
      out.searches.push({ stage, query, pages: r.pages, amazonNoResults: r.amazonNoResults, listings: r.cards.length, brandAndSizeMatches: kept, closeTitleMatches: close });
      if ([...found.values()].some((c) => c.titleHit >= CLOSE)) break;
    }
    const list = [...found.values()];
    list.sort((a, b) => b.titleHit - a.titleHit || (a.sponsored - b.sponsored));
    // Product page for the closest match (category for the fee, large photo) and for every listing without a £ price.
    for (const [i, c] of list.entries()) {
      if (i > 0 && c.price) continue;
      const d = await productDetails(c.asin);
      if (!c.price) { c.price = d.price; c.priceSource = d.price ? "product page" : "no £ price on the product page"; }
      if (d.category) { c.category = d.category; c.categorySource = d.category === d.breadcrumb ? "product page breadcrumb" : "Best Sellers Rank"; c.breadcrumb = d.breadcrumb; }
      if (d.image) c.imageLarge = d.image;
    }
    // Listings of one product share its category: the closest match's category is used for the others.
    const cat = (list.find((c) => c.category) || {}).category || "";
    for (const c of list) if (!c.category && cat) { c.category = cat; c.categorySource = "closest match"; }
    out.candidates = list;
    out.status = list.length ? "found" : "not-found";
    out.message = list.length
      ? `${list.length} listing(s) with brand ${brand} and size ${p.size}.` + (list.some((c) => c.titleHit >= CLOSE) ? "" : " None has most of the title words: check by eye.")
      : `No Amazon UK listing has the brand ${brand} and the size ${p.size || "(none)"}.`;
    if (!out.sizeChecked && p.size) out.message += ` Size "${p.size}" not checked automatically.`;
    return out;
  }

  // UK delivery address + GBP, set automatically when Amazon shows another country (no human step needed).
  async function ensureUk() {
    const doc = await get("/s?k=test");
    const deliver = ((doc.querySelector("#glow-ingress-line2") || {}).textContent || "").trim();
    if (/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d?[A-Z]{0,2}\b/.test(deliver) && !/pakistan|germany|united states/i.test(deliver)) { F.deliver = deliver; return; }
    const r = await fetch("/portal-migration/hz/glow/get-rendered-address-selections?deviceType=desktop&pageType=Search&actionSource=glow", { credentials: "include" });
    const t = await r.text();
    const m = t.match(/anti-csrftoken-a2z[^>]*content="([^"]+)"/) || t.match(/anti-csrftoken-a2z"\s*:\s*"([^"]+)"/);
    if (!m) { F.deliver = `${deliver} (UK address could not be set)`; return; }
    const body = new URLSearchParams({ locationType: "LOCATION_INPUT", zipCode: OPTS.postcode, storeContext: "generic", deviceType: "web",
      pageType: "Search", actionSource: "glow", almBrandId: "undefined" });
    await fetch("/portal-migration/hz/glow/address-change?actionSource=glow", { method: "POST", credentials: "include",
      headers: { "anti-csrftoken-a2z": m[1], "content-type": "application/x-www-form-urlencoded" }, body: body.toString() });
    document.cookie = "i18n-prefs=GBP; domain=.amazon.co.uk; path=/";
    F.deliver = "set to " + OPTS.postcode;
  }

  (async () => {
    try {
      await ensureUk();
      for (const p of PRODUCTS) {
        if (F.stop) { F.state = "stopped"; break; }
        F.current = p.title;
        F.results.push(await searchProduct(p));
        F.done++;
      }
      if (F.state !== "stopped") F.state = "done";
    } catch (e) {
      F.state = e instanceof Blocked ? "blocked" : "error";
      F.error = String(e && e.message || e);
    }
    F.finished = Date.now();
  })();
  return `started ${PRODUCTS.length} products`;
}


// On demand from the results table: product pages for a few ASINs, 3 s apart. Runs in the Amazon tab (main world).
async function finderDetails(asins) {
  // (Kept inside each injected function: chrome.scripting sends only the function itself to the page.)
  // Reads a product page (Document): £ price, category breadcrumb and the large photo. Used by finderRun and by the
  // on-demand "Get price & category" button (finderDetails).
  function finderReadDetails(doc) {
    const pounds = (t) => (t && t.includes("£") ? t.trim() : "");
    let price = "";
    for (const sel of ["#corePrice_feature_div .a-offscreen", "#corePriceDisplay_desktop_feature_div .a-offscreen",
      "#apex_desktop .a-price .a-offscreen", "#tabular-buybox .a-offscreen", "#price_inside_buybox"]) {
      const el = doc.querySelector(sel);
      price = pounds(el ? el.textContent : "");
      if (price) break;
    }
    const crumbs = [...doc.querySelectorAll("#wayfinding-breadcrumbs_feature_div li a")].map((a) => a.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
    const sub = doc.querySelector("#nav-subnav");
    const breadcrumb = crumbs.length ? crumbs.join(" > ") : (sub && sub.getAttribute("data-category")) || "";
    // Amazon's fee category is closest to the Best Sellers Rank root ("#563 in Grocery (See Top 100 in Grocery)"),
    // which can differ from the breadcrumb; sellerassistant.app / Seller Central use that one (owner, 2 Dec 2026).
    const details = ["#detailBulletsWrapper_feature_div", "#productDetails_detailBullets_sections1", "#prodDetails", "#SalesRank", "#detailBullets_feature_div"]
      .map((q) => (doc.querySelector(q) || {}).textContent || "").join(" ").replace(/\s+/g, " ");
    const bsr = details.match(/Best Sellers Rank:?\s*#?[\d,]+\s+in\s+([^(#]+?)\s*\(/i);
    const category = bsr ? bsr[1].trim() : breadcrumb;
    const img = doc.querySelector("#landingImage, #imgTagWrapperId img");
    const image = img ? img.getAttribute("data-old-hires") || img.getAttribute("src") || "" : "";
    return { price, category, breadcrumb, image };
  }
  const out = {};
  for (const [i, asin] of asins.entries()) {
    if (!/^[A-Z0-9]{10}$/.test(asin)) continue;
    if (i) await new Promise((r) => setTimeout(r, 3000));
    try {
      const res = await fetch(`/dp/${asin}`, { credentials: "include" });
      const text = await res.text();
      if (/validateCaptcha|enter the characters you see below|click the button below to continue shopping/i.test(res.url + text.slice(0, 30000))) {
        out[asin] = { error: "Amazon showed a check page" }; break;
      }
      out[asin] = finderReadDetails(new DOMParser().parseFromString(text, "text/html"));
    } catch (e) { out[asin] = { error: String(e && e.message || e) }; }
  }
  return out;
}
