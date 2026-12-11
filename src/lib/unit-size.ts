// Unit size inside the supplier title (owner, 9 Dec 2026): "LUX SOAP BAR - AQUA SPARKLE (80g)" with size "3pk" is ONE
// 80 g soap, 3 to an item. An Amazon listing of the same product shows 80g ("80g x 3", "3 x 80 g", "Pack of 2, 3 x
// 80g") or the total (240g); "3 x 200g" or "150g" is another size. Sheets work the same way ("100sht" = 100 sheets a
// roll; "560 sheets total" for 8 rolls of 70 is another size).
type Kind = "wt" | "vol" | "sht";
export interface Measure { kind: Kind; value: number }

const UNITS: Record<string, [Kind, number]> = {
  g: ["wt", 1], gm: ["wt", 1], gram: ["wt", 1], grams: ["wt", 1], kg: ["wt", 1000], oz: ["wt", 28.35],
  ml: ["vol", 1], cl: ["vol", 10], l: ["vol", 1000], ltr: ["vol", 1000], litre: ["vol", 1000], litres: ["vol", 1000], liter: ["vol", 1000],
  sht: ["sht", 1], shts: ["sht", 1], sheet: ["sht", 1], sheets: ["sht", 1],
};
const RE = /(\d+(?:[.,]\d+)?)\s*(kg|gm|grams?|g|oz|ml|cl|ltr|litres?|liter|l|shts?|sheets?)\b/gi;

export function measures(text: string): Measure[] {
  const out: Measure[] = [];
  for (const m of (text || "").matchAll(RE)) {
    const u = UNITS[m[2].toLowerCase()];
    if (u) out.push({ kind: u[0], value: parseFloat(m[1].replace(",", ".")) * u[1] });
  }
  return out;
}

// Count sizes: "3pk", "6", and words the supplier uses for rolls ("TWIN" = 2, owner, 9 Dec 2026)
const WORD_COUNT: Record<string, number> = { single: 1, twin: 2, double: 2, duo: 2, triple: 3, trio: 3, quad: 4 };
const countOf = (size: string) => {
  const w = WORD_COUNT[(size || "").trim().toLowerCase().replace(/\s*pack$/, "")];
  if (w) return w;
  const m = (size || "").match(/^\s*(\d+)\s*(?:'?s|pk|pack|pcs?|x)?\s*$/i); return m ? +m[1] : 0;
};

/** The supplier's unit measure, only when the size is a count ("3pk") and the title names a weight/volume/sheets. */
export function supplierUnit(title: string, size: string): Measure | null {
  if (!countOf(size) || measures(size).length) return null;
  const ms = measures(title);
  return ms.length ? ms[0] : null;
}

const near = (a: number, b: number) => Math.abs(a - b) <= b * 0.05;

/** "ok": the listing shows the unit (or a whole multiple of it as a total); "other": it shows only other sizes of
 *  that kind; "unknown": no size of that kind in the title (check by eye). */
export function unitCheck(unit: Measure | null, supplierSize: string, amazonTitle: string): "ok" | "other" | "unknown" {
  if (!unit) return "ok";
  const ms = measures(amazonTitle).filter((m) => m.kind === unit.kind);
  if (!ms.length) return "unknown";
  const per = Math.max(1, countOf(supplierSize));
  for (const m of ms) {
    if (near(m.value, unit.value)) return "ok";
    for (let n = 1; n <= 24; n++) if (near(m.value, unit.value * per * n)) return "ok"; // totals: 240g for 3 x 80g
  }
  return "other";
}

/** The supplier's size ("50ml", "500g", "6pk") found in product-page details ("Volume: 50 ml · Number of items: 6").
 *  Weight and volume within 5%; a count size matches "N count/pack/pieces". */
export function sizeInText(supplierSize: string, text: string): boolean {
  const want = measures(supplierSize).filter((m) => m.kind !== "sht");
  if (want.length) return measures(text).some((m) => m.kind === want[0].kind && near(m.value, want[0].value));
  const n = countOf(supplierSize);
  if (!n) return false;
  return new RegExp(`(^|[^0-9.])${n}\\s*(count|ct|pack|pk|pieces|pcs|items?)\\b`, "i").test(text || "");
}

/** Does the title name any size of the supplier's kind (weight/volume, or a count)? */
export function titleHasSize(supplierSize: string, title: string): boolean {
  const want = measures(supplierSize);
  if (want.length) return measures(title).some((m) => m.kind === want[0].kind);
  if (!countOf(supplierSize)) return true; // size not understood: nothing to check
  return /\d+\s*(x\b|-?\s*(pk|pack|packs|pcs|pieces|count|ct|rolls?|tablets?|wipes|sheets?|bags?|pods|capsules?|pads?|bars?)\b)|pack of \d+/i.test(title || "");
}
