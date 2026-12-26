// Supplier offers page (owner, 15 Dec 2026): reading a supplier's offer file into the columns Amazon matching uses.
// Only the reading is different; the search, matching and profit are the same as Amazon matching.
import type { ParsedSource } from "@/lib/types";
import { normalizeEan } from "@/lib/spreadsheet";

// Same shape as the Amazon matching page's column choice
export interface OfferMapping {
  ean: number; title: number | null; brand: number | null; variant: number | null; size: number | null; pack: number | null;
  image: number | null; cost: number | null; weight?: number | null; costIs?: "unit" | "pack";
  info?: Array<{ col: number; name: string }>; // extra columns shown in product info
}
const cell = (row: string[], index: number | null) => (index === null ? "" : (row[index] ?? "").trim());

// Supplier offers (owner, 15 Dec 2026): title, size, pack and price are required. A required column the file does not
// have is added as a typed column (an input box on every row); empty cells of a mapped column get a box too.
export const OFFER_FIELDS = [["title", "Title"], ["size", "Size"], ["pack", "Pack"], ["cost", "Price"]] as const;
export type OfferField = (typeof OFFER_FIELDS)[number][0];
export const TYPED = " (typed)";
export function prepareOffer(source: ParsedSource, mapping: OfferMapping): [ParsedSource, OfferMapping] {
  const headers = [...source.headers], map: OfferMapping = { ...mapping };
  let rows = source.rows;
  for (const [field, label] of OFFER_FIELDS) {
    if (map[field] !== null && map[field] !== undefined) continue;
    const existing = headers.indexOf(`${field === "cost" ? "Unit price" : label}${TYPED}`);
    if (existing >= 0) { map[field] = existing; continue; }
    headers.push(`${field === "cost" ? "Unit price" : label}${TYPED}`);
    rows = rows.map((r) => [...r, ""]);
    map[field] = headers.length - 1;
  }
  if (!map.costIs) map.costIs = costBasis(headers[map.cost!]) ?? "pack";
  return [{ ...source, headers, rows }, map];
}
/** "Not in my file" for one required field: its typed column (one box per row). */
export function typeColumn(source: ParsedSource, mapping: OfferMapping, field: OfferField): [ParsedSource, OfferMapping] {
  const filled: OfferMapping = { ...mapping };
  for (const [f] of OFFER_FIELDS) if (f !== field) filled[f] = mapping[f] ?? 0; // only this field gets a typed column
  const [src, map] = prepareOffer(source, { ...filled, [field]: null });
  return [src, { ...mapping, [field]: map[field], ...(field === "cost" ? { costIs: "unit" as const } : {}) }];
}
/** What a price column holds, only when its name says so ("Case Unit Price", "Piece price", "Case price"); "Pallet
 *  price" or "Bulk price" say nothing: the owner chooses (25 Dec 2026). */
export function costBasis(header: string | undefined): "unit" | "pack" | undefined {
  const h = header ?? "";
  if (h.endsWith(TYPED) || /unit|piece|each|\bea\b/i.test(h)) return "unit";
  return /case|carton|outer|^sterling\s*price$/i.test(h) ? "pack" : undefined;
}
/** The Regal list and Google Sheet exports made from it: the only layout whose columns the app picks by itself (owner,
 *  25 Dec 2026: "don't map yourself for every file, sometimes it'll be bulk price; for Regal it's OK"). */
export const isRegalLayout = (headers: string[]) => /^sterling\s*price$/im.test(headers.map((x) => x.trim()).join("\n")) && /^sterling\s*unit$/im.test(headers.map((x) => x.trim()).join("\n"));
// Rows that can't be searched yet: no title or no unit cost (a missing size or pack is typed if known, else the search
// goes by the title, as on Amazon matching)
export function offerMissing(source: ParsedSource, mapping: OfferMapping): number {
  return source.rows.filter((r) => !cell(r, mapping.title) || !cell(r, mapping.cost ?? null)).length;
}

