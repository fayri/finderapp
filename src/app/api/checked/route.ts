// "Already checked" register in the owner's Neon Postgres (owner, 5 Dec 2026). Set DATABASE_URL (Neon
// connection string) in Render. Without it the page simply searches every product, as before.
//   POST {action:"lookup", keys:[...]}  -> {ok, found:[keys already searched]}
//   POST {action:"mark", items:[{key, ean, title, size, pack, brand, status}]} -> {ok}
import { neon } from "@neondatabase/serverless";

export const maxDuration = 30;

const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;

function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists checked_products (
      key text primary key,
      ean text not null default '',
      title text not null default '',
      size text not null default '',
      pack text not null default '',
      brand text not null default '',
      status text not null default '',
      checked_at timestamptz not null default now()
    )`.catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}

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
    if (body.action === "lookup") {
      const keys = (Array.isArray(body.keys) ? body.keys : []).slice(0, 2000).map((k) => str(k, 1000));
      if (!keys.length) return Response.json({ ok: true, found: [] });
      const rows = (await q`select key from checked_products where key = any(${keys}::text[])`) as Array<{ key: string }>;
      return Response.json({ ok: true, found: rows.map((r) => r.key) });
    }
    if (body.action === "mark") {
      const items = (Array.isArray(body.items) ? body.items : []).slice(0, 500) as Array<Record<string, unknown>>;
      const cleanAll = items.map((i) => ({
        key: str(i.key, 1000), ean: str(i.ean, 40), title: str(i.title, 240), size: str(i.size, 80),
        pack: str(i.pack, 40), brand: str(i.brand, 120), status: str(i.status, 20),
      })).filter((i) => i.key);
      // one row per key (a key twice in one insert would make Postgres refuse the whole statement)
      const clean = [...new Map(cleanAll.map((i) => [i.key, i])).values()];
      if (!clean.length) return Response.json({ ok: true, marked: 0 });
      const col = (k: keyof (typeof clean)[number]) => clean.map((i) => i[k]);
      await q`insert into checked_products (key, ean, title, size, pack, brand, status, checked_at)
        select k, e, t, s, p, b, st, now()
        from unnest(${col("key")}::text[], ${col("ean")}::text[], ${col("title")}::text[], ${col("size")}::text[],
                    ${col("pack")}::text[], ${col("brand")}::text[], ${col("status")}::text[]) as x(k, e, t, s, p, b, st)
        on conflict (key) do update set status = excluded.status, checked_at = now()`;
      return Response.json({ ok: true, marked: clean.length });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: `Database error: ${e instanceof Error ? e.message : String(e)}` });
  }
}
