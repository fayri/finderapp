// Weights typed by the owner or read on the supplier's website (owner, 26 Dec 2026), see /api/product-weights.
import { realEan } from "@/lib/supplier-site";

export type SavedWeight = { kg: number; source: string }; // kg of ONE piece; 0 = looked for on the website, not there
const norm = (s: string | undefined) => String(s ?? "").toUpperCase().replace(/\s+/g, " ").trim();
export const weightKey = (p: { ean?: string; title?: string; size?: string }) => {
  const e = realEan(p.ean).replace(/^0+/, "");
  return e || `${norm(p.title)}|${norm(p.size)}`;
};

const post = (body: unknown) => fetch("/api/product-weights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
export async function loadWeights(keys: string[]): Promise<Map<string, SavedWeight>> {
  const out = new Map<string, SavedWeight>();
  for (let i = 0; i < keys.length; i += 2000) {
    try {
      const j = await post({ action: "get", keys: keys.slice(i, i + 2000) });
      if (j?.ok) for (const [k, v] of Object.entries(j.items as Record<string, SavedWeight>)) out.set(k, v);
    } catch { /* shown without them */ }
  }
  return out;
}
export const saveWeight = (key: string, w: SavedWeight | null): Promise<{ ok?: boolean; error?: string }> =>
  post(w ? { action: "set", key, ...w } : { action: "clear", key }).catch(() => ({ ok: false, error: "no connection" }));

/** The weight on a supplier's product page: "Gross Weight (kg) 4.05", "Weight: 850 g", JSON-LD weight. pack = the label
 *  says it is the whole case (gross / case / carton / shipping weight). null when there is none or no unit. */
export function weightOnPage(html: string): { kg: number; pack: boolean } | null {
  const kgOf = (n: string, unit: string) => { const v = parseFloat(n.replace(/,(?=\d{3}\b)/g, "").replace(",", ".")); return v > 0 ? (/^k/i.test(unit) ? v : v / 1000) : 0; };
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");
  const found: Array<{ kg: number; pack: boolean }> = [];
  const U = "(kgs?|kilograms?|g|gr|grams?)";
  for (const m of text.matchAll(new RegExp(`\\b((?:gross|net|case|carton|outer|shipping|pack|item|unit|product)\\s+)?weight\\s*(?:\\(\\s*${U}\\s*\\))?\\s*[:=]?\\s*(\\d+(?:[.,]\\d+)*)\\s*${U}?(?![a-z])`, "gi"))) {
    const unit = m[2] || m[4];
    if (!unit) continue;
    const kg = kgOf(m[3], unit);
    if (kg > 0 && kg < 1000) found.push({ kg, pack: /gross|case|carton|outer|shipping|pack/i.test(m[1] || "") });
  }
  const best = found.find((f) => f.pack) ?? found[0];
  if (best) return best;
  const ld = html.match(/"weight"\s*:\s*\{[^}]*?"value"\s*:\s*"?([\d.]+)"?[^}]*?"unit(?:Code|Text)"\s*:\s*"(KGM|GRM|kg|g)"/i);
  const kg = ld ? kgOf(ld[1], /k/i.test(ld[2]) ? "kg" : "g") : 0;
  return kg > 0 && kg < 1000 ? { kg, pack: false } : null;
}
