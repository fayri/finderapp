// The database (Neon Postgres), one place for every table (owner, 28 Dec 2026: "an optimized structure that can hold 100k
// records"). Everything is in the schema "finder". The step to version 3 deleted
// every record and all tables used before (the owner's order for a fresh start, 28 Dec 2026).
//
// Made for 100,000+ products:
// - a product is found by a 16-byte fingerprint of its key (EAN|title|size|pack|brand), not by the long text;
// - its Amazon result is kept compressed (about 2 KB instead of 11 KB) and outside the row, so lists stay quick;
// - an Amazon listing's brand and seller are kept once per ASIN, however many products show it;
// - an uploaded file is kept compressed.
import { createHash } from "node:crypto";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { neon } from "@neondatabase/serverless";

export const dbUrl = () => (process.env.DATABASE_URL || "").trim();

const VERSION = "11"; // raise it when TABLES changes: every statement must be safe to run again
const TABLES = [
  `create table if not exists finder.products (
    id bigint generated always as identity primary key, key bytea not null unique, ean text not null default '', title text not null default '',
    size text not null default '', pack text not null default '', brand text not null default '', status text not null default '',
    searched_at timestamptz not null default now(), result bytea)`,
  `alter table finder.products alter column result set storage external`, // compressed already
  `alter table finder.products set (toast_tuple_target = 256)`, // the result outside the row
  `create index if not exists products_ean on finder.products (ean) where ean <> ''`,
  `create table if not exists finder.listings (
    asin text primary key, brand text not null default '', sold_by text not null default '', offers smallint not null default 0, units smallint not null default 0,
    has_size boolean not null default false, size_text text not null default '', page_price text not null default '', bullets text, checked_at timestamptz not null default now())`,
  `create table if not exists finder.listing_edits (
    ean text not null, asin text not null, units numeric(10, 3), price numeric(10, 2), moved text, size_text text, fee_preset text, fee_pct numeric(5, 2),
    updated_at timestamptz not null default now(), primary key (ean, asin))`,
  `create table if not exists finder.price_checks (ean text not null, asin text not null, marked_at timestamptz not null default now(), primary key (ean, asin))`,
  `create table if not exists finder.added_matches (
    product_key bytea not null, asin text not null, units integer not null default 1, price numeric, listing jsonb not null default '{}'::jsonb,
    added_at timestamptz not null default now(), primary key (product_key, asin))`,
  `create table if not exists finder.brand_reviews (
    page_key text not null, supplier_key text not null, page_brand text not null default '', supplier_brand text not null default '', verdict text not null,
    decided_at timestamptz not null default now(), primary key (page_key, supplier_key))`,
  `create table if not exists finder.product_weights (key text primary key, kg numeric(12, 6) not null, source text not null default '', updated_at timestamptz not null default now())`,
  `create table if not exists finder.supplier_photos (key text primary key, image text not null, page text not null default '', found_at timestamptz not null default now())`,
  `create table if not exists finder.offer_images (id text primary key, mime text not null, data text not null, saved_at timestamptz not null default now())`,
  `create table if not exists finder.uploaded_files (
    id text primary key, page text not null, name text not null default '', hash text not null, row_count integer not null default 0, browser_id text not null default '',
    uploaded_at timestamptz not null default now(), scanned_at timestamptz, searched integer not null default 0, total integer not null default 0,
    hidden boolean not null default false, last_saved_pos integer not null default 0, last_saved_at timestamptz, source bytea not null)`,
  `alter table finder.uploaded_files alter column source set storage external`,
  `create index if not exists uploaded_files_page on finder.uploaded_files (page, hidden, uploaded_at desc)`,
  `create index if not exists uploaded_files_hash on finder.uploaded_files (page, hash)`,
  `create table if not exists finder.column_choices (page text not null, layout text not null, choice jsonb not null, updated_at timestamptz not null default now(), primary key (page, layout))`,
  `create table if not exists finder.ai_reads (key text primary key, asin text not null, result jsonb not null, model text not null default '', read_at timestamptz not null default now())`,
  `create table if not exists finder.ai_usage (
    day date not null, provider text not null, model text not null, requests integer not null default 0, listings integer not null default 0,
    input_tokens bigint not null default 0, output_tokens bigint not null default 0, primary key (day, provider, model))`,
  `create table if not exists finder.ext_log (at timestamptz not null, browser_id text not null default '', version text not null default '', line text not null, primary key (browser_id, at, line))`,
  `create index if not exists ext_log_at on finder.ext_log (at)`,
  // Logins (owner, 28 Dec 2026): one admin for now; role is there for members and viewers later
  `create table if not exists finder.users (
    id integer generated always as identity primary key, login text not null unique, name text not null default '', pass_hash text not null, role text not null default 'member',
    active boolean not null default true, must_change boolean not null default true, created_at timestamptz not null default now(), last_login_at timestamptz)`,
  `create table if not exists finder.sessions (token bytea primary key, user_id integer not null references finder.users (id) on delete cascade, expires_at timestamptz not null)`,
  // Shortlisted products (owner, 28-29 Dec 2026), see api/shortlist. One line per time a product was shortlisted; data = everything
  // as it was that day (supplier's sheet row, Amazon listing, calculation). Only one open or accepted line per product and ASIN.
  `create table if not exists finder.shortlist (
    id bigint generated always as identity primary key, item_key text not null, asin text not null, ean text not null default '', title text not null default '',
    supplier text not null default '', search text not null default '', net numeric(12, 4), status text not null default 'shortlisted',
    added_by integer not null references finder.users (id), added_at timestamptz not null default now(),
    decided_by integer references finder.users (id), decided_at timestamptz, reason text not null default '',
    sheet_state text not null default '', sheet_row jsonb, data jsonb not null)`,
  `create unique index if not exists shortlist_open on finder.shortlist (item_key) where status in ('shortlisted', 'accepted')`,
  `create index if not exists shortlist_list on finder.shortlist (status, added_at desc)`,
  `create index if not exists shortlist_item on finder.shortlist (item_key)`,
  `create table if not exists finder.shortlist_views (item_id bigint not null references finder.shortlist (id) on delete cascade, user_id integer not null, seen_at timestamptz not null default now(), primary key (item_id, user_id))`,
  `create table if not exists finder.shortlist_events (
    id bigint generated always as identity primary key, item_id bigint not null references finder.shortlist (id) on delete cascade, user_id integer not null,
    action text not null, reason text not null default '', at timestamptz not null default now())`,
  `create index if not exists shortlist_events_item on finder.shortlist_events (item_id, id)`,
  // Who is searching which product now (owner, 30 Dec 2026), see api/team-search; rows go after a day
  `create table if not exists finder.search_claims (key bytea primary key, file_id text not null, pos integer not null, user_id integer not null references finder.users (id) on delete cascade,
    browser text not null, claimed_at timestamptz not null default now(), alive_at timestamptz not null default now(), done_at timestamptz, skipped boolean not null default false)`,
  `create index if not exists search_claims_file on finder.search_claims (file_id, done_at)`,
  // Keepa answers (owner, 29 Dec 2026), see api/keepa: one per ASIN, used for 7 days
  `create table if not exists finder.keepa (asin text primary key, data jsonb not null, fetched_at timestamptz not null default now())`,
  // Monthly sales per listing (owner, 29 Dec 2026): keepa_at = when Keepa was asked
  `create table if not exists finder.sales (asin text primary key, sold integer, drops30 integer, rank integer, sold_at timestamptz, keepa_at timestamptz)`,
  `alter table finder.sales add column if not exists sold_from text`,
  // Both are shown (owner, 29 Dec 2026): sold = Keepa's number, amazon_sold = the label on Amazon's product page (sold_at). price90 =
  // Keepa's average price of 90 days, in pence. The update moves what was kept in one column before; it changes nothing twice
  `alter table finder.sales add column if not exists amazon_sold integer`,
  `alter table finder.sales add column if not exists price90 integer`,
  // Keepa's referral fee %, the price it is for (pence), and when it was asked: a number from before that is asked once more (30 Dec 2026)
  `alter table finder.sales add column if not exists fee_pct numeric(5, 2), add column if not exists fee_at integer, add column if not exists fee_asked timestamptz, add column if not exists fee_cat text`,
  // The category path read on a listing's own Amazon page (31 Dec 2026): what Keepa says about one listing of a sub-category is used for the others
  `alter table finder.listings add column if not exists category text, add column if not exists path text`,
  `update finder.sales set amazon_sold = sold, sold = null, sold_from = null where sold is not null and (sold_from = 'amazon' or keepa_at is null)`,
  `create table if not exists finder.regal_lookups (ean text primary key, status text not null, result jsonb not null, checked_at timestamptz not null default now())`,
];

