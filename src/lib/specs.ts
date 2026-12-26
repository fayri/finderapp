// Product specs that must agree (owner, 9 Dec 2026: "don't restrict yourself to ply, it varies from product to
// product"). Two kinds:
//  - numbered specs: 2ply / 3-Ply / Triple Layered, 2in1 / 3-in-1, SPF 30, Size 4, Stage 2, 48h, 40W, 12V, 15%,
//    No. 2. Same kind with another number = another product.
//  - word families: one word of a family names the product (Non-Bio vs Bio, Soft vs Medium, Gel vs Powder,
//    Men vs Women ...). A listing with another word of the family and without the supplier's word = another product.
// Sizes / weights / counts (80g, 500ml, 50sht, 3pk) are checked elsewhere (unit-size, size match).

const NUMWORD: Record<string, number> = { one: 1, single: 1, two: 2, double: 2, dual: 2, twin: 2, three: 3, triple: 3, four: 4, quad: 4, five: 5, six: 6 };
const num = (s: string) => (/^\d/.test(s) ? parseFloat(s) : NUMWORD[s] ?? NaN);
const N = "(\\d+(?:\\.\\d+)?|one|single|two|double|dual|three|triple|four|quad|five|six)";

// [kind, label, regex: group 1 = the number]
const NUMBERED: Array<[string, string, RegExp]> = [
  ["ply", "ply", new RegExp(`\\b${N}\\s*-?\\s*(?:ply|layers?|layered)\\b`, "gi")],
  ["ply", "ply", /\b(\d+)\s+layers?\s+of\b/gi],
  ["inone", "in 1", new RegExp(`\\b${N}\\s*-?\\s*in\\s*-?\\s*(?:1|one)\\b`, "gi")],
  ["spf", "SPF", /\bspf\s*-?\s*(\d+)/gi],
  ["size", "Size", /\bsize\s*-?\s*(\d+)\b/gi],
  ["stage", "Stage", /\bstage\s*-?\s*(\d+)\b/gi],
  ["hours", "h", /\b(\d+)\s*-?\s*(?:h|hr|hrs|hour|hours)\b/gi],
  ["watt", "W", /\b(\d+(?:\.\d+)?)\s*-?\s*(?:w|watts?)\b/gi],
  ["volt", "V", /\b(\d+(?:\.\d+)?)\s*-?\s*(?:v|volts?)\b/gi],
  ["percent", "%", /\b(\d+(?:\.\d+)?)\s*%/g],
  ["no", "No.", /\bno\.?\s*(\d+)\b/gi],
];

// Word families: the first word found names the spec; synonyms map to one key.
const FAMILIES: Array<[string, Record<string, string>]> = [
  ["bio", { "non bio": "non-bio", "non-bio": "non-bio", nonbio: "non-bio", bio: "bio" }],
  ["firmness", { "extra soft": "extra soft", soft: "soft", medium: "medium", hard: "hard", firm: "firm" }],
  ["form", { gel: "gel", powder: "powder", capsules: "capsules", caps: "capsules", pods: "pods", tablets: "tablets", tabs: "tablets", liquid: "liquid" }],
  ["format", { "roll on": "roll on", "roll-on": "roll on", rollon: "roll on", stick: "stick", aerosol: "spray", spray: "spray", cream: "cream", wipes: "wipes" }],
  ["who", { men: "men", "men's": "men", mens: "men", women: "women", "women's": "women", womens: "women", ladies: "women", kids: "kids", children: "kids", baby: "baby" }],
  ["strength", { "extra strong": "extra strong", "extra mild": "extra mild", mild: "mild", strong: "strong" }],
  ["battery", { aaa: "AAA", aa: "AA", "c": "C", "d": "D", "9v": "9V" }],
  ["sugar", { "sugar free": "sugar free", "sugar-free": "sugar free", "no added sugar": "sugar free", "zero sugar": "sugar free" }],
];

const clean = (t: string) => ` ${(t || "").toLowerCase().replace(/[()[\],|/]/g, " ").replace(/\s+/g, " ")} `;

function numbered(text: string): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  const t = (text || "").toLowerCase();
  for (const [kind, , re] of NUMBERED) {
    for (const m of t.matchAll(re)) {
      const v = num(m[1]);
      if (!Number.isFinite(v)) continue;
      const s = out.get(kind) ?? new Set<number>();
      s.add(v); out.set(kind, s);
    }
  }
  return out;
}

