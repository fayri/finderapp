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
  ply: string; // "3-ply · yours is 2-ply" when the listing names another ply / layer count
  found: string[]; // supplier words seen in the Amazon title (lower case, as in the supplier title)
  hits: string[]; // the Amazon title words they matched (for highlighting)
  missing: string[];
  otherVariant: string[]; // words of the brand's other products found in the Amazon title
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

const SIZE_TOKEN = /\b\d+(?:[.,]\d+)?\s*(?:ml|cl|l|ltr|g|kg|mg|oz|pk|pack|pcs?|ply|sht|sheets?|'s|s|x\d+)\b|\bco:\w+|\bpm\s?\d+(?:\.\d+)?|[®^™]/gi;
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

const lettersOnly = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const stem = (w: string) => (w.length > 4 ? w.replace(/(ies)$/, "y").replace(/(es|s)$/, "") : w);
const swapZ = (w: string) => (w.includes("iz") ? w.replace("iz", "is") : w.replace("is", "iz"));

function words(text: string): string[] {
  return ((text || "").replace(/\([^)]*\)/g, " ").replace(SIZE_TOKEN, " ").replace(/([a-z])-([a-z])/gi, "$1$2")
    .replace(/[-/:&,.+'’]/g, " ").toLowerCase().match(/[a-z]+/g) || []);
}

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

export function matchTitle(supplierTitle: string, brand: string, amazonTitle: string, variants?: VariantIndex, important: string[] = []): TitleMatch {
  const brandWords = new Set(words(brand || (supplierTitle || "").split(/\s+/)[0] || ""));
  const supplierWords = [...new Set(words(supplierTitle))];
  const amazonWords = words(amazonTitle);
  const amazonCompact = lettersOnly(amazonTitle);
  const found: string[] = [], hits: string[] = [], missing: string[] = [];
  for (const w of supplierWords) {
    const kind = kindOf(w, brandWords);
    if (kind === "skip") continue;
    const hit = findWord(w, kind, amazonWords, amazonCompact);
    if (hit) { found.push(w); hits.push(hit); }
    else if (kind !== "short") missing.push(w); // an unmatched short code (wsl, bpr) is not a missing word
  }
  // Another product of the same brand whose distinctive words (not in this title) are ALL in the listing.
  const mine = new Set(supplierWords.map(stem));
  const other = new Set<string>();
  for (const sib of variants?.get(lettersOnly((supplierTitle || "").split(/\s+/)[0] || "")) ?? []) {
    const own = sib.filter((w) => w.length >= 3 && !mine.has(stem(w)) && !brandWords.has(w) && !STOP.has(w) && !CODES.has(w)
      && !GENERIC.has(w) && !GENERIC.has(stem(w)) && kindOf(w, brandWords) !== "short");
    if (!own.length) continue;
    if (own.every((w) => findWord(w, kindOf(w, brandWords), amazonWords, amazonCompact))) own.forEach((w) => other.add(w));
  }
  const otherVariant = [...other];
  const missingImportant = important.filter((w) => missing.includes(w));
  const giftSet = GIFT.test(amazonTitle || "") && !GIFT.test(supplierTitle || "");
  let label: TitleLabel = !missing.length ? (otherVariant.length ? "mixed" : "all") : otherVariant.length ? "variant" : "missing";
  // None of the deciding words (LUX "Radiant Glow Rose" for AQUA SPARKLE): another variant.
  if (important.length && missingImportant.length === important.length) label = "variant";
  // A gift set counts only when it has every word of the supplier's title (owner, 9 Dec 2026).
  if (giftSet && missing.length) label = "variant";
  // Another ply / layer count is another product (3-ply Thirst Pockets Mini for 2ply Thirst Pockets).
  const sp = plyOf(supplierTitle), ap = plyOf(amazonTitle);
  const ply = sp && ap && sp !== ap ? `${ap}-ply · yours is ${sp}-ply` : "";
  if (ply) label = "variant";
  return { label, found, hits, missing, otherVariant, important, missingImportant, giftSet, ply };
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
