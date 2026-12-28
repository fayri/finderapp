// "Already checked" register (owner, 5 Dec 2026): a product searched on Amazon once is not searched again
// when the same supplier details come back in a later file (same EAN with the same title, size, pack and
// brand). A changed cost or photo does not count as a change. Stored in the owner's Neon Postgres through
// /api/checked with the Amazon result, which is shown again on the next upload (owner, 5 Dec 2026: an
// interrupted run must not lose products; "Search again" on a product refreshes it).

import { cachedResults, keepResults } from "@/lib/result-cache";

export interface CheckedFields {
  ean: string;
  title: string;
  size: string;
  pack: string;
  brand: string;
}

const norm = (s: string) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();

export function checkedKey(p: CheckedFields): string {
  return [p.ean, p.title, p.size, p.pack, p.brand].map(norm).join("|");
}

export interface CheckedLookup {
  found: Map<string, { result: unknown; checkedAt: number }>; // only products with a saved result
  note: string; // empty when the check worked
}

// stamps: when each product was last searched, if just asked for (lookupSummary); else asked for here
export async function lookupChecked(allKeys: string[], stamps?: Map<string, number>): Promise<CheckedLookup> {
  const found: CheckedLookup["found"] = new Map();
  const here = await cachedResults(allKeys);
  if (here.size) {
    const now = stamps ?? (await lookupSummary([...here.keys()])).found;
    for (const [k, v] of here) if (now.get(k) === v.checkedAt) found.set(k, v);
  }
  const keys = allKeys.filter((k) => !found.has(k)), fresh: CheckedLookup["found"] = new Map();
  // 4 requests at a time (owner, 24 Dec 2026: loading 1,663 saved results one batch after another took ~30 s)
  const chunks: string[][] = [];
  for (let i = 0; i < keys.length; i += 200) chunks.push(keys.slice(i, i + 200));
  let note = "";
  const one = async (chunk: string[]) => {
    const r = await fetch("/api/checked", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "lookup", keys: chunk }),
      signal: AbortSignal.timeout(45_000),
    });
    const d = (await r.json()) as { ok?: boolean; saved?: Array<{ key: string; result: unknown; checkedAt: number }>; error?: string };
    if (!d.ok) { note = d.error || `HTTP ${r.status}`; return; }
    for (const s of d.saved ?? []) { const v = { result: s.result, checkedAt: s.checkedAt }; found.set(s.key, v); fresh.set(s.key, v); }
  };
  try {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, async () => { while (next < chunks.length && !note) await one(chunks[next++]); }));
    void keepResults(fresh);
    return note ? { found: new Map(), note } : { found, note: "" };
  } catch (e) {
    return { found: new Map(), note: e instanceof Error ? e.message : String(e) };
  }
}

/** Which keys have a saved result, and when (no results, so 1,663 products come back in under a second). */
export async function lookupSummary(keys: string[]): Promise<{ found: Map<string, number>; note: string }> {
  const found = new Map<string, number>();
  try {
    for (let i = 0; i < keys.length; i += 2000) {
      const r = await fetch("/api/checked", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "summary", keys: keys.slice(i, i + 2000) }), signal: AbortSignal.timeout(30_000) });
      const d = (await r.json()) as { ok?: boolean; saved?: Array<{ key: string; checkedAt: number }>; error?: string };
      if (!d.ok) return { found: new Map(), note: d.error || `HTTP ${r.status}` };
      for (const s of d.saved ?? []) found.set(s.key, s.checkedAt);
    }
    return { found, note: "" };
  } catch (e) {
    return { found: new Map(), note: e instanceof Error ? e.message : String(e) };
  }
}

// `result` is the search result as the extension returned it, so a later upload can show it without searching again.
export async function markChecked(items: Array<CheckedFields & { status: string; result: unknown }>): Promise<string> {
  if (!items.length) return "";
  try {
    const r = await fetch("/api/checked", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "mark", items: items.map((p) => ({ ...p, key: checkedKey(p) })) }),
    });
    const d = (await r.json()) as { ok?: boolean; error?: string };
    return d.ok ? "" : d.error || `HTTP ${r.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
