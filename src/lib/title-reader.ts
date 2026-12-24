// Title reader (owner, 15 Dec 2026): reads how many of the supplier's units one Amazon listing holds from its title, and
// says whether it is SURE. Only titles it is not sure about go to the AI (free Gemini first), so most listings cost no AI
// request at all. Patterns: "6 x 185ml", "185ml x 6", "Pack of 6", "6-pack", "(6)", "3 x Zipper Bags (45 Bags)",
// "12 packs of 100 sheets", "12 x 10 rolls", "6 x 3 Vac Sacs", "(Pack of 3 Satchets)", "24 rolls (6 x 4)", "Twin pack".
// Every number found is turned into the supplier's units; one answer = sure, two different answers = not sure (AI).
import { lengthCount, timesToX } from "./pack-count";

// counted: the text names a count (false = "one item" only because nothing was counted)
export type TitleRead = { units: number; sure: boolean; why: string; counted: boolean };

const MEASURE = "ml|cl|l|ltr|litre|litres|liter|liters|g|gr|grams?|kg|oz|fl\\s?oz";
const LENGTH = "cm|mm|m|in|inch|inches|metres?|meters?|\"";
// Words that count pieces inside a pack (sachets, rolls, wipes...): "45 Bags" for a 15's supplier = 3 units
const PIECE = "bags?|sheets?|wipes?|rolls?|tablets?|tabs|pods?|capsules?|caps|pads?|cloths?|sponges?|scourers?|sachets?|satchets?|sacs?|liners?|towels?|pieces?|pcs|pc|count|ct|bars?|refills?|washes|blades?|pairs?|cubes?|sticks?|tea\\s?bags|plates?|cups?|napkins?|tissues?|balls?|discs?|strips?|units?|items?|bottles?|cans?|tins?|boxes|jars?";
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20, twentyfour: 24 };

type Size = { kind: "count"; n: number; piece: string } | { kind: "measure" } | { kind: "single" };
// "15's", "10pk", "3pk", "60's", "100 sheets", "2pads", "12 count" -> count; "500ml", "2.5L", "350g" -> measure; "SINGLE" -> single
export function supplierSizeOf(size: string): Size {
  const s = String(size || "").trim().toLowerCase();
  const c = s.match(new RegExp(`^(\\d+)\\s*(?:'?s|pk|packs?|x|w|wash|fill|scents?|shts?|sht|sh|${PIECE})?$`)); // "116w" washes, "70fill" tissues (Regal sheet)
  if (c && +c[1] > 1) return { kind: "count", n: +c[1], piece: (s.match(new RegExp(`(${PIECE})$`)) || [""])[0] };
  if (new RegExp(`\\d\\s*(?:${MEASURE})\\b`).test(s)) return { kind: "measure" };
  return { kind: "single" };
}

type Signal = { units: number; why: string; weak?: boolean };

