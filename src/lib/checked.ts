// "Already checked" register (owner, 5 Dec 2026): a product searched on Amazon once is not searched again
// when the same supplier details come back in a later file (same EAN with the same title, size, pack and
// brand). A changed cost or photo does not count as a change. Stored in the owner's Neon Postgres through
// /api/checked; only these identifying fields are kept, no Amazon results.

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
  found: Set<string>;
  note: string; // empty when the check worked
}

export async function lookupChecked(keys: string[]): Promise<CheckedLookup> {
  const found = new Set<string>();
  try {
    for (let i = 0; i < keys.length; i += 2000) {
      const r = await fetch("/api/checked", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "lookup", keys: keys.slice(i, i + 2000) }),
        signal: AbortSignal.timeout(20_000),
      });
      const d = (await r.json()) as { ok?: boolean; found?: string[]; error?: string };
      if (!d.ok) return { found: new Set(), note: d.error || `HTTP ${r.status}` };
      for (const k of d.found ?? []) found.add(k);
    }
    return { found, note: "" };
  } catch (e) {
    return { found: new Set(), note: e instanceof Error ? e.message : String(e) };
  }
}

export async function markChecked(items: Array<CheckedFields & { status: string }>): Promise<string> {
  if (!items.length) return "";
  try {
    const r = await fetch("/api/checked", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "mark", items: items.map((p) => ({ ...p, key: checkedKey(p) })) }),
      keepalive: true,
    });
    const d = (await r.json()) as { ok?: boolean; error?: string };
    return d.ok ? "" : d.error || `HTTP ${r.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
