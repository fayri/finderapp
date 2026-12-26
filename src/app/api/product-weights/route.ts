// Weight of ONE piece of a supplier product (owner, 26 Dec 2026: "for shipping, weight is required"): typed by the owner,
// or read from the supplier's website when the file has none. Kept in the owner's Neon Postgres per EAN (or title + size
// when there is no real EAN), so it is there on every later load and on every computer.
//   POST {action:"get", keys:[...]}      -> {ok, items:{key:{kg, source}}}   (kg 0 = looked for on the website, not there)
//   POST {action:"set", key, kg, source} -> {ok}     source "you" or the website's name
//   POST {action:"clear", key}           -> {ok}
import { neon } from "@neondatabase/serverless";

export const maxDuration = 30;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) ready = q`create table if not exists product_weights (
    key text primary key, kg numeric(12, 6) not null, source text not null default '', updated_at timestamptz not null default now()
  )`.catch((e) => { ready = null; throw e; });
  return { q, ready };
}
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database: add DATABASE_URL (Neon) in Render." });
  let b: { action?: unknown; keys?: unknown; key?: unknown; kg?: unknown; source?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  try {
    const { q, ready: init } = sql();
    await init;
    if (b.action === "get") {
      const keys = (Array.isArray(b.keys) ? b.keys : []).slice(0, 2000).map((k) => str(k, 400)).filter(Boolean);
      if (!keys.length) return Response.json({ ok: true, items: {} });
      // "not on the website" is tried again after 30 days
      const rows = (await q`select key, kg, source from product_weights
        where key = any(${keys}::text[]) and (kg > 0 or updated_at > now() - interval '30 days')`) as Array<{ key: string; kg: string | number; source: string }>;
      return Response.json({ ok: true, items: Object.fromEntries(rows.map((r) => [r.key, { kg: Number(r.kg), source: r.source }])) });
    }
    const key = str(b.key, 400);
    if (!key) return Response.json({ ok: false, error: "No product." }, { status: 400 });
    if (b.action === "clear") { await q`delete from product_weights where key = ${key}`; return Response.json({ ok: true }); }
    if (b.action === "set") {
      const kg = Number(b.kg), source = str(b.source, 80);
      if (!Number.isFinite(kg) || kg < 0 || kg > 1000 || (kg === 0 && source === "you")) return Response.json({ ok: false, error: "Bad weight." }, { status: 400 });
      // a weight you typed is never replaced by the website's
      await q`insert into product_weights (key, kg, source) values (${key}, ${kg}, ${source})
        on conflict (key) do update set kg = excluded.kg, source = excluded.source, updated_at = now()
        where product_weights.source <> 'you' or excluded.source = 'you'`;
      return Response.json({ ok: true });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
