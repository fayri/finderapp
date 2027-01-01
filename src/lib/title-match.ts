import { kindConflict, specConflicts } from "@/lib/specs";
// Supplier title words vs an Amazon title (owner, 8 Dec 2026): every real word of the supplier's title should be in the
// Amazon listing, and a listing that names ANOTHER variant of the same brand (Foxy "Pure Soft" for the supplier's
// "Love the Bee", Zoflora "Country Garden" for "Lemon Zing") is a different product.
//
// - Dictionary words (lemon, toilet, scourer) must be in the listing. Plurals and -ise/-ize count as the same word.
// - Short forms that are not words (blsm, liq, persp, snowb) count when their letters appear, in order, in a word of
//   the listing that starts the same way (blossom, liquid, antiperspirant, snowberry).
// - Codes that match nothing (wsl, bpr, temu, FSC, CO:IT) are ignored.
// - Long made-up names (Pandamonium, Sledgehog, Waterlily) must match: they are the variant.
// - Another variant is learned from the supplier list itself: when the listing has every distinctive word of ANOTHER
//   product of the same brand (its words that are not in this title), it is that product (Foxy "Pure Soft").

export type TitleLabel = "all" | "missing" | "mixed" | "variant";

export interface TitleMatch {
  label: TitleLabel;
  important: string[]; // the words that decide a close match for this product (see importantWords)
  missingImportant: string[];
  giftSet: boolean; // a gift set / box / hamper while the supplier's product is not
  kind: string; // another kind of product or packing: "sachet / bag · yours is refill / plug-in" (lib/specs)
  specs: string[]; // specs that disagree: "3-ply · yours is 2-ply", "bio · yours is non-bio" (lib/specs)
  found: string[]; // supplier words seen in the Amazon title (lower case, as in the supplier title)
  hits: string[]; // the Amazon title words they matched (for highlighting)
  missing: string[];
  nameMissing: string[]; // of those, the words that give the product its own name (see nameWords): FLEECE NAVIDAD, LAVENDER
  numberMissing: string[]; // numbers of the product's name that the listing lacks: 123 (Oral-B 123), 3 scents (see nameNumbers)
  assorted: boolean; // the listing is a mix ("Assorted 2 x 350g") and yours is one of them
  use: string; // another use: "hand wash · yours is bath", or ""
  otherVariant: string[]; // words of the brand's other products found in the Amazon title
  // Another model (owner, 21 Dec 2026): the supplier's model name (TWISTER) is not in the listing and the listing names
  // its own (ZigZag, Max White) right after the brand: another product. yours = the missing words, theirs = the listing's.
  otherModel: { yours: string[]; theirs: string[] } | null;
}

let dictionary: Set<string> | null = null;
let loading: Promise<Set<string>> | null = null;

export function loadDictionary(): Promise<Set<string>> {
  if (dictionary) return Promise.resolve(dictionary);
  if (!loading) {
    loading = fetch("/english-words.txt")
      .then((r) => (r.ok ? r.text() : ""))
      .then((t) => (dictionary = new Set(t.split("\n").filter(Boolean))))
      .catch(() => (dictionary = new Set()));
  }
  return loading;
}
export const dictionaryReady = () => !!dictionary && dictionary.size > 0;

