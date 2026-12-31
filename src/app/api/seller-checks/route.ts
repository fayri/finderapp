// Who sells each Amazon listing (owner, 8 Dec 2026: private-label listings are skipped), kept in the owner's Neon
// Postgres so a listing's product page is read at most once every 30 days.
//   POST {action:"get", asins:[...]}  -> {ok, checks:{ASIN:{brand, soldBy, offers}}}
//   POST {action:"put", items:[{asin, brand, soldBy, offers, hasSize?, sizeText?, units?, price?, bullets?}]} -> {ok}
// Since 11 Dec 2026 the product page's size ("Volume: 50 ml"), number of items and price are kept too (hasSize), so a
// listing whose title has no size is checked once and placed in the right tab on every load.
import { dbUrl, sql } from "@/lib/db";

export const maxDuration = 30;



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
      const rows = (await q`select asin, brand, sold_by, offers, has_size, size_text, units, page_price, bullets, category, path from finder.listings
        where asin = any(${asins}::text[]) and checked_at > now() - interval '30 days'`) as Array<{ asin: string; brand: string; sold_by: string; offers: number;
        has_size: boolean; size_text: string; units: number; page_price: string; bullets: string | null; category: string | null; path: string | null }>;
      return Response.json({ ok: true, checks: Object.fromEntries(rows.map((r) => [r.asin, { brand: r.brand, soldBy: r.sold_by, offers: r.offers,
        ...(r.has_size ? { hasSize: true, sizeText: r.size_text, units: r.units, price: r.page_price } : {}), ...(r.bullets != null ? { bullets: r.bullets } : {}), ...(r.path ? { category: r.category || "", path: r.path } : {}) }])) });
    }
    if (body.action === "put") {
      const items = (Array.isArray(body.items) ? body.items : []).slice(0, 500) as Array<Record<string, unknown>>;
      const clean = [...new Map(items.map((i) => [str(i.asin, 10), i])).entries()].filter(([a]) => isAsin(a));
      const int = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
      if (clean.length) await q`insert into finder.listings (asin, brand, sold_by, offers, has_size, size_text, units, page_price, bullets, category, path, checked_at)
        select a, b, s, o, h, st, u, p, bu, c, pa, now() from unnest(${clean.map(([a]) => a)}::text[], ${clean.map(([, i]) => str(i.brand, 120))}::text[], ${clean.map(([, i]) => str(i.soldBy, 120))}::text[],
          ${clean.map(([, i]) => int(i.offers, 999))}::int[], ${clean.map(([, i]) => !!i.hasSize)}::boolean[], ${clean.map(([, i]) => str(i.sizeText, 200))}::text[],
          ${clean.map(([, i]) => int(i.units, 1000))}::int[], ${clean.map(([, i]) => str(i.price, 40))}::text[],
          ${clean.map(([, i]) => (typeof i.bullets === "string" ? str(i.bullets, 600) : null))}::text[], ${clean.map(([, i]) => str(i.category, 120) || null)}::text[], ${clean.map(([, i]) => str(i.path, 300) || null)}::text[]) as x(a, b, s, o, h, st, u, p, bu, c, pa)
        on conflict (asin) do update set brand = excluded.brand, sold_by = excluded.sold_by, offers = excluded.offers, checked_at = now(),
          has_size = excluded.has_size or listings.has_size,
          size_text = case when excluded.has_size then excluded.size_text else listings.size_text end,
          units = case when excluded.has_size then excluded.units else listings.units end,
          page_price = case when excluded.has_size then excluded.page_price else listings.page_price end,
          bullets = coalesce(excluded.bullets, listings.bullets), category = coalesce(excluded.category, listings.category), path = coalesce(excluded.path, listings.path)`;
      return Response.json({ ok: true });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
