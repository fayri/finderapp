// Listings added to the matches by hand, kept in Neon (see /api/added-matches), owner 10 Dec 2026.
import type { OtherSizeListing } from "@/lib/amazon-types";
import { checkedKey, type CheckedFields } from "@/lib/checked";

export interface AddedMatch { asin: string; units: number; price: number; listing: OtherSizeListing }

const post = (body: unknown) => fetch("/api/added-matches", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

// product key -> listings added for it
export async function lookupAdded(products: CheckedFields[]): Promise<Map<string, AddedMatch[]>> {
  const out = new Map<string, AddedMatch[]>();
  const keys = [...new Set(products.map(checkedKey))];
  try {
    for (let i = 0; i < keys.length; i += 500) {
      const j = await post({ action: "lookup", keys: keys.slice(i, i + 500) });
      if (!j || !j.ok) break;
      for (const it of j.items as Array<AddedMatch & { key: string }>) {
        const list = out.get(it.key) ?? [];
        list.push({ asin: it.asin, units: it.units, price: it.price, listing: { ...it.listing, asin: it.asin } });
        out.set(it.key, list);
      }
    }
  } catch { /* shown without them; nothing is lost in the database */ }
  return out;
}
export function saveAdded(product: CheckedFields, m: AddedMatch) {
  void post({ action: "add", key: checkedKey(product), asin: m.asin, units: m.units, price: m.price, listing: m.listing }).catch(() => {});
}
export function removeAdded(product: CheckedFields, asin: string) {
  void post({ action: "remove", key: checkedKey(product), asin }).catch(() => {});
}
