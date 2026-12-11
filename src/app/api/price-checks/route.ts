// Listings with a profit of £3 or more per unit (owner, 11 Dec 2026): such a price is often one seller's inflated
// offer, so the listing counts as Not profitable until the owner marks it OK. Kept per EAN + ASIN, shared.
//   GET                          -> {ok, ok:[ "EAN|ASIN", ... ]}
//   POST {ean, asin, ok:boolean} -> {ok}   (false removes the mark)
import { neon } from "@neondatabase/serverless";

export const maxDuration = 30;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists price_checks (
      ean text not null, asin text not null, marked_at timestamptz not null default now(), primary key (ean, asin)
    )`.catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}
const eanKey = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "").slice(0, 20);
const asinOk = (a: unknown) => /^[A-Z0-9]{10}$/.test(String(a ?? ""));

export async function GET() {
  if (!dbUrl()) return Response.json({ ok: false, marked: [] });
  try {
    const { q, ready: init } = sql();
    await init;
    const rows = (await q`select ean, asin from price_checks limit 20000`) as Array<{ ean: string; asin: string }>;
    return Response.json({ ok: true, marked: rows.map((r) => `${r.ean}|${r.asin}`) });
  } catch (e) {
    return Response.json({ ok: false, marked: [], error: String((e as Error)?.message || e).slice(0, 300) });
  }
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false });
  let b: { ean?: unknown; asin?: unknown; ok?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
  const ean = eanKey(b.ean);
  if (!ean || !asinOk(b.asin)) return Response.json({ ok: false, error: "Bad item." }, { status: 400 });
  try {
    const { q, ready: init } = sql();
    await init;
    if (b.ok) await q`insert into price_checks (ean, asin) values (${ean}, ${String(b.asin)}) on conflict do nothing`;
    else await q`delete from price_checks where ean = ${ean} and asin = ${String(b.asin)}`;
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