export function readTitle(title: string, supplierSize: string): TitleRead {
  const sup = supplierSizeOf(supplierSize);
  const n = sup.kind === "count" ? sup.n : 0;
  let t = " " + timesToX(title).toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ") + " ";
  t = t.replace(/\b\d+\s*-?\s*in\s*-?\s*\d+\b/g, " ") // "2-in-1"
    .replace(/\b\d+(?:\.\d+)?\s*%/g, " ") // "99.9%", "+50%"
    .replace(/\b\d+\s*(?:h|hr|hrs|hours?|days?|weeks?|months?|years?|yrs?|ply|spf|watts?|w|v|°c?)\b/g, " ")
    .replace(/(\d)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*\d+(?:\.\d+)?\s*(?:cm|mm|m|in|inch|inches)\b/g, " "); // 30 x 20 x 10 cm
  const signals: Signal[] = [];
  let neutral = ""; // the supplier's own unit named in the title ("Pack of 3 Satchets" for 3pk): fits any count of items
  // pieces in supplier units: 45 bags for 15's = 3; 15 bags for 15's = 1 (neutral); 3 for 4pk = not whole (weak)
  const pieces = (p: number, why: string, word = "") => {
    if (sup.kind !== "count") { signals.push({ units: p, why }); return; }
    if (/^pairs?$/.test(word) && n === 2) { signals.push({ units: p, why: why + " (a pair = your 2)" }); return; }
    if (p === n) { neutral = why; return; }
    if (p > n && p % n === 0) signals.push({ units: p / n, why: `${why} = ${p / n} x your ${n}` });
    else signals.push({ units: p, why: `${why} (not whole packs of your ${n})`, weak: true });
  };
  // packs or items: for a count supplier "10 pack" for 10pk is the supplier's own pack (neutral), 12-pack for 3pk = 4
  // "Refills (3) - Pack of 2" for a 3pk: one item is the supplier's unit, so "pack of 2" = 2 units (owner, 17 Dec 2026)
  const perItem = sup.kind === "count" ? new RegExp(`\\b(${PIECE})\\s*\\((\\d+)\\)`).exec(t) : null;
  const itemIsUnit = !!perItem && +perItem[2] === n;
  if (perItem) {
    if (itemIsUnit) neutral = `${perItem[2]} ${perItem[1]} an item`;
    t = t.slice(0, perItem.index) + " ".repeat(perItem[0].length) + t.slice(perItem.index + perItem[0].length);
  }
  const items = (k: number, why: string) => {
    if (sup.kind === "count" && itemIsUnit) { signals.push({ units: k, why: `${why} of your ${n}` }); return; }
    if (sup.kind === "count" && k >= n) return pieces(k, why);
    if (sup.kind === "count" && k < n) { signals.push({ units: k, why: `${why} (packs or pieces?)`, weak: true }); return; }
    signals.push({ units: k, why });
  };
  let m: RegExpExecArray | null;
  // "12 packs of 100 sheets", "9 packs of 3 (total 27 refills)"
  const packsOf = new RegExp(`\\b(\\d+)\\s*(?:packs?|boxes|bags|tubs|cartons|bundles)\\s+of\\s+(\\d+)\\s*(${PIECE})?`, "g");
  while ((m = packsOf.exec(t))) {
    const a = +m[1], b = +m[2];
    if (sup.kind === "count" && b === n) signals.push({ units: a, why: `${a} packs of ${b}` });
    else if (sup.kind === "count") pieces(a * b, `${a} packs of ${b}`, m[3] || "");
    else signals.push({ units: a * b, why: `${a} packs of ${b}` });
    t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length);
  }
  // "6 x 185ml" / "6x185 ml": 6 items of that size
  const nxMeasure = new RegExp(`\\b(\\d+)\\s*x\\s*\\d+(?:[.,]\\d+)?\\s*(?:${MEASURE})\\b`, "g");
  while ((m = nxMeasure.exec(t))) if (+m[1] >= 1 && +m[1] <= 200) signals.push({ units: +m[1], why: m[0].trim() });
  // "185ml x 6", "2.5l litre x 4", "350g citrus fresh fragrance x 2 pack"
  const measureX = new RegExp(`\\b\\d+(?:[.,]\\d+)?\\s*(?:${MEASURE})\\b[^x\\d]{0,30}?\\bx\\s*(\\d+)\\b(?!\\s*(?:${MEASURE}|${LENGTH})\\b)(?!\\s*x)`, "g");
  while ((m = measureX.exec(t))) if (+m[1] >= 1 && +m[1] <= 200) signals.push({ units: +m[1], why: m[0].trim() });
  // "12 x 10 rolls", "6 x 3 vac sacs", "12 x 60 wipes", "(6 x 4)", "3x3"
  const nxm = new RegExp(`\\b(\\d+)\\s*x\\s*(\\d+)(?![\\d.,])(?!\\s*(?:${MEASURE}|${LENGTH})\\b)(?!\\s*x\\s*\\d)\\s*(?:[a-z]+\\s+)?(${PIECE})?`, "g");
  while ((m = nxm.exec(t))) {
    const a = +m[1], b = +m[2];
    if (sup.kind === "count") {
      if (b === n) signals.push({ units: a, why: `${a} x ${b}` });
      else if (m[3]) pieces(a * b, `${a} x ${b} ${m[3]}`, m[3]);
      else signals.push({ units: a, why: `${a} x ${b} (packs of ${b}, yours is ${n})`, weak: true });
    } else signals.push({ units: a, why: `${a} x ${b} (no unit)`, weak: true });
  }
  // "30 x 20cm": 30 pieces of 20 cm, unless it reads as one item's size (pack-count lengthCount) - the page decides
  const len = /\d\s*(?:cm|mm|in|inch|inches)\s*each\b/.test(t) ? 0 : lengthCount(t); // "32 x 27 cm each": one cloth's size
  if (len > 1) signals.push({ units: n && len === n ? 1 : len, why: `${len} x length (pieces or size?)`, weak: true });
  // "3 x Zipper Bags", "2 X L'Oreal", "3x Umbro"
  const nxWord = /(?:^|[^\d.,])(\d+)\s*x\s+(?!\d)([a-z][a-z']*)/g;
  while ((m = nxWord.exec(t))) {
    if (new RegExp(`^(?:${MEASURE}|${LENGTH})$`).test(m[2])) continue;
    if (+m[1] >= 1 && +m[1] <= 100) signals.push({ units: +m[1], why: `${m[1]} x ${m[2]}` });
  }
  // "pack of 6", "multipack of 2", "lot of 6", "case of 12", "(pack of 3 satchets)", "packs-10 pair", "pack 4 x 250ml"
  const packOf = new RegExp(`\\b(?:multi-?pack|pack|packs|case|box|set|bundle|lot|tray|bulk pack)\\s*(?:of|-|:|\\()?\\s*(\\d+)\\b(?!\\s*(?:${MEASURE})\\b)\\s*(${PIECE})?`, "g");
  while ((m = packOf.exec(t))) {
    const k = +m[1];
    if (k < 1 || k > 500) continue;
    if (/^\s*x\s*\d/.test(t.slice(m.index + m[0].length - (m[2] ? m[2].length : 0)))) { signals.push({ units: k, why: `pack of ${k} x ...` }); continue; } // "multipack of 6 x 3 vac sacs"
    if (m[2]) pieces(k, `pack of ${k} ${m[2]}`, m[2]); else items(k, `pack of ${k}`);
  }
  // "6 pack", "6-pack", "(12 pack)", "10pk", "6 packs"
  const nPack = /\b(\d+)\s*-?\s*(?:pack|packs|pk|pks|multipack)\b/g;
  while ((m = nPack.exec(t))) if (+m[1] >= 1 && +m[1] <= 500) items(+m[1], `${m[1]} pack`);
  // "300ml (6)", "350g (2)": a small number in brackets right after the size
  const bracket = new RegExp(`\\d\\s*(?:${MEASURE})\\s*\\((\\d{1,2})\\)`, "g");
  while ((m = bracket.exec(t))) if (+m[1] >= 1 && +m[1] <= 48) signals.push({ units: +m[1], why: `(${m[1]}) after the size` });
  // "x 2" at the end or before a word: "75ml x 2", "x12"
  const xn = new RegExp(`(?:^|[^\\d.,a-z])x\\s*(\\d+)\\b(?!\\s*(?:${MEASURE}|${LENGTH})\\b)(?!\\s*x\\s*\\d)`, "g");
  while ((m = xn.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 12), m.index + 1);
    if (new RegExp(`\\d\\s*(?:${MEASURE})?\\s*.?$`).test(before) && !new RegExp(`(?:${MEASURE})\\s*.?$`).test(before)) continue; // "6 x 3" handled above
    if (+m[1] >= 1 && +m[1] <= 200) signals.push({ units: +m[1], why: `x ${m[1]}` });
  }
  // "12 Toilet Rolls", "45 Bags", "27 Count", "40 pairs", "(3 Refills"
  const piece = new RegExp(`\\b(\\d+)\\s*(?:[a-z]+\\s+)?(${PIECE})\\b`, "g"); // "3pc", "2pads" written together too
  while ((m = piece.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 6), m.index);
    if (/x\s*$/.test(before) || /of\s*$/.test(before)) continue; // "12 x 60 wipes", "pack of 3 sachets": read above
    const k = +m[1];
    if (k >= 1 && k <= 2000) pieces(k, `${k} ${m[2]}`, m[2]);
  }
  // word numbers: "SIX PACKS of", "twin pack", "triple pack", "duo"
  const wordPack = /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\s*-?\s*(?:packs?|x)\b/g;
  while ((m = wordPack.exec(t))) items(WORDS[m[1]], `${m[1]} pack`);
  if (/\b(?:twin|duo)\s*-?\s*packs?\b|\btwinpack\b/.test(t)) items(2, "twin pack");
  if (/\b(?:triple|trio)\s*-?\s*packs?\b/.test(t)) items(3, "triple pack");

  const strong = signals.filter((s) => !s.weak);
  const values = [...new Set(strong.map((s) => s.units))];
  if (values.length === 1) {
    const weakOther = signals.some((s) => s.weak && s.units !== values[0]);
    return { units: values[0], sure: !weakOther, counted: true, why: strong.map((s) => s.why).filter((w, i, a) => a.indexOf(w) === i).join("; ") };
  }
  if (values.length > 1) return { units: strong[0].units, sure: false, counted: true, why: `the title says ${values.join(" and ")}: ${strong.map((s) => s.why).join("; ")}` };
  const weak = signals[0];
  if (weak) return { units: weak.units, sure: false, counted: true, why: weak.why };
  if (neutral) return { units: 1, sure: true, counted: true, why: `${neutral}: one of your units` };
  // nothing counted: one item. Sure for a size in ml/g or a single; for a count size (3pk, 15's) the title should say how
  // many pieces - without that it may be one piece or one pack
  if (sup.kind === "count") return { units: 1, sure: false, counted: false, why: `no count in the title (your unit is ${n}${sup.piece ? " " + sup.piece : ""})` };
  return { units: 1, sure: true, counted: false, why: "one item (no pack count in the title)" };
}
