// "Already checked" register in the owner's Neon Postgres (owner, 5 Dec 2026). Set DATABASE_URL (Neon
// connection string) in Render. Without it the page simply searches every product, as before.
//   POST {action:"lookup", keys:[...]}  -> {ok, saved:[{key, result, checkedAt}]} (products searched before, with their result)
//   POST {action:"summary", keys:[...]} -> {ok, saved:[{key, checkedAt}]} (which were searched and when; up to 2,000 keys)
//   POST {action:"mark", items:[{key, ean, title, size, pack, brand, status, result}]} -> {ok}
//   POST {action:"forget", items:[{key, ean}]} -> {ok, keys}  (removes the saved Amazon results of products Regal itself says it does not have)
// A product recorded without a result (before results were saved) is not returned, so it is searched again.
import { dbUrl, keyHash, pack, sql, unpack } from "@/lib/db";
import { sureNotListed } from "@/lib/regal-cache";

export const maxDuration = 30;



const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);

export async function GET() {
  return Response.json({ ok: true, enabled: Boolean(dbUrl()) });
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database: add DATABASE_URL (Neon) in Render." });
  let body: { action?: string; keys?: unknown; items?: unknown };
  try { body = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  try {
    const { q, ready: init } = sql();
    await init;
    // Which products have a saved result and when (no results: tiny, for 2,000 keys at once) (owner, 24 Dec 2026: fast Load file)
    if (body.action === "summary") {
      const keys = (Array.isArray(body.keys) ? body.keys : []).slice(0, 2000).map((k) => str(k, 1000));
      if (!keys.length) return Response.json({ ok: true, saved: [] });
      const byHash = new Map(keys.map((k) => [keyHash(k), k]));
      const rows = (await q`select encode(p.key, 'hex') as h, p.searched_at as checked_at from unnest(${[...byHash.keys()]}::text[]) x(h) join finder.products p on p.key = decode(x.h, 'hex')
        where p.result is not null`) as Array<{ h: string; checked_at: string | Date }>;
      return Response.json({ ok: true, saved: rows.map((r) => ({ key: byHash.get(r.h), checkedAt: new Date(r.checked_at).getTime() })) });
    }
    if (body.action === "lookup") {
      const keys = (Array.isArray(body.keys) ? body.keys : []).slice(0, 500).map((k) => str(k, 1000));
      if (!keys.length) return Response.json({ ok: true, saved: [] });
      const byHash = new Map(keys.map((k) => [keyHash(k), k]));
      const rows = (await q`select encode(p.key, 'hex') as h, encode(p.result, 'base64') as z, p.searched_at as checked_at
        from unnest(${[...byHash.keys()]}::text[]) x(h) join finder.products p on p.key = decode(x.h, 'hex') where p.result is not null`) as Array<{ h: string; z: string; checked_at: string | Date }>;
      return Response.json({ ok: true, saved: rows.map((r) => ({ key: byHash.get(r.h), result: unpack(r.z), checkedAt: new Date(r.checked_at).getTime() })) });
    }
    if (body.action === "forget") {
      const items = ((Array.isArray(body.items) ? body.items : []) as Array<Record<string, unknown>>).slice(0, 500).map((i) => ({ key: str(i.key, 1000), ean: str(i.ean, 14) })).filter((i) => i.key && /^\d{8,14}$/.test(i.ean));
      const sure = await sureNotListed([...new Set(items.map((i) => i.ean))]), gone = items.filter((i) => sure.has(i.ean) && i.key.replace(/^0+/, "").startsWith(i.ean.replace(/^0+/, "")));
      if (gone.length) await q`delete from finder.products where key in (select decode(h, 'hex') from unnest(${gone.map((i) => keyHash(i.key))}::text[]) as x(h))`;
      return Response.json({ ok: true, keys: gone.map((i) => i.key) });
    }
    if (body.action === "mark") {
      const items = (Array.isArray(body.items) ? body.items : []).slice(0, 500) as Array<Record<string, unknown>>;
      const cleanAll = items.map((i) => ({
        key: str(i.key, 1000), ean: str(i.ean, 40), title: str(i.title, 240), size: str(i.size, 80),
        pack: str(i.pack, 40), brand: str(i.brand, 120), status: str(i.status, 20),
        result: (() => { const s = JSON.stringify(i.result ?? null); return s.length <= 400_000 ? s : "null"; })(),
      })).filter((i) => i.key);
      // one row per key (a key twice in one insert would make Postgres refuse the whole statement)
      const clean = [...new Map(cleanAll.map((i) => [i.key, i])).values()];
      if (!clean.length) return Response.json({ ok: true, marked: 0 });
      const col = (k: keyof (typeof clean)[number]) => clean.map((i) => i[k]);
      await q`insert into finder.products (key, ean, title, size, pack, brand, status, result, searched_at)
        select decode(k, 'hex'), e, t, s, p, b, st, decode(nullif(r, ''), 'base64'), now()
        from unnest(${clean.map((i) => keyHash(i.key))}::text[], ${col("ean")}::text[], ${col("title")}::text[], ${col("size")}::text[],
                    ${col("pack")}::text[], ${col("brand")}::text[], ${col("status")}::text[], ${clean.map((i) => (i.result === "null" ? "" : pack(i.result)))}::text[])
             as x(k, e, t, s, p, b, st, r)
        on conflict (key) do update set status = excluded.status, result = excluded.result, searched_at = now()`;
      return Response.json({ ok: true, marked: clean.length });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: `Database error: ${e instanceof Error ? e.message : String(e)}` });
  }
}
