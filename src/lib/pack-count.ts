// Items in an Amazon listing from its title, same rules as the extension's packCount (extension/runner.js).
// "6 × 185 ml", "6✕185ml", "6X185", "185ml x 6", "Pack of 6", "6-pack", "2 X L'Oreal …" (owner, 12 Dec 2026: the ×
// sign was not read, so a 6-pack was costed as one item), "Bacofoil 3 x Zipper Bags" (owner, 14 Dec 2026: a number,
// x, then a word anywhere in the title). "30 x 20 cm" = 30 pieces of 20 cm, unless it reads as a measurement (lengthCount).
// "x2 L'Oreal ... 300ml" (QA round, 31 Dec 2026): the L of L'Oreal was read as litres, so a pack of 2 was costed as 1
export const timesToX = (title: string) => String(title || "").replace(/\b(l)['\u2019`](?=[a-z])/gi, "$1").replace(/\s*[×✕✖⨯]\s*/g, " x ");

// "30 x 20cm" (owner, 14 Dec 2026): usually 30 pieces of 20 cm. Read as a measurement instead when it has three sides
// ("30 x 20 x 10 cm"), follows a size word ("Size: 50 x 70 cm", "Dimensions", "approx"), or both sides are 40 cm or
// more (a 50 x 70 cm tea towel, a 70 x 140 cm bath towel), or the first number is 50+ with a similar second one
// ("200x150mm" bags). "100 x 20cm" cable ties and "100 x 4mm" screws stay counts. Same rule as the extension (runner.js lengthCount).
export function lengthCount(text: string): number {
  const t = timesToX(text).toLowerCase();
  const re = /(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(cm|mm|m|in|inch|inches|")(?![a-z])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 25), m.index), after = t.slice(m.index + m[0].length, m.index + m[0].length + 8);
    if (/\d\s*x\s*$/.test(before) || /^\s*x\s*\d/.test(after)) continue; // three sides
    if (/(size|dimension|dimensions|measures?|measuring|approx\.?|approximately|w\s*x\s*h|l\s*x\s*w)\W*$/.test(before)) continue;
    const cm = ({ cm: 1, mm: 0.1, m: 100, in: 2.54, inch: 2.54, inches: 2.54, '"': 2.54 } as Record<string, number>)[m[3]] || 1;
    const a = +m[1], b = +m[2];
    if (a * cm >= 40 && b * cm >= 40) continue;
    if (a >= 50 && b >= a * 0.5) continue; // "(200x150mm)": two sides of one thing, not 200 pieces
    if (!Number.isInteger(a) || a < 2) continue;
    return a;
  }
  return 0;
}

export function packCountOf(title: string): number {
  const t = timesToX(title).toLowerCase();
  const len = lengthCount(t);
  const m = t.match(/pack of (\d+)/) || t.match(/(\d+)\s*x\s*\d+(?:[.,]\d+)?(?!\s*(?:cm|mm|m|in|inch|inches|")\b)(?![\d.,])(?!\s*x\s*\d)/)
    || (len ? [String(len), String(len)] : null)
    || t.match(/\d+(?:\.\d+)?\s*(?:ml|g|l|kg)\s*x\s*(\d+)/) || t.match(/(\d+)\s*-?\s*pack\b/) || t.match(/(?:^|[^\d.,])(\d+)\s*x\s+[a-z]/)
    || t.match(/\bx\s*(\d+)\b(?!\s*(?:cm|mm|m|in|inch|inches)\b)(?!\s*x\s*\d)/);
  return m ? +m[1] : 1;
}

// "N x M cm/mm/in": a count of pieces or two sides of one thing; the product page's "Number of items" decides
// Letters of other alphabets that look like ours (30 Dec 2026): a seller writes "(Two Pack)" with Cyrillic letters, so no rule could
// read it and a pack of 2 was costed as 1. Only in words that also hold, or stand next to, Latin text: every Amazon UK title. Also
// invisible characters and full-width letters.
const LOOK = Object.fromEntries([..."\u0430\u0435\u043e\u0440\u0441\u0445\u0443\u0456\u0455\u0458\u0501\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0425\u0423\u0406\u0405\u0408\u043a\u0391\u0392\u0395\u0396\u0397\u0399\u039a\u039c\u039d\u039f\u03a1\u03a4\u03a5\u03a7\u03bf"].map((c, i) => [c, "aeopcxyisjdABEKMHOPCTXYISJkABEZHIKMNOPTYXo"[i]]));
export const plainLetters = (t: string) => (/[^\x00-\x7f]/.test(t) ? t.normalize("NFC").replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "").replace(/[\u0370-\u052f]/g, (c) => LOOK[c] ?? c) : t);
export const lengthPair = (title: string) => /\d\s*x\s*\d+(?:[.,]\d+)?\s*(?:cm|mm|m|in|inch|inches|")(?![a-z])/.test(timesToX(title).toLowerCase());

// Titles older extensions read as 1 item: a multiplication sign (before 1.8.1), or "3 x Word" (before 1.8.2)
export const missedByOldReader = (title: string) => /[×✕✖⨯]/.test(title || "") || /(?:^|[^\d.,])\d+\s*x\s+[a-z]/i.test(title || "");
// "3 x Word": always N units of the product, whatever the supplier's size
export const nTimesWord = (title: string) => { const m = timesToX(title).match(/(?:^|[^\d.,])(\d+)\s*x\s+[a-z]/i); return m ? +m[1] : 0; };

// "3 x 3 Vac Sacs" for a supplier size of 3pk: 3 packs of the supplier's 3 (owner, 14 Dec 2026). 0 when it does not apply.
export function packsOfSupplierCount(title: string, supplierCountN: number): number {
  if (!supplierCountN) return 0;
  const m = timesToX(title).toLowerCase().match(/(\d+)\s*x\s*(\d+)(?![\d.,])(?!\s*(?:cm|mm|m|in|inch|inches|"|ml|cl|l|ltr|litres?|g|kg|oz)\b)/);
  return m && +m[2] === supplierCountN ? +m[1] : 0;
}