// Once, on the way to version 3: everything goes. The version is read again inside the lock, so it can never run twice.
const FRESH_START = `do $$
declare v integer := 0;
begin
  if to_regclass('finder.meta') is not null then select coalesce(max(value), '0')::integer into v from finder.meta where name = 'version'; end if;
  if v < 3 then
    drop schema if exists finder cascade;
    drop table if exists public.checked_products, public.seller_checks, public.listing_overrides, public.price_checks, public.added_matches,
      public.brand_reviews, public.product_weights, public.supplier_photos, public.offer_images, public.uploaded_files, public.column_choices,
      public.ai_reads, public.ai_usage, public.ext_log, public.regal_lookups cascade;
  end if;
end $$`;

let ready: Promise<void> | null = null;
async function prepare(q: ReturnType<typeof neon<false, false>>) {
  const now = (await q`select to_regclass('finder.meta') is not null as there`) as Array<{ there: boolean }>;
  if (now[0]?.there) {
    const v = (await q`select value from finder.meta where name = 'version'`) as Array<{ value: string }>;
    if (v[0]?.value === VERSION) return;
  }
  // one transaction, one at a time: two first visits at once must not get in each other's way
  await q.transaction([
    q`select pg_advisory_xact_lock(727001)`,
    q.query(FRESH_START),
    q`create schema if not exists finder`,
    q`create table if not exists finder.meta (name text primary key, value text not null)`,
    ...TABLES.map((t) => q.query(t)),
    q`insert into finder.meta (name, value) values ('version', ${VERSION}) on conflict (name) do update set value = excluded.value`,
  ]);
}

/** The query function, and a promise to await first (the tables are there). */
export function sql() {
  const q = neon(dbUrl());
  ready ??= prepare(q).catch((e) => { ready = null; throw e; });
  return { q, ready };
}

/** Fingerprint of a long key, as hex: decode(x, 'hex') in the query. */
export const keyHash = (k: string) => createHash("md5").update(k).digest("hex");
/** JSON kept compressed: base64 for decode(x, 'base64') / from encode(x, 'base64'). */
export const pack = (json: string) => brotliCompressSync(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 7, [constants.BROTLI_PARAM_SIZE_HINT]: json.length } }).toString("base64");
export const unpack = (b64: string): unknown => JSON.parse(brotliDecompressSync(Buffer.from(b64, "base64")).toString("utf8"));
