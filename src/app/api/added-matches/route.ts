// Listings you added to the matches by hand ("Add as a match" from Other sizes / Other variants, owner 10 Dec 2026),
// kept so they are back in their place (Profitable, Not profitable…) the next time the file is loaded or searched.
// Keyed by the product (same key as /api/checked: EAN, title, size, pack, brand) and the ASIN.
//   POST {action:"lookup", keys:[...]}                         -> {ok, items:[{key, asin, units, price, listing, addedAt}]}
//   POST {action:"add", key, asin, units, price, listing}      -> {ok}
//   POST {action:"remove", key, asin}                          -> {ok}   ("move back")
import { dbUrl, keyHash, sql } from "@/lib/db";

export const maxDuration = 30;
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const asinOk = (a: unknown) => /^[A-Z0-9]{10}$/.test(String(a ?? ""));

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database" });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  try {
    const { q, ready: init } = sql();
    await init;
    if (b.action === "lookup") {
      const keys = (Array.isArray(b.keys) ? b.keys : []).slice(0, 2000).map((k) => str(k, 600));
      if (!keys.length) return Response.json({ ok: true, items: [] });
      const byHash = new Map(keys.map((k) => [keyHash(k), k]));
      const rows = (await q`select encode(m.product_key, 'hex') as product_key, m.asin, m.units, m.price, m.listing, m.added_at
        from unnest(${[...byHash.keys()]}::text[]) x(h) join finder.added_matches m on m.product_key = decode(x.h, 'hex')`) as Array<{
        product_key: string; asin: string; units: number; price: string | number | null; listing: unknown; added_at: string | Date }>;
      return Response.json({ ok: true, items: rows.map((r) => ({ key: byHash.get(r.product_key), asin: r.asin, units: r.units, price: r.price == null ? 0 : Number(r.price),
        listing: r.listing, addedAt: new Date(r.added_at).getTime() })) });
    }
    if (b.action === "add") {
      if (!asinOk(b.asin) || !b.key) return Response.json({ ok: false, error: "Bad item." }, { status: 400 });
      const units = Math.max(1, Math.min(1000, Math.floor(Number(b.units) || 1)));
      const price = Number(b.price) > 0 ? Number(b.price) : null;
      const l = (b.listing ?? {}) as Record<string, unknown>;
      const listing = JSON.stringify({ asin: str(b.asin, 10), title: str(l.title, 500), url: str(l.url, 500), image: str(l.image, 500),
        price: str(l.price, 40), titleHit: Number(l.titleHit) || 0, bought: l.bought == null ? undefined : str(l.bought, 80) });
      await q`insert into finder.added_matches (product_key, asin, units, price, listing) values (decode(${keyHash(str(b.key, 600))}, 'hex'), ${str(b.asin, 10)}, ${units}, ${price}, ${listing}::jsonb)
        on conflict (product_key, asin) do update set units = excluded.units, price = excluded.price, listing = excluded.listing, added_at = now()`;
      return Response.json({ ok: true });
    }
    if (b.action === "remove") {
      await q`delete from finder.added_matches where product_key = decode(${keyHash(str(b.key, 600))}, 'hex') and asin = ${str(b.asin, 10)}`;
      return Response.json({ ok: true });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
