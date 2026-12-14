// Items in an Amazon listing from its title, same rules as the extension's packCount (extension/runner.js).
// "6 × 185 ml", "6✕185ml", "6X185", "185ml x 6", "Pack of 6", "6-pack", "2 X L'Oreal …" (owner, 12 Dec 2026: the ×
// sign was not read, so a 6-pack was costed as one item), "Bacofoil 3 x Zipper Bags" (owner, 14 Dec 2026: a number,
// x, then a word anywhere in the title). "30 x 20 cm" is a size, not 30 items.
export const timesToX = (title: string) => String(title || "").replace(/\s*[×✕✖⨯]\s*/g, " x ");

export function packCountOf(title: string): number {
  const t = timesToX(title).toLowerCase();
  const m = t.match(/pack of (\d+)/) || t.match(/(\d+)\s*x\s*\d+(?:[.,]\d+)?(?!\s*(?:cm|mm|m|in|inch|inches|")\b)(?![\d.,])/)
    || t.match(/\d+(?:\.\d+)?\s*(?:ml|g|l|kg)\s*x\s*(\d+)/) || t.match(/(\d+)\s*-?\s*pack\b/) || t.match(/(?:^|[^\d.,])(\d+)\s*x\s+[a-z]/)
    || t.match(/\bx\s*(\d+)\b(?!\s*(?:cm|mm|m|in|inch|inches)\b)/);
  return m ? +m[1] : 1;
}

// Titles older extensions read as 1 item: a multiplication sign (before 1.8.1), or "3 x Word" (before 1.8.2)
export const missedByOldReader = (title: string) => /[×✕✖⨯]/.test(title || "") || /(?:^|[^\d.,])\d+\s*x\s+[a-z]/i.test(title || "");
// "3 x Word": always N units of the product, whatever the supplier's size
export const nTimesWord = (title: string) => { const m = timesToX(title).match(/(?:^|[^\d.,])(\d+)\s*x\s+[a-z]/i); return m ? +m[1] : 0; };