// How a supplier's offer file is read (owner, 15 Dec 2026, from 6 sample files). Two layouts so far:
//  - single-product offers: date / exchange rates / lead time above the header (row 5), Inner Ean, Product Description,
//    Pack Qty, Unit Size, Case / Pallet (Unit) Price, Minimum Order; no product photos.
//  - clearance / pound lists: header on row 2, category rows (BABY, HAIR CARE...) between the products, the size inside the
//    DESCRIPTION ("ORIGINAL SOURCE 250ML SHOWER GEL"), SALES UNIT INNER / OUTER with INNER CASE / OUTER CASE, PIECE PRICE £,
//    a photo in the IMAGE column of every row, barcodes that lost their leading zeros.
// Everything after reading is the same as Amazon matching (owner: "no difference in formula, search rules").
const OFFER_SIZE = /\b\d+\s*x\s*\d+(?:\.\d+)?\s*(?:ml|l|cl|g|kg|oz)\b|\b\d+(?:\.\d+)?\s*(?:ml|l|ltr|litre|cl|g|kg|oz)\b|\b\d+\s*'s\b|\b\d+\s*(?:pk|pack|pcs|pieces|sheets|wipes|rolls|tablets|capsules|bags|pads|sachets)\b/i;
export function sizeFromDescription(title: string): string {
  const m = String(title || "").match(OFFER_SIZE);
  return m ? m[0].toLowerCase().replace(/\s+/g, "").replace(/(\d)(pk|pack|pcs|pieces|sheets|wipes|rolls|tablets|capsules|bags|pads|sachets)$/, "$1 $2") : "";
}
export async function storeOfferPhotos(images: Record<number, string>): Promise<Record<number, string>> {
  const entries = Object.entries(images), out: Record<number, string> = {};
  for (let i = 0; i < entries.length; i += 50) {
    const part = entries.slice(i, i + 50);
    try {
      const j = await fetch("/api/offer-images", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: part.map(([, d]) => d) }) }).then((r) => r.json());
      if (!j?.ok) continue;
      part.forEach(([row], k) => { if (j.ids?.[k]) out[+row] = `${window.location.origin}/api/offer-images?id=${j.ids[k]}`; });
    } catch { /* no photos stored: the rows go without */ }
  }
  return out;
}
export function readOfferFile(parsed: ParsedSource, photoUrls: Record<number, string> = {}): [ParsedSource, OfferMapping] {
  const h = parsed.headers.map((x) => x.trim());
  const find = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return null; };
  // category rows: one value only (or the same value merged across the row), no barcode
  const eanCol = parsed.eanColumnIndex;
  let section = "";
  const kept: Array<{ row: string[]; section: string; photo: string }> = [];
  parsed.rows.forEach((r, i) => {
    const vals = [...new Set(r.map((c) => c.trim()).filter(Boolean))];
    if (vals.length === 1 && !normalizeEan(r[eanCol] ?? "")) { section = vals[0]; return; }
    if (vals.length <= 1) return;
    kept.push({ row: r, section, photo: photoUrls[i] || parsed.images?.[i] || "" });
  });
  const headers = [...h];
  let rows = kept.map((k) => [...k.row]);
  const add = (name: string, value: (k: (typeof kept)[number], row: string[]) => string) => {
    const had = headers.indexOf(name);
    if (had >= 0) return had; // a saved offer file opened again: read already
    headers.push(name); rows = rows.map((r, i) => [...r, value(kept[i], r)]); return headers.length - 1;
  };
  // barcodes: 11 / 12 digits lost their leading zeros in Excel
  rows = rows.map((r) => r.map((c, j) => (j === eanCol && /^\d{11,12}$/.test(c.trim()) ? c.trim().padStart(13, "0") : c)));
  const title = find(/^(product\s*)?description$/i, /description|product\s*name|item\s*name|title|^name$/i);
  const brand = find(/^brand$/i);
  let size = find(/^(unit\s*)?size$/i, /volume|net\s*content/i);
  if (size === null && title !== null) size = add("Size (from description)", (_k, r) => sizeFromDescription(r[title]));
  let pack = find(/^pack(\s*qty|\s*size)?$/i, /case\s*qty|units?\s*per\s*case/i);
  const salesUnit = find(/^sales\s*unit$/i), inner = find(/^inner\s*case$/i), outer = find(/^outer\s*case$/i);
  if (pack === null && salesUnit !== null && (inner !== null || outer !== null)) {
    // what you buy at once: an inner (INNER CASE pieces) or an outer (OUTER CASE pieces)
    pack = add("Pack (from sales unit)", (_k, r) => (/inner/i.test(r[salesUnit] ?? "") && inner !== null ? r[inner] : outer !== null ? r[outer] : r[inner!]) || "1");
  }
  // unit cost (owner, 15 Dec 2026: "unit price will be good"): case unit price, piece price, unit price, else pallet unit price
  // A typed column counts only when something was typed in it: saved empty with the file, it hid the real price column.
  const typed = h.findIndex((x, i) => x === `Unit price${TYPED}` && rows.some((r) => (r[i] ?? "").trim()));
  const real = (...res: RegExp[]) => { for (const re of res) { const i = h.findIndex((x) => re.test(x) && !x.endsWith(TYPED)); if (i >= 0) return i; } return null; };
  const unitCost = typed >= 0 ? typed : real(/^case\s*unit\s*price/i, /piece\s*price|^unit\s*(price|cost)|price\s*per\s*(unit|piece)|cost\s*per\s*unit|^unit\s*price/i, /unit\s*price|unit\s*cost/i);
  // Regal list and Google Sheet exports (owner, 25 Dec 2026): "Sterling Price" is the price of the whole Pack
  const packCost = unitCost === null ? real(/^sterling\s*price$/i) : null;
  const cost = unitCost ?? packCost;
  // "1.6500000000000001" (a float as Excel stored it) -> "1.65"
  if (cost !== null) rows = rows.map((r) => r.map((c, j) => (j === cost && /^\d+\.\d{5,}$/.test(c.trim()) ? String(Math.round(Number(c) * 10000) / 10000) : c)));
  const photos = kept.some((k) => k.photo) || h.includes("Photo (from file)") ? add("Photo (from file)", (k) => k.photo) : find(/image\s*url|photo\s*url|^image$|picture/i);
  if (kept.some((k) => k.section)) add("Section", (k) => k.section);
  // the supplier pack's weight (owner, 26 Dec 2026: shipping needs it; it was never read from the file)
  const weight = find(/^(gross\s*|case\s*|carton\s*|pack\s*)?weight\b/i, /weight.*\(?\s*k?g/i);
  const mapping: OfferMapping = { ean: eanCol, title, brand, variant: null, size, pack, image: photos, cost, weight, costIs: packCost !== null ? "pack" : "unit" };
  return [{ ...parsed, headers, rows, images: undefined }, mapping]; // the app's guess: used by itself for the Regal layout only
}
