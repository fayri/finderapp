// Pack count / selling price typed by the owner for one Amazon listing of one supplier product (owner, 23 Dec 2026:
// "pledge Spray 250ml Pack (2, ...)" was costed as 1 piece; the owner types 2 and it is kept). Per EAN + ASIN, shared,
// in the owner's Neon Postgres. Used for the profit on every later load of any file with that EAN.
// Also where the owner moved the listing (owner, 24 Dec 2026): "size" (Other sizes), "variant" (Other variants) or "not"
// (not this product).
// And the listing's size as the owner typed it ("12 rolls"); units may be a fraction ("6 rolls" for a 4pk = 1.5).
// And the listing's fee category (preset) or own referral fee % (feePct), owner 27 Dec 2026.
//   GET                                                 -> {ok, items:[{ean, asin, units, price, moved, sizeText, preset, feePct, updatedAt}]}
//   POST {ean, asin, units?, price?, moved?, sizeText?, preset?, feePct?} -> {ok}   (all empty removes the record)
import { neon } from "@neondatabase/serverless";
import { PRESETS } from "@/lib/profit";

export const maxDuration = 30;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists listing_overrides (
      ean text not null, asin text not null, units integer, price numeric(10, 2),
      updated_at timestamptz not null default now(), primary key (ean, asin)
    )`.then(() => q`alter table listing_overrides add column if not exists moved text`)
      .then(() => q`alter table listing_overrides add column if not exists size_text text`) // size typed for the listing (24 Dec 2026)
      .then(() => q`alter table listing_overrides alter column units type numeric(10, 3)`) // "6 rolls" for a 4pk = 1.5 units
      .then(() => q`alter table listing_overrides add column if not exists fee_preset text`) // fee category chosen for the listing (27 Dec 2026)
      .then(() => q`alter table listing_overrides add column if not exists fee_pct numeric(5, 2)`) // own referral fee % typed for the listing
      .catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}
const eanKey = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "").slice(0, 20);
const asinOk = (a: unknown) => /^[A-Z0-9]{10}$/.test(String(a ?? ""));
const posUnits = (v: unknown) => { const n = Math.round(Number(v) * 1000) / 1000; return Number.isFinite(n) && n > 0 && n <= 1000 ? n : null; };
const posPrice = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n * 100) / 100 : null; };

export async function GET() {
  if (!dbUrl()) return Response.json({ ok: false, items: [] });
  try {
    const { q, ready: init } = sql();
    await init;
    const rows = (await q`select ean, asin, units, price, moved, size_text, fee_preset, fee_pct, updated_at from listing_overrides limit 50000`) as Array<{ ean: string; asin: string; units: string | number | null; price: string | null; moved: string | null; size_text: string | null; fee_preset: string | null; fee_pct: string | null; updated_at: string | Date }>;
    return Response.json({ ok: true, items: rows.map((r) => ({ ean: r.ean, asin: r.asin, units: r.units != null ? Number(r.units) : undefined, price: r.price != null ? Number(r.price) : undefined,
      moved: r.moved || undefined, sizeText: r.size_text || undefined, preset: r.fee_preset || undefined, feePct: r.fee_pct != null ? Number(r.fee_pct) : undefined, updatedAt: new Date(r.updated_at).getTime() })) });
  } catch (e) {
    return Response.json({ ok: false, items: [], error: String((e as Error)?.message || e).slice(0, 300) });
  }
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database: add DATABASE_URL (Neon) in Render." });
  let b: { ean?: unknown; asin?: unknown; units?: unknown; price?: unknown; moved?: unknown; sizeText?: unknown; preset?: unknown; feePct?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
  const ean = eanKey(b.ean), asin = String(b.asin ?? "");
  if (!ean || !asinOk(asin)) return Response.json({ ok: false, error: "Bad item." }, { status: 400 });
  const units = posUnits(b.units), price = posPrice(b.price);
  const sizeText = typeof b.sizeText === "string" && b.sizeText.trim() ? b.sizeText.trim().slice(0, 60) : null;
  const preset = typeof b.preset === "string" && Object.hasOwn(PRESETS, b.preset) ? b.preset : null;
  const pct = Number(b.feePct), feePct = Number.isFinite(pct) && pct > 0 && pct <= 100 ? Math.round(pct * 100) / 100 : null;
  const moved = b.moved === "size" || b.moved === "variant" || b.moved === "not" ? b.moved : null;
  try {
    const { q, ready: init } = sql();
    await init;
    if (units == null && price == null && moved == null && sizeText == null && preset == null && feePct == null) await q`delete from listing_overrides where ean = ${ean} and asin = ${asin}`;
    else await q`insert into listing_overrides (ean, asin, units, price, moved, size_text, fee_preset, fee_pct, updated_at) values (${ean}, ${asin}, ${units}, ${price}, ${moved}, ${sizeText}, ${preset}, ${feePct}, now())
      on conflict (ean, asin) do update set units = excluded.units, price = excluded.price, moved = excluded.moved, size_text = excluded.size_text, fee_preset = excluded.fee_preset, fee_pct = excluded.fee_pct, updated_at = now()`;
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
