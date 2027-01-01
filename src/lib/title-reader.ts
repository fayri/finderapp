// Title reader (owner, 15 Dec 2026): reads how many of the supplier's units one Amazon listing holds from its title, and
// says whether it is SURE. Only titles it is not sure about go to the AI (free Gemini first), so most listings cost no AI
// request at all. Patterns: "6 x 185ml", "185ml x 6", "Pack of 6", "6-pack", "(6)", "3 x Zipper Bags (45 Bags)",
// "12 packs of 100 sheets", "12 x 10 rolls", "6 x 3 Vac Sacs", "(Pack of 3 Satchets)", "24 rolls (6 x 4)", "Twin pack".
// Every number found is turned into the supplier's units; one answer = sure, two different answers = not sure (AI).
import { lengthCount, plainLetters, timesToX } from "./pack-count";
import { measures, type Measure } from "./unit-size";

// counted: the text names a count (false = "one item" only because nothing was counted)
export type TitleRead = { units: number; sure: boolean; why: string; counted: boolean; atLeast?: number; twice?: true }; // twice: "10 SPONGE SCOURERS PK10", one pack or ten?

const MEASURE = "ml|cl|l|ltr|litre|litres|liter|liters|g|gr|grams?|kg|oz|fl\\s?oz";
const LENGTH = "cm|mm|m|in|inch|inches|metres?|meters?|\"";
// Words that count pieces inside a pack (sachets, rolls, wipes...): "45 Bags" for a 15's supplier = 3 units
const PIECE = "bags?|sheets?|wipes?|rolls?|tablets?|tabs|pods?|capsules?|caps|pads?|cloths?|sponges?|scourers?|sachets?|satchets?|sacs?|liners?|towels?|pieces?|pcs|pc|count|ct|bars?|refills?|washes|blades?|pairs?|cubes?|sticks?|tea\\s?bags|plates?|cups?|napkins?|tissues?|balls?|discs?|strips?|units?|items?|bottles?|cans?|tins?|boxes|jars?";
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20, twentyfour: 24 };

// "3 SCENTS" is ONE refill that changes between 3 scents, not 3 pieces: "3x Perfect Scents 3 Scents Refill, 20ml per pack" (31 Dec 2026)
type Size = { kind: "count"; n: number; piece: string } | { kind: "measure" } | { kind: "single" };
// "15's", "10pk", "3pk", "60's", "100 sheets", "2pads", "12 count" -> count; "500ml", "2.5L", "350g" -> measure; "SINGLE" -> single
export function supplierSizeOf(size: string): Size {
  const s = String(size || "").trim().toLowerCase();
  const c = s.match(new RegExp(`^(\\d+)\\s*(?:'?s|pk|packs?|x|w|wash|fill|shts?|sht|sh|${PIECE})?$`)); // "116w" washes, "70fill" tissues (Regal sheet)
  if (c && +c[1] > 1) return { kind: "count", n: +c[1], piece: (s.match(new RegExp(`(${PIECE})$`)) || [""])[0] };
  if (new RegExp(`\\d\\s*(?:${MEASURE})\\b`).test(s)) return { kind: "measure" };
  return { kind: "single" };
}

type Signal = { units: number; why: string; weak?: boolean };

/** A supplier size that is a multipack itself: "2x45g", "4 x 90g", "2X250ML" -> 2 / 4 pieces of that size in ONE unit. */
export function multipackOf(size: string): { k: number; each: Measure } | null {
  const m = timesToX(size || "").toLowerCase().trim().match(/^(\d+)\s*x\s*(\d.*)$/);
  const each = m && +m[1] > 1 ? measures(m[2])[0] : undefined;
  return m && each ? { k: +m[1], each } : null;
}

