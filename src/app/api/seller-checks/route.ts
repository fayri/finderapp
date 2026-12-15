// Who sells each Amazon listing (owner, 8 Dec 2026: private-label listings are skipped), kept in the owner's Neon
// Postgres so a listing's product page is read at most once every 30 days.
//   POST {action:"get", asins:[...]}  -> {ok, checks:{ASIN:{brand, soldBy, offers}}}
//   POST {action:"put", items:[{asin, brand, soldBy, offers, hasSize?, sizeText?, units?, price?, bullets?}]} -> {ok}
// Since 11 Dec 2026 the product page's size ("Volume: 50 ml"), number of items and price are kept too (hasSize), so a
// listing whose title has no size is checked once and placed in the right tab on every load.
import { neon } from "@neondatabase/serverless";

export const maxDuration = 30;

const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;

function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists seller_checks (
      asin text primary key,
      brand text not null default '',
      sold_by text not null default '',
      offers integer not null default 0,
      checked_at timestamptz not null default now()
    )`.then(() => q`alter table seller_checks add column if not exists has_size boolean not null default false`)
      .then(() => q`alter table seller_checks add column if not exists size_text text not null default ''`)
      .then(() => q`alter table seller_checks add column if not exists units integer not null default 0`)
      .then(() => q`alter table seller_checks add column if not exists page_price text not null default ''`)
      .then(() => q`alter table seller_checks add column if not exists bullets text`) // "About this item" (extension 1.8.8)
      .catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}

const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const isAsin = (a: string) => /^[A-Z0-9]{10}$/.test(a);

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database" });
  let body: { action?: string; asins?: unknown; items?: unknown };
  try { body = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  try {
    const { q, ready: init } = sql();
    await init;
    if (body.action === "get") {
      const asins = (Array.isArray(body.asins) ? body.asins : []).map((a) => str(a, 10)).filter(isAsin).slice(0, 1000);
      if (!asins.length) return Response.json({ ok: true, checks: {} });
      const rows = (await q`select asin, brand, sold_by, offers, has_size, size_text, units, page_price, bullets from seller_checks
        where asin = any(${asins}::text[]) and checked_at > now() - interval '30 days'`) as Array<{ asin: string; brand: string; sold_by: string; offers: number;
        has_size: boolean; size_text: string; units: number; page_price: string; bullets: string | null }>;
      return Response.json({ ok: true, checks: Object.fromEntries(rows.map((r) => [r.asin, { brand: r.brand, soldBy: r.sold_by, offers: r.offers,
        ...(r.has_size ? { hasSize: true, sizeText: r.size_text, units: r.units, price: r.page_price } : {}), ...(r.bullets != null ? { bullets: r.bullets } : {}) }])) });
    }
    if (body.action === "put") {
      const items = (Array.isArray(body.items) ? body.items : []).slice(0, 500) as Array<Record<string, unknown>>;
      for (const i of items) {
        const asin = str(i.asin, 10);
        if (!isAsin(asin)) continue;
        const bullets = typeof i.bullets === "string" ? str(i.bullets, 600) : null;
        await q`insert into seller_checks (asin, brand, sold_by, offers, checked_at, has_size, size_text, units, page_price, bullets)
          values (${asin}, ${str(i.brand, 120)}, ${str(i.soldBy, 120)}, ${Math.max(0, Math.min(999, Number(i.offers) || 0))}, now(),
            ${!!i.hasSize}, ${str(i.sizeText, 200)}, ${Math.max(0, Math.min(1000, Math.floor(Number(i.units) || 0)))}, ${str(i.price, 40)}, ${bullets})
          on conflict (asin) do update set brand = excluded.brand, sold_by = excluded.sold_by, offers = excluded.offers, checked_at = now(),
            has_size = excluded.has_size or seller_checks.has_size,
            size_text = case when excluded.has_size then excluded.size_text else seller_checks.size_text end,
            units = case when excluded.has_size then excluded.units else seller_checks.units end,
            page_price = case when excluded.has_size then excluded.page_price else seller_checks.page_price end,
            bullets = coalesce(excluded.bullets, seller_checks.bullets)`;
      }
      return Response.json({ ok: true });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
