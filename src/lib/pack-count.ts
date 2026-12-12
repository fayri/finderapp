// Items in an Amazon listing from its title, same rules as the extension's packCount (extension/runner.js).
// "6 × 185 ml", "6✕185ml", "6X185", "185ml x 6", "Pack of 6", "6-pack", "2 X L'Oreal …" (owner, 12 Dec 2026: the ×
// sign was not read, so a 6-pack was costed as one item). "30 x 20 cm" is a size, not 30 items.
export const timesToX = (title: string) => String(title || "").replace(/\s*[×✕✖⨯]\s*/g, " x ");

export function packCountOf(title: string): number {
  const t = timesToX(title).toLowerCase();
  const m = t.match(/pack of (\d+)/) || t.match(/(\d+)\s*x\s*\d+(?:[.,]\d+)?(?!\s*(?:cm|mm|m|in|inch|inches|")\b)(?![\d.,])/)
    || t.match(/\d+(?:\.\d+)?\s*(?:ml|g|l|kg)\s*x\s*(\d+)/) || t.match(/(\d+)\s*-?\s*pack\b/) || t.match(/^(\d+)\s*x\s+[a-z]/)
    || t.match(/\bx\s*(\d+)\b(?!\s*(?:cm|mm|m|in|inch|inches)\b)/);
  return m ? +m[1] : 1;
}

// Titles the extension before 1.8.1 read as 1 item: a multiplication sign, or "2 X Brand …" at the start
export const missedByOldReader = (title: string) => /[×✕✖⨯]/.test(title || "") || /^\s*\d+\s*x\s+[a-z]/i.test(title || "");
