// Product Finder search runner. The extension injects finderRun() into an amazon.co.uk tab (main world),
// so Amazon sees the user's own Chrome: UK connection, their cookies, £ prices. Same rules as
// agent/amazon_search_runner.template.js (owner, 1-2 Dec 2026).
function finderRun(PRODUCTS, BRANDS, OPTS) {
  // (Kept inside each injected function: chrome.scripting sends only the function itself to the page.)
  // Reads a product page (Document): £ price, category breadcrumb and the large photo. Used by finderRun and by the
  // on-demand "Get price & category" button (finderDetails).
  // Lowest new offer in Amazon's "other buying options" panel (aodAjaxMain).
  function finderLowestOffer(doc) {
    const prices = [...doc.querySelectorAll("#aod-pinned-offer, #aod-offer")].map((o) => {
      const m = (o.textContent || "").replace(/\s+/g, " ").match(/£\s?([\d,]+\.\d{2})/);
      return m ? parseFloat(m[1].replace(/,/g, "")) : 0;
    }).filter((x) => x > 0).sort((a, b) => a - b);
    return prices.length ? `£${prices[0].toFixed(2)}` : "";
  }
  function finderReadDetails(doc) {
    const pounds = (t) => (t && t.includes("£") ? t.trim() : "");
    let price = "";
    for (const sel of ["#corePrice_feature_div .a-offscreen", "#corePriceDisplay_desktop_feature_div .a-offscreen",
      "#apex_desktop .a-price .a-offscreen", "#tabular-buybox .a-offscreen", "#price_inside_buybox"]) {
      const el = doc.querySelector(sel);
      price = pounds(el ? el.textContent : "");
      if (price) break;
    }
    const fromNew = ((doc.body && doc.body.textContent) || "").replace(/\s+/g, " ").match(/New \(\d+\) from\s*£\s?([\d,]+\.\d{2})/i);
    if (fromNew && (!price || parseFloat(fromNew[1].replace(/,/g, "")) < parseFloat(price.replace(/[^0-9.]/g, "")))) price = `£${fromNew[1]}`;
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
    // Who sells it (owner, 8 Dec 2026: private-label listings are skipped): brand on the page, the Buy Box seller and
    // how many new offers there are.
    const by = doc.querySelector("#bylineInfo");
    let brand = by ? by.textContent.replace(/\s+/g, " ").trim().replace(/^Visit the\s+/i, "").replace(/\s+Store$/i, "").replace(/^Brand:\s*/i, "").trim() : "";
    if (!brand) {
      const row = [...doc.querySelectorAll("#productOverview_feature_div tr, #poExpander tr")].find((tr) => /^\s*Brand\s*$/i.test((tr.querySelector("td, th") || {}).textContent || ""));
      if (row) brand = ((row.querySelectorAll("td")[1] || {}).textContent || "").replace(/\s+/g, " ").trim();
    }
    const soldEl = doc.querySelector("#sellerProfileTriggerId") || doc.querySelector('[offer-display-feature-name="desktop-merchant-info"] .offer-display-feature-text-message')
      || doc.querySelector("#merchantInfo") || doc.querySelector("#merchant-info");
    const soldBy = soldEl ? soldEl.textContent.replace(/\s+/g, " ").trim().replace(/^(Sold|Dispatched) by\s*/i, "").replace(/\s+and (Fulfilled|Dispatched) by.*$/i, "").replace(/\.$/, "").slice(0, 80) : "";
    const pageText = ((doc.body && doc.body.textContent) || "").replace(/\s+/g, " ");
    const nOffers = pageText.match(/New \((\d+)\) from/i) || pageText.match(/Other sellers on Amazon\s*\(?(\d+)/i) || pageText.match(/(\d+)\s+(?:new\s+)?offers? from/i);
    const offers = nOffers ? +nOffers[1] : soldBy ? 1 : 0;
    // Size and number of items from the product details (owner, 11 Dec 2026: a title without its size, e.g. "LOreal Men
    // Expert Roll-On Magnesium Defence", is checked on its product page): "Volume: 50 Millilitres", "Number of items: 6"
    const facts = [];
    for (const tr of doc.querySelectorAll("#productOverview_feature_div tr, #poExpander tr, #productDetails_techSpec_section_1 tr, #productDetails_detailBullets_sections1 tr, #technicalSpecifications_section_1 tr"))
      facts.push([(tr.querySelector("th, td") || {}).textContent || "", ((tr.querySelectorAll("td")[tr.querySelector("th") ? 0 : 1]) || {}).textContent || ""]);
    for (const li of doc.querySelectorAll("#detailBullets_feature_div li")) {
      const b = li.querySelector(".a-text-bold");
      if (b) facts.push([b.textContent || "", (li.textContent || "").replace(b.textContent || "", "")]);
    }
    const unitWord = (t) => t.replace(/\b(millilit(?:re|er)s?)\b/gi, "ml").replace(/\b(centilit(?:re|er)s?)\b/gi, "cl").replace(/\b(lit(?:re|er)s?)\b/gi, "l")
      .replace(/\b(grams?|grammes?)\b/gi, "g").replace(/\b(kilograms?|kilos?)\b/gi, "kg").replace(/\b(fluid ounces?|fl oz|ounces?)\b/gi, "oz");
    const sizeParts = [];
    let units = 0;
    for (const [label0, value0] of facts) {
      const label = label0.replace(/[\s:\u200e\u200f]+/g, " ").trim().toLowerCase(), value = value0.replace(/[\s\u200e\u200f]+/g, " ").trim();
      if (!value) continue;
      if (/^(volume|item volume|capacity|size|net quantity|units|net content|liquid volume)$/.test(label) && /\d/.test(value) && sizeParts.length < 4) sizeParts.push(`${label0.trim().replace(/[:\s\u200e\u200f]+$/, "")}: ${unitWord(value)}`);
      if (/^(number of items|item package quantity|unit count|number of pieces)$/.test(label)) { const n = parseInt(value, 10); if (n > 0 && !/ml|g\b|litre|gram/i.test(value)) units = Math.max(units, n); }
    }
    // "About this item" bullets (owner, 15 Dec 2026: the pack count is sometimes only there, e.g. "Contains 6 x 500ml bottles")
    const bullets = [...new Set([...doc.querySelectorAll("#feature-bullets li, #featurebullets_feature_div li")]
      .map((li) => li.textContent.replace(/\s+/g, " ").trim()).filter((x) => x && !/^see more/i.test(x)))].slice(0, 6).join(" | ").slice(0, 600);
    // Amazon's sales label is on the product page too, also when the search page left it out (owner, 29 Dec 2026)
    const soldEl2 = doc.querySelector("#social-proofing-faceout-title-tk_bought, #socialProofingAsinFaceout_feature_div") || doc.querySelector("#centerCol") || doc.querySelector("#ppd");
    const soldText = soldEl2 ? soldEl2.textContent.replace(/\s+/g, " ").match(/(\d[\d,.]*\s*[KkMm]?\+?)\s*bought in (?:the )?past (month|week)/i) : null;
    const bought = soldText ? `${soldText[1].replace(/\s/g, "")} bought in past ${soldText[2].toLowerCase()}` : "";
    return { bought, price, category, breadcrumb, image, brand: brand.slice(0, 80), soldBy, offers, sellerChecked: true, sizeText: sizeParts.join(" · ").slice(0, 200), units, bullets };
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
  // A pause that ends early on Stop (checked every 0.5 s), so Stop never waits out a long pause
  const sleep = (ms) => new Promise((r) => {
    const end = Date.now() + ms;
    const tick = () => { F.beat = Date.now(); if (F.stop || Date.now() >= end) r(); else setTimeout(tick, Math.min(500, end - Date.now())); };
    tick();
  });
  // fetch that gives up after `ms` (owner, 11 Dec 2026: a request that never answers - Wi-Fi drop, sleep - left the
  // search waiting for ever)
  async function fetchT(path, init = {}, ms = 30000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(new Error(`no answer from Amazon in ${ms / 1000} s`)), ms);
    try {
      const res = await fetch(path, { credentials: "include", ...init, signal: ctl.signal });
      const text = await res.text();
      return { res, text };
    } finally { clearTimeout(t); }
  }
  class Blocked extends Error {}
  // Stop takes effect before the next Amazon request, not only between products (owner, 3 Dec 2026: Stop "was still
  // working" because one product can take several minutes of result pages).
  class Stopped extends Error {}

  // What the search is doing right now, shown on the FinderApp page (owner, 7 Dec 2026): F.activity is the step,
  // F.waitUntil (ms) the end of a pause, so the page can count the seconds down.
  const say = (text, waitMs = 0) => { F.activity = text; F.waitUntil = waitMs ? Date.now() + waitMs : 0; F.beat = Date.now(); };
  function describe(path) {
    const u = new URL(path, location.origin);
    if (u.pathname === "/s") { const k = u.searchParams.get("k") || ""; return k === "test" ? "Checking the UK delivery address" : `Reading Amazon results page ${u.searchParams.get("page") || 1} for "${k}"`; }
    if (u.pathname.startsWith("/dp/")) return `Reading the product page of ${u.pathname.slice(4)} (price, category, photo)`;
    if (u.pathname.includes("aodAjax")) return "Reading other buying options for a price";
    return "Reading an Amazon page";
  }

  async function get(path) {
    if (F.stop) throw new Stopped("stopped");
    const what = describe(path);
    const wait = GAP_MS - (Date.now() - last);
    if (wait > 0) { say(`Waiting between Amazon requests (${Math.ceil(wait / 1000)} s), next: ${what}`, wait); await sleep(wait); }
    last = Date.now();
    F.requests++;
    let res, text;
    // Network drop or no answer (not an Amazon check page): keep trying for up to about 15 minutes, so a short
    // internet outage or the computer waking from sleep does not end the search (owner, 11 Dec 2026).
    const WAITS = [10, 20, 30, 60, 60, 120, 120, 180, 180, 180];
    for (let attempt = 0; ; attempt++) {
      say(what);
      try { ({ res, text } = await fetchT(path)); break; }
      catch (e) {
        if (F.stop) throw new Stopped("stopped");
        if (attempt >= WAITS.length) throw new Error(`Amazon could not be reached for 15 minutes (${String(e && e.message || e)})`);
        F.retries = (F.retries || 0) + 1;
        F.lastNetError = String(e && e.message || e);
        const ms = WAITS[attempt] * 1000;
        say(`${navigator.onLine ? "Amazon did not answer" : "Internet connection lost"}: trying again (${attempt + 1} of ${WAITS.length})`, ms);
        await sleep(ms);
      }
    }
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
  const COUNT_WORDS = "pk|pack|packs|pcs|pieces|count|ct|rolls?|tablets?|tabs|wipes|sheets?|sht|scourers?|sponges?|bags?|pods|capsules?|caps|pads?|cloths?|bars?|sachets?|satchets?|sacs?|pairs?|liners?|towels?|refills?";

  // "6 × 185 ml", "6✕185ml", "6X185" all mean 6 of 185 ml (owner, 12 Dec 2026: the × sign was not read, so a 6-pack
  // was costed as one item). Every multiplication sign is read as "x".
  const xs = (title) => String(title || "").replace(/\s*[×✕✖⨯]\s*/g, " x ");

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
    const t = xs(title).toLowerCase();
    if (sz.kind === "count") {
      const n = sz.value;
      if (new RegExp(`(^|[^0-9.])${n}\\s*(x\\b|-?\\s*(${COUNT_WORDS})\\b)|pack of ${n}\\b|\\b${n}'s\\b|\\(${n}\\)`).test(t)) return true;
      // "6 x 3 Vac Sacs" for a 3pk: 6 of the supplier's units (owner, 14 Dec 2026)
      const nm = t.match(/(\d+)\s*x\s*(\d+)(?![\d.,])(?!\s*(?:cm|mm|m|in|inch|inches|"|ml|cl|l|ltr|litres?|g|kg|oz)\b)/);
      if (nm && +nm[2] === n) return true;
      // "3 x Zipper Bags (45 Bags)" for 15's: 3 of the supplier's units (owner, 14 Dec 2026)
      const tot = t.match(new RegExp(`(\\d+)\\s*(?:${COUNT_WORDS.replace(/pk\|pack\|packs\|/, "")})\\b`));
      return !!tot && +tot[1] > n && +tot[1] % n === 0 && packCount(title) * n === +tot[1];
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
  // Plural or singular both count: "scourers" matches "scourer", "sponges" matches "sponge".
  const stem = (w) => (w.length > 4 ? w.replace(/(es|s)$/, "") : w);
  function titleHit(words, candidateTitle) {
    const wanted = (words.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !GENERIC.has(w));
    if (!wanted.length) return 1;
    const c = compact(candidateTitle);
    return Math.round((wanted.filter((w) => c.includes(stem(w))).length / wanted.length) * 1000) / 1000;
  }
  // Brand + size alone is not enough (owner, 3 Dec 2026: SUPERBRIGHT SPONGE SCOURERS 6pk matched a "Super-Bright"
  // 6-pack LED torch, INSETTE WINDOW & GLASS CLEANER 500ml matched an Insette shower mousse, both at 0% title words).
  // A listing must also contain at least ONE of the supplier's product keywords (owner, 3 Dec 10:58: similar listings
  // are wanted, the person checks them by eye; requiring half the words + a variant word (09:06 build) was too strict).
  // Listings with more keywords are listed first.
  const MIN_TITLE_HIT = 0.0001;
  // Amazon often writes the brand differently ("Super Bright" for SUPERBRIGHT). The spelling seen on Amazon is
  // learned from the results and searched as well, because Amazon's search does not treat the two as the same.
  function brandSpellings(brand, title) {
    const toks = (title || "").split(/\s+/).slice(0, 6), want = compact(brand), out = [];
    for (let i = 0; i < toks.length; i++) {
      for (let j = i + 1; j <= Math.min(toks.length, i + 3); j++) {
        const t = toks.slice(i, j).join(" ").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
        if (compact(t) === want) out.push(t);
      }
    }
    return out;
  }
  // Pieces of the supplier product in one listing. For a count size ("6pk") "Pack of 6" is the content of ONE
  // supplier piece, not 6 pieces; "36 Scourers (6 per Pack)" is 6 pieces; "6 Hand-Grip ..., Pack of 15" is 15.
  function piecesFor(title, sz) {
    const t = xs(title).toLowerCase();
    if (sz.kind === "count") {
      const n = sz.value;
      const per = t.match(/(\d+)\s*(?:[a-z-]+\s+){0,3}\(?\s*(\d+)\s*per\s*pack/);
      if (per && +per[2] === n && +per[1] > n && +per[1] % n === 0) return +per[1] / n;
      // "3 x 3 Vac Sacs" for a 3pk: 3 packs of the supplier's 3 = 3 units (owner, 14 Dec 2026; was read as 1 because
      // the first 3 equals the supplier's count)
      const nm = t.match(/(\d+)\s*x\s*(\d+)(?![\d.,])(?!\s*(?:cm|mm|m|in|inch|inches|"|ml|cl|l|ltr|litres?|g|kg|oz)\b)/);
      if (nm && +nm[2] === n) return +nm[1];
      const m = packCount(title);
      if (m > 1) return m === n ? 1 : m;
      // "(45 Bags)" for 15 bags a unit = 3 units (owner, 14 Dec 2026)
      const tot = t.match(new RegExp(`(\\d+)\\s*(?:${COUNT_WORDS.replace(/pk\|pack\|packs\|/, "")})\\b`));
      if (tot && +tot[1] > n && +tot[1] % n === 0) return +tot[1] / n;
      return 1;
    }
    return packCount(title);
  }
  function countSizeLoose(sz, title, hit) {
    // "Super Bright 6 Hand-Grip Sponge Scourers, Pack of 15": the count stands alone next to the product words.
    if (sz.kind !== "count" || hit < 0.5) return false;
    const n = sz.value, t = (title || "").toLowerCase();
    return new RegExp(`(^|[^0-9.£])${n}\\s*(per\\s*pack|[a-z-]+\\s+(${COUNT_WORDS})\\b|(${COUNT_WORDS})\\b|\\s+[a-z-]+-[a-z]+)`).test(t) || new RegExp(`\\(?${n}\\s*per\\s*pack`).test(t);
  }
  // The brand must be among the first 5 words of the Amazon title (where Amazon puts it), written as one word or
  // several ("Superbright" = "Super Bright"). A brand word late in the title ("... Super Bright LED") does not count.
  // On whole words (owner, 9 Dec 2026: "Luxury Italian ... Soap" is not LUX); words written together still count.
  function brandMatches(brand, title) {
    const want = compact(brand);
    const ws = (title || "").replace(/['’]s\b/gi, "").split(/\s+/).slice(0, 6).map(compact).filter(Boolean);
    for (let i = 0; i < ws.length; i++) {
      let acc = "";
      for (let j = i; j < Math.min(ws.length, i + 4); j++) { acc += ws[j]; if (acc === want) return true; if (acc.length >= want.length) break; }
    }
    return false;
  }
  // "30 x 20cm" (owner, 14 Dec 2026): usually 30 pieces of 20 cm. Read as a measurement instead when it has three sides
  // ("30 x 20 x 10 cm"), follows a size word ("Size: 50 x 70 cm", "Dimensions", "approx"), or both sides are 40 cm or
  // more (a 50 x 70 cm tea towel, a 70 x 140 cm bath towel), or the first number is 50+ with a similar second one
// ("200x150mm" bags). "100 x 20cm" cable ties and "100 x 4mm" screws stay counts.
  function lengthCount(t) {
    const re = /(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(cm|mm|m|in|inch|inches|")(?![a-z])/g;
    let m;
    while ((m = re.exec(t))) {
      const before = t.slice(Math.max(0, m.index - 25), m.index), after = t.slice(m.index + m[0].length, m.index + m[0].length + 8);
      if (/\d\s*x\s*$/.test(before) || /^\s*x\s*\d/.test(after)) continue; // three sides
      if (/(size|dimension|dimensions|measures?|measuring|approx\.?|approximately|w\s*x\s*h|l\s*x\s*w)\W*$/.test(before)) continue;
      const cm = { cm: 1, mm: 0.1, m: 100, in: 2.54, inch: 2.54, inches: 2.54, '"': 2.54 }[m[3]] || 1;
      const a = +m[1], b = +m[2];
      if (a * cm >= 40 && b * cm >= 40) continue;
    if (a >= 50 && b >= a * 0.5) continue; // "(200x150mm)": two sides of one thing, not 200 pieces
      if (!Number.isInteger(a) || a < 2) continue;
      return a;
    }
    return 0;
  }
  function packCount(title) {
    const t = xs(title).toLowerCase();
    // "30 x 20 cm" is a size, not 30 items
    const len = lengthCount(t);
    const m = t.match(/pack of (\d+)/) || t.match(/(\d+)\s*x\s*\d+(?:[.,]\d+)?(?!\s*(?:cm|mm|m|in|inch|inches|")\b)(?![\d.,])(?!\s*x\s*\d)/) || (len ? [String(len), String(len)] : null) || t.match(/\d+(?:\.\d+)?\s*(?:ml|g|l|kg)\s*x\s*(\d+)/) ||
      t.match(/(\d+)\s*-?\s*pack\b/) || t.match(/(?:^|[^\d.,])(\d+)\s*x\s+[a-z]/) || t.match(/\bx\s*(\d+)\b(?!\s*(?:cm|mm|m|in|inch|inches)\b)(?!\s*x\s*\d)/);
    return m ? +m[1] : 1;
  }
  const pounds = (s) => (s && s.includes("£") ? s.trim() : "");
  const num = (s) => parseFloat(String(s || "").replace(/[^0-9.]/g, "")) || 0;
  const lowestOf = (...prices) => prices.filter((x) => num(x) > 0).sort((a, b) => num(a) - num(b))[0] || "";

  // ---------- Amazon pages ----------
  // Amazon's own brands are private label: never listed (owner, 8 Dec 2026).
  const AMAZON_BRAND = /\b(amazon\s*basics|amazonbasics|amazon\s+brand|by\s+amazon|amazon\s+essentials|amazon\s+elements|amazon\s+aware|solimo|presto!|mama\s+bear|happy\s+belly|wickedly\s+prime|pinzon)\b/i;
  function readCards(doc) {
    const out = [];
    for (const el of doc.querySelectorAll('[data-component-type="s-search-result"][data-asin]')) {
      const asin = el.getAttribute("data-asin");
      if (!/^[A-Z0-9]{10}$/.test(asin || "")) continue;
      if (AMAZON_BRAND.test((el.querySelector("h2") || {}).textContent || "")) continue;
      // Many cards have two headings: the brand ("Cushelle") and the product line. Read them all, not just the first.
      const heads = [...el.querySelectorAll("h2")].map((h) => (h.getAttribute("aria-label") || h.textContent || "").trim()).filter(Boolean);
      const title = [...new Set(heads)].join(" ").replace(/^Sponsored Ad - /, "").replace(/\s+/g, " ").trim();
      const priceEl = el.querySelector(".a-price:not(.a-text-price) .a-offscreen");
      // Selling price = the LOWEST NEW OFFER, as sellerassistant.app and Seller Central's calculator use (owner, 3 Dec
      // 2026: Buy Box £14.49 vs lowest new offer £13.99 made a 28p difference). The card shows it as
      // "More buying choices £13.99 (2 new offers)".
      const more = el.textContent.replace(/\s+/g, " ").match(/More buying choices\s*£\s?([\d,]+\.\d{2})/i);
      const img = el.querySelector("img.s-image");
      // Amazon's own sales label on the card ("100+ bought in past month"), free sales signal (owner, 8 Dec 2026).
      const sold = el.textContent.replace(/\s+/g, " ").match(/(\d[\d,.]*\s*[KkMm]?\+?)\s*bought in (?:the )?past (month|week)/i);
      out.push({ bought: sold ? `${sold[1].replace(/\s/g, "")} bought in past ${sold[2].toLowerCase()}` : "", asin, title, url: `https://www.amazon.co.uk/dp/${asin}`, image: img ? img.getAttribute("src") : "",
        buyBox: pounds(priceEl ? priceEl.textContent : ""), lowestNew: more ? `£${more[1]}` : "",
        price: lowestOf(pounds(priceEl ? priceEl.textContent : ""), more ? `£${more[1]}` : ""), sponsored: /sponsored/i.test(el.textContent.slice(0, 200)) });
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

  // A title that names no size of the supplier's kind (volume, weight or count)
  function hasSizeInfo(sz, title) {
    const t = xs(title).toLowerCase();
    if (sz.kind === "unchecked") return true;
    if (sz.kind === "count") return new RegExp(`\\d+\\s*(x\\b|-?\\s*(${COUNT_WORDS})\\b)|pack of \\d+|\\(\\d+\\)`).test(t);
    return /\d+(?:[.,]\d+)?\s*(ml|cl|ltr|litre|liter|l|kg|g|oz)\b/.test(t);
  }
  const pageMemo = new Map(); // product pages read in this run, by ASIN
  // "N x M cm/mm/in": a count of pieces or two sides of one thing
  const LENGTH_PAIR = /\d\s*x\s*\d+(?:[.,]\d+)?\s*(?:cm|mm|m|in|inch|inches|")(?![a-z])/;
  // Items on the product page in the supplier's units: 30 items for a "30's" supplier = 1; 45 for "15's" = 3
  function unitsFor(items, sz) {
    if (sz.kind !== "count") return items;
    const n = sz.value;
    if (items === n) return 1;
    return items > n && items % n === 0 ? items / n : items;
  }
  // Product page: £ price, category (breadcrumb, for the referral fee) and the large photo.
  async function productDetails(asin) {
    if (pageMemo.has(asin)) return pageMemo.get(asin);
    const d = await productDetailsRead(asin);
    pageMemo.set(asin, d);
    return d;
  }
  async function productDetailsRead(asin) {
    const doc = await get(`/dp/${asin}`);
    const d = finderReadDetails(doc);
    if (!d.price) {
      // No price on the product page: Amazon's "other buying options" list (lowest new offer).
      const aod = await get(`/gp/product/ajax/aodAjaxMain/ref=aod_page_1?asin=${asin}&pc=dp&isonlyrenderofferlist=false&pageno=1`);
      d.price = finderLowestOffer(aod);
      if (d.price) d.priceFrom = "other buying options";
    }
    return d;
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
    const found = new Map(), seenQ = new Set(), learned = new Set();
    // "Same product, other sizes" (owner, 7 Dec 2026): right brand and at least half the supplier's title words, but
    // another count or size (Spontex Washups 4 count vs the supplier's 3pk). Kept apart from the matches; no profit.
    const others = new Map();
    for (const [stage, q0] of options) {
      const query = q0.replace(/\s+/g, " ").trim().slice(0, 220);
      if (seenQ.has(query.toLowerCase())) continue;
      seenQ.add(query.toLowerCase());
      const r = await readQuery(query);
      let kept = 0, close = 0;
      for (const c of r.cards) {
        if (!brandMatches(brand, c.title)) continue;
        for (const alt of brandSpellings(brand, c.title)) {
          if (alt.toLowerCase() === brand.toLowerCase() || learned.has(alt.toLowerCase())) continue;
          learned.add(alt.toLowerCase());
          options.push([`brand as on Amazon ("${alt}")+title+size`, `${alt} ${words} ${qsize}`], [`brand as on Amazon ("${alt}")+size`, `${alt} ${qsize}`]);
        }
        c.titleHit = titleHit(words, c.title);
        if (c.titleHit < MIN_TITLE_HIT) continue;
        if (!sizeMatches(sz, c.title) && !countSizeLoose(sz, c.title, c.titleHit)) {
          if (c.titleHit >= 0.5 && !others.has(c.asin)) others.set(c.asin, { asin: c.asin, title: c.title.slice(0, 200), url: c.url, image: c.image, price: c.price, titleHit: c.titleHit, bought: c.bought });
          continue;
        }
        kept++;
        if (c.titleHit >= CLOSE) close++;
        if (!found.has(c.asin)) found.set(c.asin, { ...c, searchedBy: stage, packCount: piecesFor(c.title, sz), priceSource: c.price ? (c.lowestNew && num(c.lowestNew) <= num(c.buyBox || "999999") ? "lowest new offer (search page)" : "search page") : "" });
      }
      out.searches.push({ stage, query, pages: r.pages, amazonNoResults: r.amazonNoResults, listings: r.cards.length, brandAndSizeMatches: kept, closeTitleMatches: close });
      if ([...found.values()].some((c) => c.titleHit >= CLOSE)) break;
    }
    // "Other sizes" on every product (owner, 7 Dec 2026): every search above names the supplier's size, so Amazon
    // rarely shows the other counts and sizes. One more search without the size (first page only) fills that list.
    const anySize = `${brand} ${words}`.replace(/\s+/g, " ").trim().slice(0, 220);
    if (words && !seenQ.has(anySize.toLowerCase())) {
      seenQ.add(anySize.toLowerCase());
      say("Searching Amazon without the size for other sizes");
      const r = await readQuery(anySize, 1);
      let kept = 0, close = 0;
      for (const c of r.cards) {
        if (!brandMatches(brand, c.title)) continue;
        c.titleHit = titleHit(words, c.title);
        if (c.titleHit < MIN_TITLE_HIT) continue;
        if (!sizeMatches(sz, c.title) && !countSizeLoose(sz, c.title, c.titleHit)) {
          if (c.titleHit >= 0.5 && !others.has(c.asin)) others.set(c.asin, { asin: c.asin, title: c.title.slice(0, 200), url: c.url, image: c.image, price: c.price, titleHit: c.titleHit, bought: c.bought });
          continue;
        }
        kept++;
        if (c.titleHit >= CLOSE) close++;
        if (!found.has(c.asin)) found.set(c.asin, { ...c, searchedBy: "brand+title (any size)", packCount: piecesFor(c.title, sz), priceSource: c.price ? (c.lowestNew && num(c.lowestNew) <= num(c.buyBox || "999999") ? "lowest new offer (search page)" : "search page") : "" });
      }
      out.searches.push({ stage: "brand+title (any size, for other sizes)", query: anySize, pages: r.pages, amazonNoResults: r.amazonNoResults, listings: r.cards.length, brandAndSizeMatches: kept, closeTitleMatches: close });
    }
    // Close listings whose title gives no size (owner, 11 Dec 2026): right brand, most of the title words, but the size
    // is not in the title. Their product page is read (at most 5 per product) and they count as matches when its
    // details show the supplier's size.
    let sizeReads = 0;
    for (const o of [...others.values()].sort((a, b) => b.titleHit - a.titleHit)) {
      if (o.titleHit < CLOSE || hasSizeInfo(sz, o.title) || found.has(o.asin) || sizeReads >= 5) continue;
      sizeReads++;
      say(`Reading the product page of ${o.asin}: its title has no size`);
      const d = await productDetails(o.asin);
      o.pageSize = d.sizeText || "no size on the product page";
      if (d.units) o.pageUnits = unitsFor(d.units, sz);
      if (!o.price && d.price) o.price = d.price;
      if (!d.sizeText || !sizeMatches(sz, d.sizeText)) continue;
      found.set(o.asin, { ...o, searchedBy: "product page size", sizeFrom: `product page: ${d.sizeText}`,
        packCount: d.units > 1 ? d.units : piecesFor(o.title, sz), price: o.price, priceSource: o.price ? (d.priceFrom || "product page") : "",
        category: d.category, categorySource: d.category ? (d.category === d.breadcrumb ? "product page breadcrumb" : "Best Sellers Rank") : "",
        imageLarge: d.image, brandOnPage: d.brand, soldBy: d.soldBy, offers: d.offers, sellerChecked: !!d.sellerChecked });
    }
    const list = [...found.values()];
    list.sort((a, b) => b.titleHit - a.titleHit || (a.sponsored - b.sponsored));
    // "30 x 20cm", "(200x150mm)": count or measurement? The product page's "Number of items" decides (owner, 14 Dec
    // 2026), for at most 4 such listings per product.
    let countReads = 0;
    for (const c of list) {
      if (!LENGTH_PAIR.test(xs(c.title).toLowerCase()) || countReads >= 4) continue;
      countReads++;
      say(`Reading the product page of ${c.asin} for its number of items`);
      const d = await productDetails(c.asin);
      if (!d.units) continue;
      c.packCount = unitsFor(d.units, sz);
      c.countFrom = `product page: ${d.units} item${d.units === 1 ? "" : "s"}`;
    }
    // Product page for the closest match (category for the fee, large photo) and for every listing without a £ price.
    // Product pages: the closest match (category, big photo) and at most 4 more listings without a price; the rest keep
    // their "Get price" button (owner, 3 Dec: one product with 30+ unpriced listings took minutes before any result).
    // Close matches without a price are always read (up to 8): the price decides (owner, 11 Dec 2026)
    let unpricedRead = 0, closeRead = 0;
    for (const [i, c] of list.entries()) {
      if (i > 0 && c.price) continue;
      if (i > 0 && (c.titleHit >= CLOSE ? ++closeRead > 8 : ++unpricedRead > 4)) continue;
      const d = await productDetails(c.asin);
      if (!c.price) { c.price = d.price; c.priceSource = d.price ? (d.priceFrom || "product page") : "no £ price on the product page or other buying options"; }
      if (d.category) { c.category = d.category; c.categorySource = d.category === d.breadcrumb ? "product page breadcrumb" : "Best Sellers Rank"; c.breadcrumb = d.breadcrumb; }
      if (d.image) c.imageLarge = d.image;
      if (!c.bought && d.bought) c.bought = d.bought;
      if (d.sellerChecked) { c.brandOnPage = d.brand; c.soldBy = d.soldBy; c.offers = d.offers; c.sellerChecked = true; }
    }
    // Listings of one product share its category: the closest match's category is used for the others.
    const cat = (list.find((c) => c.category) || {}).category || "";
    for (const c of list) if (!c.category && cat) { c.category = cat; c.categorySource = "closest match"; }
    out.candidates = list;
    out.otherSizes = [...others.values()].filter((o) => !found.has(o.asin)).sort((a, b) => b.titleHit - a.titleHit).slice(0, 30);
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
    const { text: t } = await fetchT("/portal-migration/hz/glow/get-rendered-address-selections?deviceType=desktop&pageType=Search&actionSource=glow");
    const m = t.match(/anti-csrftoken-a2z[^>]*content="([^"]+)"/) || t.match(/anti-csrftoken-a2z"\s*:\s*"([^"]+)"/);
    if (!m) { F.deliver = `${deliver} (UK address could not be set)`; return; }
    const body = new URLSearchParams({ locationType: "LOCATION_INPUT", zipCode: OPTS.postcode, storeContext: "generic", deviceType: "web",
      pageType: "Search", actionSource: "glow", almBrandId: "undefined" });
    await fetchT("/portal-migration/hz/glow/address-change?actionSource=glow", { method: "POST",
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
        F.currentRow = p.row;
        F.results.push(await searchProduct(p));
        F.done++;
      }
      if (F.state !== "stopped") F.state = "done";
    } catch (e) {
      F.state = e instanceof Stopped ? "stopped" : e instanceof Blocked ? "blocked" : "error";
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
  // Lowest new offer in Amazon's "other buying options" panel (aodAjaxMain).
  function finderLowestOffer(doc) {
    const prices = [...doc.querySelectorAll("#aod-pinned-offer, #aod-offer")].map((o) => {
      const m = (o.textContent || "").replace(/\s+/g, " ").match(/£\s?([\d,]+\.\d{2})/);
      return m ? parseFloat(m[1].replace(/,/g, "")) : 0;
    }).filter((x) => x > 0).sort((a, b) => a - b);
    return prices.length ? `£${prices[0].toFixed(2)}` : "";
  }
  function finderReadDetails(doc) {
    const pounds = (t) => (t && t.includes("£") ? t.trim() : "");
    let price = "";
    for (const sel of ["#corePrice_feature_div .a-offscreen", "#corePriceDisplay_desktop_feature_div .a-offscreen",
      "#apex_desktop .a-price .a-offscreen", "#tabular-buybox .a-offscreen", "#price_inside_buybox"]) {
      const el = doc.querySelector(sel);
      price = pounds(el ? el.textContent : "");
      if (price) break;
    }
    const fromNew = ((doc.body && doc.body.textContent) || "").replace(/\s+/g, " ").match(/New \(\d+\) from\s*£\s?([\d,]+\.\d{2})/i);
    if (fromNew && (!price || parseFloat(fromNew[1].replace(/,/g, "")) < parseFloat(price.replace(/[^0-9.]/g, "")))) price = `£${fromNew[1]}`;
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
    // Who sells it (owner, 8 Dec 2026: private-label listings are skipped): brand on the page, the Buy Box seller and
    // how many new offers there are.
    const by = doc.querySelector("#bylineInfo");
    let brand = by ? by.textContent.replace(/\s+/g, " ").trim().replace(/^Visit the\s+/i, "").replace(/\s+Store$/i, "").replace(/^Brand:\s*/i, "").trim() : "";
    if (!brand) {
      const row = [...doc.querySelectorAll("#productOverview_feature_div tr, #poExpander tr")].find((tr) => /^\s*Brand\s*$/i.test((tr.querySelector("td, th") || {}).textContent || ""));
      if (row) brand = ((row.querySelectorAll("td")[1] || {}).textContent || "").replace(/\s+/g, " ").trim();
    }
    const soldEl = doc.querySelector("#sellerProfileTriggerId") || doc.querySelector('[offer-display-feature-name="desktop-merchant-info"] .offer-display-feature-text-message')
      || doc.querySelector("#merchantInfo") || doc.querySelector("#merchant-info");
    const soldBy = soldEl ? soldEl.textContent.replace(/\s+/g, " ").trim().replace(/^(Sold|Dispatched) by\s*/i, "").replace(/\s+and (Fulfilled|Dispatched) by.*$/i, "").replace(/\.$/, "").slice(0, 80) : "";
    const pageText = ((doc.body && doc.body.textContent) || "").replace(/\s+/g, " ");
    const nOffers = pageText.match(/New \((\d+)\) from/i) || pageText.match(/Other sellers on Amazon\s*\(?(\d+)/i) || pageText.match(/(\d+)\s+(?:new\s+)?offers? from/i);
    const offers = nOffers ? +nOffers[1] : soldBy ? 1 : 0;
    // Size and number of items from the product details (owner, 11 Dec 2026: a title without its size, e.g. "LOreal Men
    // Expert Roll-On Magnesium Defence", is checked on its product page): "Volume: 50 Millilitres", "Number of items: 6"
    const facts = [];
    for (const tr of doc.querySelectorAll("#productOverview_feature_div tr, #poExpander tr, #productDetails_techSpec_section_1 tr, #productDetails_detailBullets_sections1 tr, #technicalSpecifications_section_1 tr"))
      facts.push([(tr.querySelector("th, td") || {}).textContent || "", ((tr.querySelectorAll("td")[tr.querySelector("th") ? 0 : 1]) || {}).textContent || ""]);
    for (const li of doc.querySelectorAll("#detailBullets_feature_div li")) {
      const b = li.querySelector(".a-text-bold");
      if (b) facts.push([b.textContent || "", (li.textContent || "").replace(b.textContent || "", "")]);
    }
    const unitWord = (t) => t.replace(/\b(millilit(?:re|er)s?)\b/gi, "ml").replace(/\b(centilit(?:re|er)s?)\b/gi, "cl").replace(/\b(lit(?:re|er)s?)\b/gi, "l")
      .replace(/\b(grams?|grammes?)\b/gi, "g").replace(/\b(kilograms?|kilos?)\b/gi, "kg").replace(/\b(fluid ounces?|fl oz|ounces?)\b/gi, "oz");
    const sizeParts = [];
    let units = 0;
    for (const [label0, value0] of facts) {
      const label = label0.replace(/[\s:\u200e\u200f]+/g, " ").trim().toLowerCase(), value = value0.replace(/[\s\u200e\u200f]+/g, " ").trim();
      if (!value) continue;
      if (/^(volume|item volume|capacity|size|net quantity|units|net content|liquid volume)$/.test(label) && /\d/.test(value) && sizeParts.length < 4) sizeParts.push(`${label0.trim().replace(/[:\s\u200e\u200f]+$/, "")}: ${unitWord(value)}`);
      if (/^(number of items|item package quantity|unit count|number of pieces)$/.test(label)) { const n = parseInt(value, 10); if (n > 0 && !/ml|g\b|litre|gram/i.test(value)) units = Math.max(units, n); }
    }
    // "About this item" bullets (owner, 15 Dec 2026: the pack count is sometimes only there, e.g. "Contains 6 x 500ml bottles")
    const bullets = [...new Set([...doc.querySelectorAll("#feature-bullets li, #featurebullets_feature_div li")]
      .map((li) => li.textContent.replace(/\s+/g, " ").trim()).filter((x) => x && !/^see more/i.test(x)))].slice(0, 6).join(" | ").slice(0, 600);
    // Amazon's sales label is on the product page too, also when the search page left it out (owner, 29 Dec 2026)
    const soldEl2 = doc.querySelector("#social-proofing-faceout-title-tk_bought, #socialProofingAsinFaceout_feature_div") || doc.querySelector("#centerCol") || doc.querySelector("#ppd");
    const soldText = soldEl2 ? soldEl2.textContent.replace(/\s+/g, " ").match(/(\d[\d,.]*\s*[KkMm]?\+?)\s*bought in (?:the )?past (month|week)/i) : null;
    const bought = soldText ? `${soldText[1].replace(/\s/g, "")} bought in past ${soldText[2].toLowerCase()}` : "";
    return { bought, price, category, breadcrumb, image, brand: brand.slice(0, 80), soldBy, offers, sellerChecked: true, sizeText: sizeParts.join(" · ").slice(0, 200), units, bullets };
  }
  const out = {};
  for (const [i, asin] of asins.entries()) {
    if (!/^[A-Z0-9]{10}$/.test(asin)) continue;
    if (i) await new Promise((r) => setTimeout(r, 3000));
    try {
      const res = await fetch(`/dp/${asin}`, { credentials: "include", signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      if (/validateCaptcha|enter the characters you see below|click the button below to continue shopping/i.test(res.url + text.slice(0, 30000))) {
        out[asin] = { error: "Amazon showed a check page" }; break;
      }
      out[asin] = finderReadDetails(new DOMParser().parseFromString(text, "text/html"));
      if (!out[asin].price) {
        await new Promise((r) => setTimeout(r, 3000));
        const aod = await fetch(`/gp/product/ajax/aodAjaxMain/ref=aod_page_1?asin=${asin}&pc=dp&isonlyrenderofferlist=false&pageno=1`, { credentials: "include", signal: AbortSignal.timeout(30000) });
        out[asin].price = finderLowestOffer(new DOMParser().parseFromString(await aod.text(), "text/html"));
        if (out[asin].price) out[asin].priceFrom = "other buying options";
      }
    } catch (e) { out[asin] = { error: String(e && e.message || e) }; }
  }
  return out;
}