// Multipack sizes (owner, 26 Dec 2026: "fix the pack mismatch, it is very irritating"): Dettol 2x100g, Imperial Leather
// 4x90g. "2 x 100g" on Amazon is ONE of yours, "24 x 45g" is 12 of your 2x45g, "6 x Twin Pack" is 6. What can mean
// single pieces or whole multipacks ("Pack of 6 ... 45g") is not sure: the AI or your own eye decides.
function readMultipack(title: string, { k, each }: { k: number; each: Measure }): TitleRead {
  let t = ` ${timesToX(title).toLowerCase().replace(/[–—]/g, "-").replace(/\b\d+\s*-?\s*in\s*-?\s*\d+\b/g, " ").replace(/\b\d+(?:\.\d+)?\s*%/g, " ").replace(/\s+/g, " ")} `;
  const yours = `${k} x your piece`;
  const is = (text: string, value: number) => measures(text).some((m) => m.kind === each.kind && Math.abs(m.value - value) <= value * 0.05);
  const take = (re: RegExp, use: (m: RegExpMatchArray) => boolean) => { t = t.replace(re, (...a) => (use(a as unknown as RegExpMatchArray) ? " ; " : a[0])); };
  const M = `\\d+(?:[.,]\\d+)?\\s*(?:${MEASURE}|sheets?|shts?)\\b`;
  const units: Array<[number, string]> = [], pieces: Array<[number, string]> = [], packs: Array<[number, string]> = [], times: Array<[number, string]> = [];
  let named = "", single = false;
  const count = (n: number, text: string, size: string) => {
    if (is(size, each.value * k)) { units.push([n, text]); named = text; return true; } // "6 x 90g" for 2x45g
    if (!is(size, each.value)) return false;
    if (n === k) named = text; else pieces.push([n, text]);
    return true;
  };
  // "3 x 4 x 100g", "3 x (4 x 100g)", "4 x 100g x 3"
  take(new RegExp(`(\\d+)\\s*x\\s*\\(?\\s*(\\d+)\\s*x\\s*(${M})`, "g"), (m) => { if (!is(m[3], each.value)) return false; if (+m[2] === k) units.push([+m[1], m[0].trim()]); else if (+m[1] === k) units.push([+m[2], m[0].trim()]); else pieces.push([+m[1] * +m[2], m[0].trim()]); named = m[0].trim(); return true; });
  take(new RegExp(`(\\d+)\\s*x\\s*(${M})\\)?\\s*x\\s*(\\d+)\\b`, "g"), (m) => { if (+m[1] !== k || !is(m[2], each.value)) return false; units.push([+m[3], m[0].trim()]); named = m[0].trim(); return true; });
  take(new RegExp(`(\\d+)\\s*x\\s*(${M})`, "g"), (m) => count(+m[1], m[0].trim(), m[2]));
  take(new RegExp(`(${M})\\s*x\\s*(\\d+)\\b`, "g"), (m) => count(+m[2], m[0].trim(), m[1]));
  take(new RegExp(M, "g"), (m) => { if (is(m[0], each.value * k)) { named ||= m[0].trim(); return true; } if (is(m[0], each.value)) single = true; return true; });
  // "Pack 3 x 4 Stickers", "12 x 2 Pack", "9 x 2 bars": packs of yours, no weight named
  take(/\b(\d+)\s*x\s*(\d+)\b(?!\s*(?:cm|mm|in|inch)\b)/g, (m) => { if (+m[2] !== k) return false; units.push([+m[1], m[0].trim()]); named = m[0].trim(); return true; });
  // "3 packs of 4" = 3 of your 4x...; "pack of 4", "4 pack", "4pk"; "3 x Dettol"
  take(/\b(\d+)\s*(?:packs?|boxes|cases)\s+of\s+(\d+)\b/g, (m) => { if (+m[2] === k) { units.push([+m[1], m[0].trim()]); named = m[0].trim(); } else pieces.push([+m[1] * +m[2], m[0].trim()]); return true; });
  const word = k === 2 ? /\b(?:twin|duo|double|dual)(?:\s*-?\s*packs?)?\b/g : k === 3 ? /\b(?:triple|trio)(?:\s*-?\s*packs?)?\b/g : k === 4 ? /\bquad(?:\s*-?\s*packs?)?\b/g : null;
  if (word) take(word, (m) => { named ||= m[0].trim(); return true; });
  take(new RegExp(`(?:^|[^\\d.,])(\\d+)\\s*x\\s+(?=[a-z;])`, "g"), (m) => { times.push([+m[1], m[0].trim()]); return true; });
  take(/\b(?:multi-?pack|packs?|case|box|set|bundle|lot)\s*(?:of|-|:|\()\s*(\d+)\b/g, (m) => { packs.push([+m[1], m[0].trim()]); return true; });
  take(/\b(\d+)\s*-?\s*(?:packs?|pk|pks|multi-?packs?)\b/g, (m) => { packs.push([+m[1], m[0].trim()]); return true; });
  take(/\b(two|three|four|six|eight|ten|twelve)\s*-?\s*packs?\b/g, (m) => { packs.push([WORDS[m[1]], m[0].trim()]); return true; });
  take(/(?:^|[^\d.a-z])x\s*(\d+)\b/g, (m) => { times.push([+m[1], m[0].trim()]); return true; });
  take(new RegExp(`\\b(\\d+)\\s*(?:[a-z]+\\s+)?(?:${PIECE}|blocks?|soaps?|bottles?|tubes?)\\b`, "g"), (m) => { if (+m[1] % k === 0) pieces.push([+m[1], m[0].trim()]); return true; }); // "Max Flush 5 Rim Block": a name, not 5 pieces
  const said = [...units, ...times, ...pieces, ...packs].map(([, w]) => w);
  const done = (u: number, sure: boolean, why: string): TitleRead => ({ units: u, sure, counted: true, why });
  const agree = (u: number, list: Array<[number, string]>) => list.every(([n]) => n === u || n === u * k || n === k);
  const set = [...new Set(units.map(([n]) => n))];
  if (set.length) return done(set[0], set.length === 1 && agree(set[0], [...times, ...pieces, ...packs]), `${units.map(([, w]) => w).join("; ")} = ${set[0]} of your ${yours}`);
  const p = [...new Set(pieces.map(([n]) => n))].filter((n) => n !== k);
  if (p.length) {
    const whole = p[0] % k === 0, u = whole ? p[0] / k : Math.max(1, Math.round(p[0] / k));
    return done(u, whole && p.length === 1 && agree(u, [...times, ...packs]), whole ? `${pieces.map(([, w]) => w).join("; ")} = ${u} x your ${k}` : `${p[0]} pieces are not whole packs of your ${k}`);
  }
  if (pieces.length) named ||= pieces[0][1]; // "4 bars" for 4x90g
  const all = [...new Set([...times, ...packs].map(([n]) => n))];
  if (named) {
    if (times.length === 1 && agree(times[0][0], packs)) return done(times[0][0], true, `${times[0][1]} of ${named}`); // "2 x Dettol ... Twin Pack"
    const more = all.filter((n) => n !== k);
    if (!more.length) return done(1, !(packs.length && word && /twin|duo|triple|trio|quad/.test(named) && /\bof\b/.test(packs[0][1])), `${named}: one of your units`);
    return done(more[0], more.length === 1, `${more[0]} packs of ${named}`);
  }
  if (all.length === 1 && all[0] === k) return done(1, true, `${said[0]}: one of your units`);
  if (all.length) return done(all[0], false, `${said.join("; ")}: single pieces or packs of ${k}?`);
  return { units: 1, sure: false, counted: false, why: single ? `one piece, or one of your ${k}-packs?` : `no count in the title (your unit is a pack of ${k})` };
}

export function readTitle(title0: string, supplierSize: string): TitleRead {
  const title = plainLetters(title0);
  const multi = multipackOf(supplierSize);
  if (multi) return readMultipack(title, multi);
  const sup = supplierSizeOf(supplierSize);
  const n = sup.kind === "count" ? sup.n : 0;
  let t = " " + timesToX(title).toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ") + " ";
  t = t.replace(/\b\d+\s*-?\s*in\s*-?\s*\d+\b/g, " ") // "2-in-1"
    .replace(/\b\d+(?:\.\d+)?\s*%/g, " ") // "99.9%", "+50%"
    .replace(/\b\d+\s*(?:h|hr|hrs|hours?|days?|weeks?|months?|years?|yrs?|ply|spf|watts?|w|v|°c?)\b/g, " ")
    .replace(/(\d)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*\d+(?:\.\d+)?\s*(?:cm|mm|m|in|inch|inches)\b/g, " "); // 30 x 20 x 10 cm
  const signals: Signal[] = [];
  let packOfYours = "", saidYours = ""; // "Pack of 10" and, apart from it, "10pk" / "10 scourers": see the end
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
  const packOf = new RegExp(`\\b(?:multi-?pack|pack|packs|pks?|case|box|set|bundle|lot|tray|bulk pack)\\s*(?:of|-|:|\\()?\\s*(\\d+)\\b(?!\\s*(?:${MEASURE})\\b)\\s*(${PIECE})?`, "g");
  while ((m = packOf.exec(t))) {
    const k = +m[1];
    if (k < 1 || k > 500) continue;
    if (/^\s*x\s*\d/.test(t.slice(m.index + m[0].length - (m[2] ? m[2].length : 0)))) { signals.push({ units: k, why: `pack of ${k} x ...` }); continue; } // "multipack of 6 x 3 vac sacs"
    if (m[2]) pieces(k, `pack of ${k} ${m[2]}`, m[2]); else { items(k, `pack of ${k}`); if (n > 1 && k === n) packOfYours = `pack of ${k}`; }
  }
  // "6 pack", "6-pack", "(12 pack)", "10pk", "6 packs"
  const nPack = /\b(\d+)\s*-?\s*(?:pack|packs|pk|pks|multipack)\b/g;
  while ((m = nPack.exec(t))) if (+m[1] >= 1 && +m[1] <= 500) { items(+m[1], `${m[1]} pack`); if (n > 1 && +m[1] === n) saidYours = `${m[1]} pack`; }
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
    if (k >= 1 && k <= 2000) { pieces(k, `${k} ${m[2]}`, m[2]); if (n > 1 && k === n) saidYours ||= `${k} ${m[2]}`; }
  }
  // word numbers: "SIX PACKS of", "twin pack", "triple pack", "duo"
  const wordPack = /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\s*-?\s*(?:packs?|x)\b/g;
  while ((m = wordPack.exec(t))) items(WORDS[m[1]], `${m[1]} pack`);
  if (/\b(?:twin|duo)\s*-?\s*packs?\b|\btwinpack\b/.test(t)) items(2, "twin pack");
  if (/\b(?:triple|trio)\s*-?\s*packs?\b/.test(t)) items(3, "triple pack");

  // "10s ... PK10", "Sponge Scourer 5S PK10" (owner's product 139, 1 Jan 2027): a pack of 10 of something that is 10 or 5 itself
  const each = n > 1 && packOfYours ? +(/\b(\d{1,3})\s*'?s\b/.exec(t)?.[1] ?? 0) : 0;
  if (each === n) saidYours ||= `${each}s`;
  else if (each > 1 && !signals.length) return { units: each, atLeast: each, twice: true, sure: false, counted: true, why: `packs of ${n} with ${each} in each? That is another size than your ${n}` };
  const strong = signals.filter((s) => !s.weak);
  const values = [...new Set(strong.map((s) => s.units))];
  if (values.length === 1) {
    const weakOther = signals.some((s) => s.weak && s.units !== values[0]);
    return { units: values[0], sure: !weakOther, counted: true, why: strong.map((s) => s.why).filter((w, i, a) => a.indexOf(w) === i).join("; ") };
  }
  if (values.length > 1) return { units: strong[0].units, sure: false, counted: true, why: `the title says ${values.join(" and ")}: ${strong.map((s) => s.why).join("; ")}` };
  const weak = signals[0];
  if (weak) return { units: weak.units, sure: false, counted: true, why: weak.why };
  // "Sponge Scourers 10pk (Pack of 10)" for your 10pk (owner, 28 Dec 2026): one pack said twice, or ten packs of ten? Not sure:
  // the product page, the AI or your eye decides. Counted as one it could show ten times too little cost.
  if (packOfYours && saidYours) return { units: 1, atLeast: n, twice: true, sure: false, counted: true, why: `"${saidYours}" and "${packOfYours}": one pack said twice, or ${n} packs of ${n}?` };
  // "Kitchen Towel 4-Pack Paper Rolls | Strong & Functional (48)" for your 4pk (owner's shortlist, 30 Dec 2026: £17.00 for 48 rolls was
  // costed as one pack of 4, a profit of £8.54): a number alone in brackets at the end is probably the whole count. Not sure:
  // the product page, the AI or your eye decides; until then the bigger count is costed, never the smaller
  const end = +(/\((\d{1,3})\)\s*$/.exec(t)?.[1] ?? 0);
  if (end > 1 && end <= 200 && (n ? end > n && end % n === 0 : !signals.length)) return { units: n ? end / n : end, atLeast: n ? end / n : end, sure: false, counted: true, why: `(${end}) at the end of the title${n ? ` = ${end / n} x your ${n}` : ""}: how many are in it?` };
  if (neutral) return { units: 1, sure: true, counted: true, why: `${neutral}: one of your units` };
  // nothing counted: one item. Sure for a size in ml/g or a single; for a count size (3pk, 15's) the title should say how
  // many pieces - without that it may be one piece or one pack
  if (sup.kind === "count") return { units: 1, sure: false, counted: false, why: `no count in the title (your unit is ${n}${sup.piece ? " " + sup.piece : ""})` };
  return { units: 1, sure: true, counted: false, why: "one item (no pack count in the title)" };
}
