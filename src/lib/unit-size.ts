// Unit size inside the supplier title (owner, 9 Dec 2026): "LUX SOAP BAR - AQUA SPARKLE (80g)" with size "3pk" is ONE
// 80 g soap, 3 to an item. An Amazon listing of the same product shows 80g ("80g x 3", "3 x 80 g", "Pack of 2, 3 x
// 80g") or the total (240g); "3 x 200g" or "150g" is another size. Sheets work the same way ("100sht" = 100 sheets a
// roll; "560 sheets total" for 8 rolls of 70 is another size).
type Kind = "wt" | "vol" | "sht";
export interface Measure { kind: Kind; value: number }

// Weight, volume and sheets (owner, 24 Dec 2026: every common unit, metric and imperial)
const UNITS: Record<string, [Kind, number]> = {
  mg: ["wt", 0.001], g: ["wt", 1], gm: ["wt", 1], gms: ["wt", 1], gr: ["wt", 1], gram: ["wt", 1], grams: ["wt", 1], gramme: ["wt", 1], grammes: ["wt", 1],
  kg: ["wt", 1000], kgs: ["wt", 1000], kilo: ["wt", 1000], kilos: ["wt", 1000], kilogram: ["wt", 1000], kilograms: ["wt", 1000],
  oz: ["wt", 28.35], ounce: ["wt", 28.35], ounces: ["wt", 28.35], lb: ["wt", 453.6], lbs: ["wt", 453.6], pound: ["wt", 453.6], pounds: ["wt", 453.6],
  st: ["wt", 6350], stone: ["wt", 6350], quintal: ["wt", 100000], quintals: ["wt", 100000],
  tonne: ["wt", 1e6], tonnes: ["wt", 1e6], "metric ton": ["wt", 1e6], "metric tons": ["wt", 1e6],
  ml: ["vol", 1], cl: ["vol", 10], dl: ["vol", 100], l: ["vol", 1000], lt: ["vol", 1000], ltr: ["vol", 1000], ltrs: ["vol", 1000], litre: ["vol", 1000], litres: ["vol", 1000],
  liter: ["vol", 1000], liters: ["vol", 1000], "fl oz": ["vol", 28.41], floz: ["vol", 28.41], pint: ["vol", 568.3], pints: ["vol", 568.3], pt: ["vol", 568.3],
  gallon: ["vol", 4546], gallons: ["vol", 4546], gal: ["vol", 4546], cc: ["vol", 1],
  sht: ["sht", 1], shts: ["sht", 1], sheet: ["sht", 1], sheets: ["sht", 1],
};
const RE = /(\d+(?:[.,]\d+)?)\s*(metric tons?|fl\.?\s?oz|kilograms?|kilos?|kgs?|grammes?|grams?|gms|gm|gr|mg|g|ounces?|oz|pounds?|lbs?|stone|st|quintals?|tonnes?|ml|cl|dl|ltrs?|lt|litres?|liters?|l|pints?|pt|gallons?|gal|cc|shts?|sheets?)\b/gi;

