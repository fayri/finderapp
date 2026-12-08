// Private-label listings are skipped (owner, 8 Dec 2026: "we cannot sell those"). Read from the Amazon pages only
// (no Seller Central): Amazon's own brands, a seller's own listing or bundle under another brand ("Generic"), and
// listings where the brand owner is the only seller.
import type { AmazonSearchCandidate } from "@/lib/amazon-types";

export const AMAZON_BRAND = /\b(amazon\s*basics|amazonbasics|amazon\s+brand|by\s+amazon|amazon\s+essentials|amazon\s+elements|amazon\s+aware|solimo|presto!|mama\s+bear|happy\s+belly|wickedly\s+prime|pinzon)\b/i;
const compact = (s: string | undefined) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const NO_BRAND = /^(generic|unbranded|nobrand|unknown|na|none)$/;
// A seller's own bundle: "6 x 1001 Carpet Fresh", "Bundle", "Pack of 3 ... Set"
const BUNDLE = /^\s*\d+\s*x\b|\bbundle\b|\bset of\b|\bwith a free\b/i;

export function privateLabelReason(c: AmazonSearchCandidate, supplierBrand: string): string {
  const title = c.amazonTitle || c.title || "";
  if (AMAZON_BRAND.test(title) || AMAZON_BRAND.test(c.brandOnPage || "")) return "Amazon's own brand";
  if (!c.sellerChecked) return "";
  const b = compact(supplierBrand), pb = compact(c.brandOnPage), sb = compact(c.soldBy);
  if (pb && NO_BRAND.test(pb)) return `Listed as "${c.brandOnPage}" (a seller's own listing)`;
  // Another brand on the page AND a seller's bundle-style title: the seller's own listing. (A maker's store such as
  // "PZ Cussons" on a Carex listing is not treated as private label.)
  if (pb && b && !pb.includes(b) && !b.includes(pb) && BUNDLE.test(title)) return `Seller's own bundle under brand "${c.brandOnPage}"`;
  if (c.offers === 1 && sb && !sb.includes("amazon") && b && (sb.includes(b) || b.includes(sb))) return `Only the brand owner sells it (${c.soldBy})`;
  return "";
}