function families(text: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const t = clean(text);
  for (const [fam, words] of FAMILIES) {
    // longest first so "non bio" wins over "bio", "extra soft" over "soft"
    let rest = t;
    for (const w of Object.keys(words).sort((a, b) => b.length - a.length)) {
      const re = new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}(?=[^a-z0-9']|$)`, "g");
      if (re.test(rest)) {
        const s = out.get(fam) ?? new Set<string>();
        s.add(words[w]); out.set(fam, s);
        rest = rest.replace(re, "$1 ");
      }
    }
  }
  return out;
}

const LABEL = Object.fromEntries(NUMBERED.map(([k, l]) => [k, l]));
const show = (kind: string, v: number) => (kind === "spf" || kind === "size" || kind === "stage" || kind === "no" ? `${LABEL[kind]} ${v}` : kind === "ply" ? `${v}-ply` : kind === "inone" ? `${v}in1` : `${v}${LABEL[kind]}`);

/** Specs of the listing that disagree with the supplier's ("3-ply · yours is 2-ply", "Bio · yours is non-bio"). */
export function specConflicts(supplierTitle: string, amazonTitle: string): string[] {
  const out: string[] = [];
  const sn = numbered(supplierTitle), an = numbered(amazonTitle);
  for (const [kind, sv] of sn) {
    const av = an.get(kind);
    if (!av || [...av].some((v) => sv.has(v))) continue;
    out.push(`${[...av].map((v) => show(kind, v)).join("/")} · yours is ${[...sv].map((v) => show(kind, v)).join("/")}`);
  }
  const sf = families(supplierTitle), af = families(amazonTitle);
  for (const [fam, sv] of sf) {
    const av = af.get(fam);
    if (!av || [...av].some((v) => sv.has(v))) continue;
    if (fam === "who" && av.has("women") && av.has("men")) continue; // "for men and women"
    out.push(`${[...av].join("/")} · yours is ${[...sv].join("/")}`);
  }
  return out;
}

// Kind of product or packing (owner, 26 Dec 2026: "if the title mentions its packing type like rolls, sachet, bag it should
// be compared with similar ones; don't make it too strict"). Only a clear disagreement counts: both sides name a kind and
// they have none in common. Boxes, bottles, tubs and packs say nothing about the product and are left out.
const KINDS: Array<[string, RegExp]> = [
  ["sachet / bag / liner", /\b(?:sachets?|satchets?|pouch(?:es)?|bags?|sacks?|sacs?|liners?)\b/i],
  ["roll", /\brolls?\b(?!\s*-?\s*on\b)/i],
  ["refill / plug-in", /\b(?:refills?|plug\s*-?\s*ins?)\b/i],
  ["candle", /\bcandles?\b/i],
  ["diffuser", /\bdiffusers?\b/i],
  ["block", /\bblocks?\b/i],
  ["beads", /\bbeads?\b/i],
  ["soap bar", /\b(?:soap\s+bars?|bars?\s+(?:of\s+)?soap|bar\s+soap)\b/i],
  ["wipes / cloths", /\b(?:wipes?|cloths?)\b/i],
  ["sponge / scourer / pad", /\b(?:sponges?|scourers?|scouring|pads?)\b/i],
];
export const kindsOf = (text: string) => KINDS.filter(([, re]) => re.test(text || "")).map(([k]) => k);
/** The kinds this product comes in when its own title names none ("PERFECT SCENTS 3 SCENTS COTTON FRESH", size "3 SCENTS"):
 *  read from the Amazon results that show your size in words ("3 Scents Air Freshener Refill"), when at least two do and
 *  most of them name a kind. */
export function expectedKinds(supplierTitle: string, supplierSize: string, amazonTitles: string[]): string[] {
  const own = kindsOf(`${supplierTitle} ${supplierSize}`);
  if (own.length) return own;
  const s = (supplierSize || "").trim().toLowerCase().match(/^(\d+)\s*([a-z]{4,}?)s?$/);
  if (!s || /^(?:pack|piece|count|each)$/.test(s[2])) return [];
  const re = new RegExp(`\\b${s[1]}\\s*-?\\s*${s[2]}s?\\b`, "i");
  const like = [...new Set(amazonTitles.filter((t) => re.test(t)))].map(kindsOf);
  return like.length >= 2 && like.filter((k) => k.length).length * 2 > like.length ? [...new Set(like.flat())] : [];
}
// Not a disagreement: a Dishmatic refill IS a sponge (seen in the real results, 26 Dec 2026)
const SAME_KIND: Array<[string, string]> = [["refill / plug-in", "sponge / scourer / pad"]];
const sameKind = (a: string, b: string) => a === b || SAME_KIND.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
/** "sachet / bag · yours is refill / plug-in", or "" */
export function kindConflict(expected: string[], amazonTitle: string): string {
  const theirs = kindsOf(amazonTitle);
  return expected.length && theirs.length && !theirs.some((k) => expected.some((e) => sameKind(e, k))) ? `${theirs.join(" + ")} · yours is ${expected.join(" / ")}` : "";
}
