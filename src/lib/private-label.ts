// Private-label listings are skipped (owner, 8 Dec 2026: "we cannot sell those"). Read from the Amazon pages only
// (no Seller Central): Amazon's own brands, a seller's own listing or bundle under another brand ("Generic"), and
// listings where the brand owner is the only seller.
import type { AmazonSearchCandidate } from "@/lib/amazon-types";

export const AMAZON_BRAND = /\b(amazon\s*basics|amazonbasics|amazon\s+brand|by\s+amazon|amazon\s+essentials|amazon\s+elements|amazon\s+aware|solimo|presto!|mama\s+bear|happy\s+belly|wickedly\s+prime|pinzon)\b/i;
const plain = (s: string | undefined) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const compact = (s: string | undefined) => plain(s).replace(/[^a-z0-9]/g, "");
const wordsOf = (s: string | undefined) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);
// "Morning Fresh" -> ["morning", "morningfresh"]: the brand written together, word by word from the start
const leading = (s: string | undefined) => { const out: string[] = []; let acc = ""; for (const w of wordsOf(s)) out.push(acc += w); return out; };
/** Same brand on whole words (owner, 8 Dec 2026: "Morni" on a Morning Fresh listing is NOT Morning Fresh). */
export function sameBrand(pageBrand: string | undefined, supplierBrand: string | undefined): boolean {
  const a = leading(pageBrand), b = leading(supplierBrand);
  if (!a.length || !b.length) return false;
  const bs = new Set(b);
  return a.some((x) => bs.has(x));
}
const NO_BRAND = /^(generic|unbranded|nobrand|unknown|na|none)$/;
// Brands the owner buys (first words of the supplier list's titles, e.g. CUSSONS, CAREX, ZOFLORA) and the big makers
// whose stores Amazon shows as the brand ("Visit the PZ Cussons Store" on a Carex listing). A listing whose Amazon
// brand is none of these is a seller's own listing (owner, 8 Dec 2026: "Morning Fresh Lemon Washing Up Liquid", Brand:
// KINBOS, sold by KINBOS).
const MAKERS = ["unilever", "procter", "gamble", "reckitt", "henkel", "colgate", "palmolive", "johnson", "kimberly", "essity",
  "cussons", "church", "dwight", "beiersdorf", "oreal", "coty", "edgewell", "haleon", "kenvue", "mondelez", "nestle",
  "ferrero", "kellogg", "pepsico", "britvic", "vileda", "addis", "jeyes", "mcbride", "scjohnson", "clorox", "kao", "lion",
  "perrigo", "bayer", "glaxosmithkline", "gsk", "sanofi", "wrigley", "mars", "haribo", "bic", "gillette", "braun", "oralb"];
let knownBrands = new Set<string>();
/** Brands from the supplier list: first word, and first two words, of every title (plus the file's brand column). */
export function setKnownBrands(titles: string[], brands: string[] = []) {
  const k = new Set<string>();
  for (const t of titles) {
    const w = (t || "").split(/\s+/).map(compact).filter(Boolean);
    if (w[0] && w[0].length >= 3) k.add(w[0]);
    if (w[0] && w[1]) k.add(w[0] + w[1]);
  }
  for (const b of brands) { const c = compact(b); if (c.length >= 3) k.add(c); }
  knownBrands = k;
}
function knownBrand(pageBrand: string): boolean {
  if (leading(pageBrand).some((x) => knownBrands.has(x))) return true;
  const parts = wordsOf(pageBrand).filter((w) => w.length >= 3);
  return parts.some((w) => knownBrands.has(w) || MAKERS.includes(w)) || leading(pageBrand).some((x) => MAKERS.includes(x));
}

// The owner's decisions on page brands (Brand check panel): "allow" = same company, "block" = private label.
let verdicts = new Map<string, "allow" | "block">();
export function setBrandVerdicts(list: Array<{ pageBrand: string; supplierBrand: string; verdict: string }>) {
  const m = new Map<string, "allow" | "block">();
  for (const r of list) if (r.verdict === "allow" || r.verdict === "block") m.set(`${compact(r.supplierBrand)}|${compact(r.pageBrand)}`, r.verdict);
  verdicts = m;
}
export function brandVerdict(pageBrand: string | undefined, supplierBrand: string): "allow" | "block" | "" {
  return verdicts.get(`${compact(supplierBrand)}|${compact(pageBrand)}`) ?? "";
}
/** Page brand that is not the supplier's brand: shown in the Brand check panel for the owner to decide. */
export function otherPageBrand(c: AmazonSearchCandidate, supplierBrand: string): string {
  if (!c.sellerChecked || !c.brandOnPage || NO_BRAND.test(compact(c.brandOnPage))) return "";
  return sameBrand(c.brandOnPage, supplierBrand) ? "" : c.brandOnPage;
}
export const defaultlyKept = (pageBrand: string) => knownBrand(pageBrand);
/** True when the reason is another brand on the page (kept per brand); otherwise kept per listing. */
export const brandReason = (reason: string) => reason.startsWith("Brand on Amazon:");

export function privateLabelReason(c: AmazonSearchCandidate, supplierBrand: string): string {
  if (c.asin && brandVerdict(`asin ${c.asin}`, supplierBrand) === "allow") return ""; // kept by the owner
  const title = c.amazonTitle || c.title || "";
  if (AMAZON_BRAND.test(title) || AMAZON_BRAND.test(c.brandOnPage || "")) return "Amazon's own brand";
  if (!c.sellerChecked) return "";
  const b = compact(supplierBrand), pb = compact(c.brandOnPage), sb = compact(c.soldBy);
  if (pb && NO_BRAND.test(pb)) return `Listed as "${c.brandOnPage}" (a seller's own listing)`;
  const v = pb && b && !sameBrand(c.brandOnPage, supplierBrand) ? brandVerdict(c.brandOnPage, supplierBrand) : "";
  if (v === "block") return `You marked "${c.brandOnPage}" as private label`;
  // Any other brand on the Amazon page (owner, 9 Dec 2026: no guessing who is a maker) goes to the product's Private
  // label tab until the owner presses "Keep: same company" for that brand.
  if (pb && b && v !== "allow" && !sameBrand(c.brandOnPage, supplierBrand)) return `Brand on Amazon: ${c.brandOnPage}${c.soldBy ? ` · sold by ${c.soldBy}` : ""}`;
  if (c.offers === 1 && sb && !sb.includes("amazon") && b && (sameBrand(c.soldBy, supplierBrand) || sameBrand(supplierBrand, c.soldBy) || sb.startsWith(b))) return `Only the brand owner sells it (${c.soldBy})`;
  return "";
}

// The seller's name as the Amazon page gives it: "Dispatched from and sold by Amazon." -> "Amazon"
export const sellerName = (soldBy: string | undefined) => (soldBy || "").replace(/^(?:(?:dispatche[ds]|ships|shipped) from and )?(?:sold|dispatched) by\s*/i, "").replace(/\s+and (?:fulfilled|dispatched) by.*$/i, "").replace(/\.$/, "").trim();
// Amazon itself: "Amazon", "Amazon.co.uk", "Amazon EU S.a.r.L.", "Amazon Resale"; not a shop that has Amazon in its name
export const isAmazonSeller = (soldBy: string | undefined) => /^amazon(?:\.co\.uk|\.com|\.de)?(?:\s+(?:eu|uk|us|global|export|resale|warehouse)\b.*)?$/i.test(sellerName(soldBy));
export const soldByAmazon = (c: { sellerChecked?: boolean; soldBy?: string }) => !!c.sellerChecked && isAmazonSeller(c.soldBy);