const SIZE_TOKEN = /\b\d+(?:[.,]\d+)?\s*(?:ml|cl|dl|l|ltr|g|kg|mg|oz|lbs?|mm|cm|m|mtrs?|ft|inch|in|mu|w|fill|pk|pack|pcs?|pc|ply|sht|shts|sheets?|'s|s|x\d+)\b|\bco:\w+|\bpm\s?\d+(?:\.\d+)?|[®^™]/gi;
const STOP = new Set(["the", "and", "for", "with", "pack", "of", "new", "in", "on", "to", "from", "by", "or", "per", "each", "orig"]);
// Codes the supplier adds that never appear on Amazon.
const CODES = new Set(["wsl", "bpr", "temu", "fsc", "sht", "ply", "pmp", "pm", "co", "rrp", "lit", "uk", "mega", "value", "bonus", "promo", "offer"]);  // pack labels too (MEGA VALUE)
// Everyday product words that say what the thing is, not which variant: never a sign of another variant.
const GENERIC = new Set([
  "toilet", "roll", "rolls", "bath", "wash", "body", "hand", "shower", "gel", "liquid", "spray", "cleaner", "cleaning", "multipack",
  "refill", "tissue", "tissues", "pads", "pad", "soap", "bar", "bars", "cream", "lotion", "shampoo", "conditioner",
  "deodorant", "antiperspirant", "wipes", "wipe", "cloth", "cloths", "sponge", "sponges", "scourer", "scourers",
  "powder", "tablets", "tabs", "capsules", "paper", "kitchen", "towel", "towels", "foam", "mousse", "air", "freshener",
  "room", "concentrated", "disinfectant", "antibacterial", "large", "small", "mini",
  "value", "family", "twin", "triple", "bundle", "set", "gift", "women", "womens", "men", "mens", "ladies", "kids",
  "plus", "care", "daily", "home", "household", "surface", "multi", "purpose", "fragrance", "scent", "scented",
  "bottle", "bottles", "tub", "jar", "box", "bag", "bags", "carton", "case", "count", "sheets", "limited", "edition",
  "collection", "range", "formula", "improved", "size", "travel", "pocket", "handy", "dish", "washing", "laundry",
  "pods", "dispenser", "trigger", "aerosol",
]);

// Words that describe, not name a model: never a model name on either side (owner, 21 Dec 2026)
const SOFT = new Set([
  "original", "classic", "new", "regular", "genuine", "official", "authentic", "premium", "quality", "best", "made", "india",
  "china", "england", "british", "imported", "version", "edition", "editions", "limited", "assorted", "various", "mixed",
  "colour", "colours", "color", "colors", "white", "black", "pink", "blue", "green", "red", "yellow", "purple", "orange",
  "grey", "gray", "silver", "gold", "clear", "soft", "medium", "hard", "firm", "extra", "full", "head", "only", "free",
  "fresh", "clean", "deep", "natural", "unisex", "adult", "adults", "item", "items", "unit", "units", "piece", "pieces",
  "single", "double", "brand", "packaging", "vary", "may", "pick", "choose", "any", "style", "design",
  "flushable", "biodegradable", "moist", "wet", "advanced", "eco", "plastic", "vegan", "gentle", "pro",
  // trade and material words (owner, 25 Dec 2026: BRASSO PROFESSIONAL POLISH is "Brasso Liquid Metal Polish")
  "professional", "prof", "trade", "catering", "commercial", "industrial", "heavy", "duty", "metal", "steel", "stainless",
  "glass", "wood", "wooden", "leather", "liquid", "solid", "concentrate", "concentrated",
]);
const lettersOnly = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const stemOf = (w: string) => (w.length > 4 ? w.replace(/(ies)$/, "y").replace(/(es|s)$/, "") : w);
const stems = new Map<string, string>(); // the same words come back in every title: each is worked out once
const stem = (w: string) => {
  let s = stems.get(w);
  if (s === undefined) { if (stems.size > 50000) stems.clear(); s = stemOf(w); stems.set(w, s); }
  return s;
};
const swapZ = (w: string) => (w.includes("iz") ? w.replace("iz", "is") : w.replace("is", "iz"));

function words(text: string): string[] {
  return ((text || "").replace(/\([^)]*\)/g, " ").replace(SIZE_TOKEN, " ").replace(/([a-z])-([a-z])/gi, "$1$2")
    .replace(/[-/:&,.+'’]/g, " ").toLowerCase().match(/[a-z]+/g) || []);
}

// A number in the name is part of the name (QA round on the live list, 31 Dec 2026): ORAL B 123 was BEST with "Oral-B 3D White", PERFECT
// SCENTS 3 SCENTS was GOOD with a "Perfect Scents Hanging Dehumidifier". Sizes, packs, prices, measurements and what is in brackets are no names.
const plainNumbers = (t: string) => t.replace(/\b(\d)\s?[-,&+]\s?(?=\d\b)/g, "$1"); // "1-2-3", "1,2,3" = 123
export function nameNumbers(supplierTitle: string, brand: string, amazonTitle: string): string[] {
  const left = plainNumbers((supplierTitle || "").replace(/\([^)]*\)/g, " ")).replace(/\d+(?:[.,]\d+)?\s*(?:mm|cm|m)?\s*[x\u00d7]\s*\d+(?:[.,]\d+)?\s*(?:mm|cm|m)?/gi, " ").replace(SIZE_TOKEN, " ")
    .replace(/[£$€]\s*\d+(?:[.,]\d+)?|\d+\s*%|\b\d+\s+(?:pads?|refills?|blades?|bags?|wipes?|rolls?|pieces?|tabs?|tablets?|capsules?|cloths?|bars?|washes)\b/gi, " "); // prices, "0%" and counts
  // "3x Perfect Scents Disinfectant", "(Pack of 3)" is a count, not the 3 of "3 SCENTS" (owner's product 558, 31 Dec 2026)
  const listing = plainNumbers(amazonTitle || "").replace(/\u00d7/g, "x"), scents = new Set([...listing.replace(/\bthree\b/gi, "3").replace(/\b3\s*volutions?\b/gi, "3 scents").matchAll(/(\d+)\s*-?\s*scents?\b/gi)].map((m) => m[1]));
  const names = listing.replace(/\b\d+\s*x\b|\bx\s*\d+\b|\bpacks?\s*(?:of\s*)?\(?\d+|\b\d+\s*-?\s*(?:packs?|pk)\b/gi, " ").replace(SIZE_TOKEN, " ");
  const theirs = new Set([...names.matchAll(/\d+(?:\.\d+)?/g)].map((m) => String(+m[0]))), own = new Set((brand || "").match(/\d+/g) ?? []);
  return [...left.matchAll(/(?<![\w.])(\d+(?:\.\d+)?)(?![\w.]*\d)(?!\w)(\s+scents?\b)?/gi)].filter((m) => !own.has(m[1]) && !(m[2] ? scents : theirs).has(m[2] ? m[1] : String(+m[1]))).map((m) => m[0].trim().toLowerCase());
}
const ASSORTED = /\b(?:assorted|assortment|variety|mixed\s+(?:scents?|fragrances?|pack|case|flavou?rs?))\b/i;

function inDictionary(w: string): boolean {
  const d = dictionary;
  if (!d || !d.size) return true; // no dictionary yet: treat every word as a real word
  return d.has(w) || d.has(stem(w)) || d.has(w.replace(/s$/, "")) || d.has(swapZ(w));
}

function isAbbreviationOf(short: string, word: string): boolean {
  if (word.length <= short.length || word[0] !== short[0] || word[1] !== short[1]) return false;
  let i = 0;
  for (const ch of word) if (ch === short[i]) i++;
  return i === short.length;
}

type Kind = "skip" | "word" | "name" | "short";
function kindOf(w: string, brand: Set<string>): Kind {
  if (w.length < 3 || STOP.has(w) || CODES.has(w) || brand.has(w)) return "skip";
  if (inDictionary(w)) return "word";
  return w.length >= 5 ? "name" : "short";
}

function findWord(w: string, kind: Kind, amazonWords: string[], amazonCompact: string): string | null {
  const s = stem(w);
  const direct = amazonWords.find((a) => a === w || stem(a) === s || (s.length >= 4 && a.startsWith(s)));
  if (direct) return direct;
  if (amazonCompact.includes(s) && s.length >= 4) return w; // written together on Amazon ("bodywash", "Panda-monium")
  if (kind === "word") {
    const alt = stem(swapZ(w));
    const z = amazonWords.find((a) => stem(a) === alt || a.startsWith(alt));
    if (z) return z;
  }
  if (kind === "short" || kind === "name") {
    const ab = amazonWords.find((a) => isAbbreviationOf(w, a));
    if (ab) return ab;
  }
  return null;
}

export type VariantIndex = Map<string, string[][]>;

// Words for the same thing (owner, 29 Dec 2026: BODYWASH is "Shower Gel" on Amazon). A word counts as found when both titles
// name the same thing in their own way.
const SAME_THING: RegExp[] = [
  /\bbody\s*-?\s*wash\b|\bshower\s*(?:gel|wash)?\b(?!\s*cream)/gi,
  /\bkitchen\s+(?:towels?|rolls?)\b/gi,
  /\b(?:tabs?|tablets?)\b/gi,
  /\b(?:deo|deodorants?|anti\s*-?\s*perspirants?|apa)\b/gi,
];
/** Supplier words said another way in the listing, with the listing's words for them */
function saidOtherwise(supplierTitle: string, amazonTitle: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const re of SAME_THING) {
    const mine = supplierTitle.match(re), theirs = amazonTitle.match(re);
    if (mine && theirs) for (const w of words(mine.join(" "))) out.set(w, words(theirs[0])[0] ?? w);
  }
  return out;
}
// What it is used for: a hand wash is not a bath soak of the same name. Only when both titles say it and share none.
const USES: Array<[string, RegExp]> = [
  ["hand wash", /\bhand\s*-?\s*(?:wash|soap)\b/i], ["shower / body wash", /\bbody\s*-?\s*wash\b|\bshower\b/i], ["bath", /\bbath\b/i],
  ["deodorant / body spray", /\bdeo(?:dorant)?s?\b|\banti\s*-?\s*perspirant\b|\bbody\s*-?\s*(?:spray|mist)\b/i], ["shampoo", /\bshampoo\b/i], ["conditioner", /\bconditioner\b/i],
];
const SUGARS = /\b(?:caster|castor|icing|golden|demerara|muscovado|brown|cubes?|preserving|jam)\b/gi;
function otherUse(supplierTitle: string, amazonTitle: string): string {
  const of = (t: string) => USES.filter(([, re]) => re.test(t)).map(([u]) => u), mine = of(supplierTitle), theirs = of(amazonTitle);
  // TATE & LYLE SUGAR was BEST with "Golden Caster Sugar" (product 1295, 1 Jan 2027): only "sugar" is no sugar of another kind
  const kinds = /\bsugar\b(?!\s*-?\s*free)/i.test(supplierTitle) ? [...new Set((amazonTitle.match(SUGARS) ?? []).map((w) => w.toLowerCase()))].filter((w) => !supplierTitle.toLowerCase().includes(w)) : [];
  if (kinds.length && /\bsugar\b/i.test(amazonTitle)) return `${kinds.join(" ")} sugar · yours says only ${[...(supplierTitle.match(SUGARS) ?? []), "sugar"].join(" ").toLowerCase()}`;
  return mine.length && theirs.length && !theirs.some((u) => mine.includes(u)) ? `${theirs.join(" + ")} · yours is ${mine.join(" / ")}` : "";
}
// The product's own name: words that are not everyday product words. A soft word alone after the last dash is the name too
// ("COUGH DROPS - ORIGINAL", "POLISH - NATURAL").
const TYPES = new Set(["bodywash", "handwash", "bodyspray", "toothpaste", "toothbrush", "mouthwash", "polish", "bleach", "detergent", "shaving", "washingup"]);
function isNameWord(w: string, supplierTitle: string): boolean {
  if (GENERIC.has(w) || GENERIC.has(stem(w)) || TYPES.has(w)) return false;
  if (!SOFT.has(w) && !SOFT.has(stem(w))) return true;
  const last = (supplierTitle || "").split(/\s[-–]\s*/).slice(1).pop();
  return !!last && words(last).filter((x) => !CODES.has(x) && x.length > 2).join(" ") === w;
}

/** The supplier list's products by brand (first word of the title): each product's words. */
export function buildVariantIndex(titles: string[]): VariantIndex {
  const byBrand: VariantIndex = new Map();
  for (const t of new Set(titles)) {
    const first = lettersOnly((t || "").split(/\s+/)[0] || "");
    if (!first) continue;
    const list = byBrand.get(first) ?? [];
    list.push([...new Set(words(t))]);
    byBrand.set(first, list);
  }
  return byBrand;
}

/** Brand on whole words among the first words of the Amazon title (owner, 9 Dec 2026: "Luxury Italian ... Soap" is not
 *  LUX). Words written together count ("Super Bright" = SUPERBRIGHT, "L'Oreal" = L'OREAL); "Regina's" = REGINA. */
export function brandInTitle(brand: string, amazonTitle: string): boolean {
  const want = lettersOnly(brand);
  if (!want) return true;
  const ws = (amazonTitle || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]s\b/gi, "").split(/\s+/).slice(0, 6)
    .map(lettersOnly).filter(Boolean);
  for (let i = 0; i < ws.length; i++) {
    let acc = "";
    for (let j = i; j < Math.min(ws.length, i + 4); j++) { acc += ws[j]; if (acc === want) return true; if (acc.length >= want.length) break; }
  }
  return false;
}

/** Words that decide a close match (owner, 9 Dec 2026): supplier title words that only SOME of the Amazon results have
 *  ("aqua", "sparkle" in 2 of 15 LUX results). Words in nearly every result (soap, bar) or in none decide nothing. */
export function importantWords(supplierTitle: string, brand: string, amazonTitles: string[]): string[] {
  if (amazonTitles.length < 3) return [];
  const brandWords = new Set(words(brand || (supplierTitle || "").split(/\s+/)[0] || ""));
  const out: string[] = [];
  for (const w of new Set(words(supplierTitle))) {
    const kind = kindOf(w, brandWords);
    if (kind === "skip" || (kind === "short" && w.length < 4)) continue;
    let n = 0;
    for (const t of amazonTitles) if (findWord(w, kind, words(t), lettersOnly(t))) n++;
    const share = n / amazonTitles.length;
    if (n > 0 && share <= 0.6) out.push(w);
  }
  return out;
}

// Ply / layers (owner, 9 Dec 2026): "2ply", "2-ply", "2 Ply", "Two Ply", "2-Layer", "Triple Layered", "3 Layers of"
const NUM: Record<string, number> = { one: 1, single: 1, two: 2, double: 2, twin: 2, three: 3, triple: 3, four: 4, quad: 4, five: 5 };
export function plyOf(text: string): number | null {
  const t = (text || "").toLowerCase();
  const m = t.match(/\b(\d)\s*-?\s*(?:ply|layers?|layered)\b/) || t.match(/\b(one|single|two|double|three|triple|four|quad|five)\s*-?\s*(?:ply|layers?|layered)\b/)
    || t.match(/\b(\d)\s+layers?\s+of\b/);
  if (!m) return null;
  return /\d/.test(m[1]) ? +m[1] : NUM[m[1]] ?? null;
}

const GIFT = /\bgift\s*(?:set|box|pack|hamper)s?\b|\bhampers?\b/i;

export function matchTitle(supplierTitle: string, brand: string, amazonTitle: string, variants?: VariantIndex, important: string[] = [], kinds: string[] = []): TitleMatch {
  const brandWords = new Set(words(brand || (supplierTitle || "").split(/\s+/)[0] || ""));
  const supplierWords = [...new Set(words(supplierTitle))];
  const amazonWords = words(amazonTitle);
  const amazonCompact = lettersOnly(amazonTitle);
  // COTTON FRESH is a scent: "Cotton Whisper Air Freshener" does not say it (owner's product 558). CARPET FRESH, AIR FRESH may be a freshener
  const scentFresh = /\bfresh\b/i.test(supplierTitle || "") && !/\b(?:carpet|air|room|fabric|n)\W*fresh\b/i.test(supplierTitle || "");
  const noFreshener = scentFresh ? amazonWords.filter((w) => !w.startsWith("freshen")) : amazonWords;
  const found: string[] = [], hits: string[] = [], missing: string[] = [], otherwise = saidOtherwise(supplierTitle || "", amazonTitle || "");
  for (const w of supplierWords) {
    const kind = kindOf(w, brandWords);
    if (kind === "skip") continue;
    const hit = (scentFresh && w === "fresh" ? findWord(w, kind, noFreshener, lettersOnly((amazonTitle || "").replace(/freshen\w*/gi, " "))) : findWord(w, kind, amazonWords, amazonCompact)) ?? otherwise.get(w);
    if (hit) { found.push(w); hits.push(hit); }
    else if (kind !== "short") missing.push(w); // an unmatched short code (wsl, bpr) is not a missing word
  }
  // Another product of the same brand whose distinctive words (not in this title) are ALL in the listing.
  const mine = new Set(supplierWords.map(stem));
  const other = new Set<string>();
  // Each word is looked up once: a brand can have hundreds of products that share their words.
  const seen = new Map<string, "skip" | "in" | "out">();
  const look = (w: string) => {
    let v = seen.get(w);
    if (!v) {
      const own = w.length >= 3 && !mine.has(stem(w)) && !brandWords.has(w) && !STOP.has(w) && !CODES.has(w) && !GENERIC.has(w) && !GENERIC.has(stem(w));
      const kind = own ? kindOf(w, brandWords) : "short";
      v = kind === "short" ? "skip" : findWord(w, kind, amazonWords, amazonCompact) ? "in" : "out";
      seen.set(w, v);
    }
    return v;
  };
  for (const sib of variants?.get(lettersOnly((supplierTitle || "").split(/\s+/)[0] || "")) ?? []) {
    if (sib.some((w) => look(w) === "out")) continue;
    for (const w of sib) if (look(w) === "in") other.add(w);
  }
  const otherVariant = [...other];
  // Another model: a naming word of the supplier's title is missing, and the listing has its own naming word within
  // the first words after the brand.
  const naming = (w: string, kind: Kind) => (kind === "word" || kind === "name") && !GENERIC.has(w) && !GENERIC.has(stem(w)) && !SOFT.has(w) && !SOFT.has(stem(w));
  // "killer" / "Kill", "prof" / "Pro": one word starting the other is the same word written shorter
  const near = (a: string, b: string) => Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a));
  const yours = missing.filter((w) => naming(w, kindOf(w, brandWords)) && !amazonWords.some((a) => near(a, w)));
  let otherModel: TitleMatch["otherModel"] = null;
  if (yours.length) {
    const rawWords = (amazonTitle || "").replace(/\([^)]*\)/g, " ").split(/[\s,|–—-]+/).map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, "")).filter(Boolean);
    const at = rawWords.findIndex((w) => brandWords.has(w) || [...brandWords].some((b) => b.length >= 4 && w.startsWith(b)));
    if (at >= 0) {
      const hitSet = new Set(hits);
      const theirs: string[] = [];
      for (const w of rawWords.slice(at + 1, at + 4)) {
        if (/\d/.test(w) || w.length < 3 || STOP.has(w) || CODES.has(w) || brandWords.has(w) || hitSet.has(w) || mine.has(stem(w))
          || supplierWords.some((m) => near(m, w) || isAbbreviationOf(m, w))) continue;
        const kind = kindOf(w, brandWords);
        if (kind !== "short" && naming(w, kind)) theirs.push(w);
      }
      if (theirs.length) otherModel = { yours, theirs };
    }
  }
  const missingImportant = important.filter((w) => missing.includes(w));
  const giftSet = GIFT.test(amazonTitle || "") && !GIFT.test(supplierTitle || "");
  let label: TitleLabel = !missing.length ? (otherVariant.length ? "mixed" : "all") : otherVariant.length ? "variant" : "missing";
  // None of the deciding words (LUX "Radiant Glow Rose" for AQUA SPARKLE): another variant.
  if (important.length && missingImportant.length === important.length) label = "variant";
  // A gift set counts only when it has every word of the supplier's title (owner, 9 Dec 2026).
  if (giftSet && missing.length) label = "variant";
  // Another spec (ply, 2in1, SPF, size, bio / non-bio, soft / medium ...) is another product.
  const specs = specConflicts(supplierTitle, amazonTitle);
  if (specs.length) label = "variant";
  if (otherModel) label = "variant";
  const kind = kindConflict(kinds, amazonTitle);
  if (kind) label = "variant";
  return { numberMissing: nameNumbers(supplierTitle || "", brand || "", amazonTitle || ""), assorted: ASSORTED.test(amazonTitle || "") && !ASSORTED.test(supplierTitle || ""), nameMissing: missing.filter((w) => isNameWord(w, supplierTitle || "")), use: otherUse(supplierTitle || "", amazonTitle || ""), kind, label, found, hits, missing, otherVariant, important, missingImportant, giftSet, specs, otherModel };
}

/** Split an Amazon title into parts, marking the words that matched the supplier's title (for bold highlighting). */
export function highlightParts(amazonTitle: string, hits: string[]): Array<{ text: string; hit: boolean }> {
  const set = new Set(hits.map((h) => h.toLowerCase()));
  const parts: Array<{ text: string; hit: boolean }> = [];
  for (const piece of (amazonTitle || "").split(/(\s+)/)) {
    const w = piece.toLowerCase().replace(/[^a-z]/g, "");
    const hit = !!w && [...set].some((h) => w === h || (h.length >= 4 && w.startsWith(h)) || (w.length >= 4 && h.startsWith(w)));
    const last = parts[parts.length - 1];
    if (last && last.hit === hit) last.text += piece; else parts.push({ text: piece, hit });
  }
  return parts;
}