export function measures(text: string): Measure[] {
  const out: Measure[] = [];
  for (const m of (text || "").replace(/\bl['\u2019`](?=[a-z])/gi, "l").matchAll(RE)) { // "x2 L'Oreal" is not 2 litres (31 Dec 2026)
    const u = UNITS[m[2].toLowerCase().replace(/^fl\.?\s?oz$/, "fl oz")];
    if (u) out.push({ kind: u[0], value: parseFloat(m[1].replace(",", ".")) * u[1] });
  }
  return out;
}

// Count sizes: "3pk", "6", and words the supplier uses for rolls ("TWIN" = 2, owner, 9 Dec 2026)
const WORD_COUNT: Record<string, number> = { single: 1, each: 1, ea: 1, twin: 2, double: 2, duo: 2, triple: 3, trio: 3, quad: 4 };
const countOf = (size: string) => {
  const w = WORD_COUNT[(size || "").trim().toLowerCase().replace(/\s*pack$/, "")];
  if (w) return w;
  const m = (size || "").match(new RegExp(`^\\s*(\\d+)\\s*(?:'?s|pk|pack|${COUNT_WORDS}|x)?\\s*$`, "i")); return m ? +m[1] : 0;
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

// Count words suppliers write after a number in the Size column (owner, 24 Dec 2026, read from the Regal sheet:
// "116w" = washes, "70fill" = tissues, "21 pads", "100sht", "6 tabs", "4 sachets"), and packaging words
export const COUNT_WORDS = "pcs?|pieces?|ct|count|w|washes|wash|fill|tissues?|pads?|tabs?|tablets?|pods?|capsules?|caps|sachets?|bags?|wipes?|rolls?|r|sheets?|shts?|sht|sh|blades?|pairs?|bars?|sticks?|cubes?|units?|items?|ea|each";
export const PACK_WORDS = "pack|packs|pk|pks|multipack|carton|cartons|case|cases|box|boxes|bag|bags|bucket|buckets|tub|tubs|tray|trays|bundle|bundles|set|sets|outer|inner|pallet|each|ea|per item|per pack|per unit|single|twin|triple";

// Lengths in mm (owner, 24 Dec 2026: "PROWRAP CLING FILM 300mm x 300m" is not "450mm x 300m"). "300mm x 300m", "30cm x 300m",
// "(5m)x380mm", "20mX325mm", "23x15cm" (both 23 and 15 in cm), 12", 2.25 inch, 3ft. Not "2 in 1", "10mu" (microns).
const LEN: Record<string, number> = { mm: 1, cm: 10, m: 1000, metre: 1000, metres: 1000, meter: 1000, meters: 1000, mtr: 1000, mtrs: 1000, km: 1e6,
  in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4, ft: 304.8, feet: 304.8, foot: 304.8, yd: 914.4, yds: 914.4, yard: 914.4, yards: 914.4 };
const LEN_UNIT = `(mm|cm|metres?|meters?|mtrs?|km|m|inch(?:es)?|in|"|ft|feet|foot|yards?|yds?|yd)`;
const NUM = "(\\d+(?:[.,]\\d+)?)";
export function lengthsMm(text: string): number[] {
  const t = (text || "").toLowerCase().replace(/\b\d+\s*-?\s*in\s*-?\s*\d+\b/g, " ").replace(/[″”]/g, '"');
  const out: number[] = [];
  const end = '(?=$|[^a-z0-9]|x\\s*\\d)'; // "20mX325mm": a unit may be followed by x and the next number
  // "23x15cm": the unit after the second number counts for both
  for (const m of t.matchAll(new RegExp(`${NUM}\\s*x\\s*${NUM}\\s*${LEN_UNIT}${end}`, "g"))) {
    out.push(parseFloat(m[1].replace(",", ".")) * LEN[m[3]]);
  }
  for (const m of t.matchAll(new RegExp(`${NUM}\\s*${LEN_UNIT}${end}`, "g"))) {
    if (m[2] === "in" && /^\s/.test(t.slice(m.index + m[1].length))) continue; // "3 in" is a word, "12in" a length
    out.push(parseFloat(m[1].replace(",", ".")) * LEN[m[2]]);
  }
  return [...new Set(out.map((x) => Math.round(x * 10) / 10))].filter((x) => x > 0);
}

/** Lengths in your title / size against the listing's: "ok" every one of yours is there (within 3%), "other" a length
 *  of yours is missing while the listing names lengths (another width or length), "unknown" the listing names none. */
export function dimensionCheck(supplierText: string, amazonTitle: string): "ok" | "other" | "unknown" {
  const mine = lengthsMm(supplierText);
  if (!mine.length) return "ok";
  const theirs = lengthsMm(amazonTitle);
  if (!theirs.length) return "unknown";
  return mine.every((a) => theirs.some((b) => Math.abs(a - b) <= a * 0.03)) ? "ok" : "other";
}

/** Is a Size column value understood (a weight, volume, length, sheets, a count or a pack word)? For the note after an upload. */
export function sizeUnderstood(size: string): boolean {
  const z = String(size || "").trim().toLowerCase();
  if (!z) return true;
  if (measures(z).length || lengthsMm(z).length || countOf(z)) return true;
  if (new RegExp(`^(?:\\d+\\s*x\\s*)?\\d+(?:[.,]\\d+)?\\s*(?:${COUNT_WORDS}|${PACK_WORDS}|'?s|ply)\\b`).test(z)) return true;
  if (/^\d+\s*scents?$/.test(z)) return true; // one item with 3 scents
  return new RegExp(`^(?:${PACK_WORDS}|small|medium|large|ex large|extra large|giant|jumbo|mini|xl|xxl)$`).test(z);
}

/** Units of a typed size when it is your size or a whole number of them (within 3%: 3 oz = 85 g), else null: Size is a
 *  filter, so "100g" for your 2x45g is another size (owner, 26 Dec 2026). */
export function wholeUnits(units: number | null): number | null {
  if (units == null) return null;
  const n = Math.round(units);
  return n >= 1 && Math.abs(units - n) <= n * 0.03 ? n : null;
}

/** How many of the supplier's units a size typed for a listing holds (owner, 24 Dec 2026: "12 rolls" for a 4pk = 3,
 *  "500ml" for 250ml = 2, "2 x 250g" for 250g = 2, "6" for SINGLE = 6). null when the size can't be read against yours. */
const NUMBER_WORDS: Array<[RegExp, string]> = [[/\bsingle\b/g, "1"], [/\b(?:twin|double|duo|pair|two)\b/g, "2"], [/\b(?:triple|trio|three)\b/g, "3"], [/\b(?:quad|four)\b/g, "4"]];
export function unitsFromSize(listingSize: string, supplierSize: string): number | null {
  // "twin", "Twin pack", "triple" (owner, 26 Dec 2026: "I am trying to set 2 or TWIN, but it is not accepting")
  const t = NUMBER_WORDS.reduce((x, [re, n]) => x.replace(re, n), String(listingSize || "").toLowerCase().replace(/×/g, "x")).trim();
  if (!t) return null;
  const round = (x: number) => (Number.isFinite(x) && x > 0 ? Math.round(x * 1000) / 1000 : null);
  const mine = measures(supplierSize)[0];
  if (mine) {
    // everything in it: "12 x 2 x 45g", "250g x 2"; yours too ("2x45g" = 90g, not 45g)
    const totalOf = (text: string): number => {
      const z = text.toLowerCase().replace(/×/g, "x");
      const lead = z.match(/^\D*((?:\d+\s*x\s*)+)(?=\d)/), tail = z.match(/[a-z.]\s*x\s*(\d+)\s*(?:packs?|pk|pcs?|pieces?)?$/);
      const m = measures(lead ? z.slice(lead[0].length) : tail ? z.slice(0, tail.index! + 1) : z).find((x) => x.kind === mine.kind);
      return m ? m.value * (lead?.[1].match(/\d+/g) ?? (tail ? [tail[1]] : [])).reduce((a, n) => a * +n, 1) : 0;
    };
    const total = totalOf(t), own = totalOf(supplierSize) || mine.value;
    if (total) return round(total / own);
    // a number of pieces only, against "2x45g": 2 pieces = one of yours, 24 = 12; against "500ml": 2 = two of yours
    const only = t.match(/^(?:(?:pack|box|set|case)\s+of\s+)?(\d+)\s*(?:x|-?\s*(?:packs?|pk|pcs?|pieces?|items?|blocks?|count|ct|units?|'?s))?$/);
    const each = +(String(supplierSize || "").toLowerCase().replace(/×/g, "x").match(/(\d+)\s*x\s*\d/)?.[1] ?? 1) || 1;
    return only ? round(+only[1] / each) : null;
  }
  const n = countOf(supplierSize) || (/^\s*$/.test(supplierSize || "") ? 1 : 0);
  if (!n) return null;
  const nx = t.match(/(\d+)\s*x\s*(\d+)/);
  const count = nx ? +nx[1] * +nx[2] : (t.match(/\d+(?:[.,]\d+)?/) ? parseFloat(t.match(/\d+(?:[.,]\d+)?/)![0].replace(",", ".")) : 0);
  return count ? round(count / n) : null;
}
