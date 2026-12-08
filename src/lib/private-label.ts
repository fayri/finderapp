// Private-label listings are skipped (owner, 8 Dec 2026: "we cannot sell those"). Read from the Amazon pages only
// (no Seller Central): Amazon's own brands, a seller's own listing or bundle under another brand ("Generic"), and
// listings where the brand owner is the only seller.
import type { AmazonSearchCandidate } from "@/lib/amazon-types";

export const AMAZON_BRAND = /\b(amazon\s*basics|amazonbasics|amazon\s+brand|by\s+amazon|amazon\s+essentials|amazon\s+elements|amazon\s+aware|solimo|presto!|mama\s+bear|happy\s+belly|wickedly\s+prime|pinzon)\b/i;
const compact = (s: string | undefined) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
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
  const whole = compact(pageBrand);
  if (knownBrands.has(whole)) return true;
  const parts = (pageBrand || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  return parts.some((w) => knownBrands.has(w) || MAKERS.includes(w)) || MAKERS.some((m) => whole.includes(m));
}

export function privateLabelReason(c: AmazonSearchCandidate, supplierBrand: string): string {
  const title = c.amazonTitle || c.title || "";
  if (AMAZON_BRAND.test(title) || AMAZON_BRAND.test(c.brandOnPage || "")) return "Amazon's own brand";
  if (!c.sellerChecked) return "";
  const b = compact(supplierBrand), pb = compact(c.brandOnPage), sb = compact(c.soldBy);
  if (pb && NO_BRAND.test(pb)) return `Listed as "${c.brandOnPage}" (a seller's own listing)`;
  // Another brand on the page that is not one of the supplier list's brands or a big maker: the seller's own listing.
  if (pb && b && !pb.includes(b) && !b.includes(pb) && !knownBrand(c.brandOnPage || "")) return `Seller's own brand on Amazon ("${c.brandOnPage}")`;
  if (c.offers === 1 && sb && !sb.includes("amazon") && b && (sb.includes(b) || b.includes(sb))) return `Only the brand owner sells it (${c.soldBy})`;
  return "";
}
