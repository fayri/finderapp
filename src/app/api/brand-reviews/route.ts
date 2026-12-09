// Amazon page brands the owner has reviewed (owner, 9 Dec 2026): "Kandy Collection" on a Regina listing = private label,
// "PZ Cussons" on a Carex listing = same company. Only brands read from Amazon product pages are offered for review, so
// the list never fills with ordinary words. Shared by everyone using the app.
//   GET  -> {ok, reviews:[{pageBrand, supplierBrand, verdict, decidedAt}]}
//   POST {pageBrand, supplierBrand, verdict:"allow"|"block"|"clear"} -> {ok}
import { neon } from "@neondatabase/serverless";

export const maxDuration = 30;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists brand_reviews (
      page_key text not null, supplier_key text not null,
      page_brand text not null default '', supplier_brand text not null default '',
      verdict text not null, decided_at timestamptz not null default now(),
      primary key (page_key, supplier_key)
    )`.catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}
const key = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 80);

export async function GET() {
  if (!dbUrl()) return Response.json({ ok: false, reviews: [] });
  try {
    const { q, ready: init } = sql();
    await init;
    const rows = (await q`select page_brand, supplier_brand, verdict, decided_at from brand_reviews order by decided_at desc limit 2000`) as Array<{ page_brand: string; supplier_brand: string; verdict: string; decided_at: string | Date }>;
    return Response.json({ ok: true, reviews: rows.map((r) => ({ pageBrand: r.page_brand, supplierBrand: r.supplier_brand, verdict: r.verdict, decidedAt: new Date(r.decided_at).getTime() })) });
  } catch (e) {
    return Response.json({ ok: false, reviews: [], error: String((e as Error)?.message || e).slice(0, 300) });
  }
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database" });
  let b: { pageBrand?: unknown; supplierBrand?: unknown; verdict?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  const pk = key(b.pageBrand), sk = key(b.supplierBrand), verdict = String(b.verdict || "");
  if (pk.length < 2 || sk.length < 2 || !["allow", "block", "clear"].includes(verdict)) return Response.json({ ok: false, error: "Bad request." }, { status: 400 });
  try {
    const { q, ready: init } = sql();
    await init;
    if (verdict === "clear") await q`delete from brand_reviews where page_key = ${pk} and supplier_key = ${sk}`;
    else await q`insert into brand_reviews (page_key, supplier_key, page_brand, supplier_brand, verdict, decided_at)
      values (${pk}, ${sk}, ${String(b.pageBrand).slice(0, 80)}, ${String(b.supplierBrand).slice(0, 80)}, ${verdict}, now())
      on conflict (page_key, supplier_key) do update set verdict = excluded.verdict, page_brand = excluded.page_brand, decided_at = now()`;
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
