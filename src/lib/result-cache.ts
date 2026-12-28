// Saved results kept in this browser too (owner, 28 Dec 2026: the month's Render bandwidth was used up). A result is used
// only when the server says it is still the same one (same key and same search time), so every computer sees new searches
// at once; only what is new or changed is downloaded. Without IndexedDB (private window) everything is downloaded as before.
export interface CachedResult { result: unknown; checkedAt: number }

const STORE = "results"; // product key -> search result; "seller:<ASIN>" -> brand and seller
let opening: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      indexedDB.deleteDatabase("finder-results"); // from before the new database of 28 Dec 2026
      const r = indexedDB.open("finder-db2", 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return opening;
}

export async function cachedResults(keys: string[]): Promise<Map<string, CachedResult>> {
  const out = new Map<string, CachedResult>(), db = await open();
  if (!db || !keys.length) return out;
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE, "readonly"), s = t.objectStore(STORE);
      for (const k of keys) { const r = s.get(k); r.onsuccess = () => { if (r.result) out.set(k, r.result as CachedResult); }; }
      t.oncomplete = () => resolve(out);
      t.onerror = t.onabort = () => resolve(new Map());
    } catch { resolve(new Map()); }
  });
}

export async function keepResults(items: Map<string, CachedResult>): Promise<void> {
  const db = await open();
  if (!db || !items.size) return;
  try {
    const s = db.transaction(STORE, "readwrite").objectStore(STORE);
    for (const [k, v] of items) s.put(v, k);
  } catch { /* full or blocked: downloaded again next time */ }
}

export async function dropResults(keys: string[]): Promise<void> {
  const db = await open();
  if (!db || !keys.length) return;
  try { const s = db.transaction(STORE, "readwrite").objectStore(STORE); for (const k of keys) s.delete(k); } catch { /* ignore */ }
}
