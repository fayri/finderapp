// Regal lookups kept in the owner's Neon Postgres (owner, 7 Dec 2026: EANs checked once must never be searched on
// regalsales.co.uk again). Server-side only. Without DATABASE_URL nothing is kept, as before.
import { dbUrl, sql } from "@/lib/db";
import type { LookupResult } from "@/lib/types";

export const REGAL_SAYS_NONE = "0 product(s) found"; // kept with a "not found": Regal's own words, so nothing is removed on a page that failed
const NOT_FOUND_DAYS = 14; // an EAN Regal did not have is checked again after this, in case Regal added it
const REGAL_ORIGIN = "https://regalsales.co.uk";


const db = () => (dbUrl() ? sql() : null);

const regalUrl = (v: unknown) => {
  try { const u = new URL(String(v || "")); return u.origin === REGAL_ORIGIN ? u.toString() : ""; } catch { return ""; }
};

/** Only well-formed Regal results are stored (the page can send ones it built from the Regal price sheet). */
export function cleanLookup(r: Partial<LookupResult> | null | undefined): LookupResult | null {
  if (!r || typeof r.ean !== "string" || !/^\d{8,14}$/.test(r.ean)) return null;
  if (r.status !== "matched" && r.status !== "not-found") return null;
  const s = (v: unknown, n: number) => String(v ?? "").slice(0, n);
  return { ean: r.ean, status: r.status, imageUrl: regalUrl(r.imageUrl), productUrl: regalUrl(r.productUrl),
    title: s(r.title, 240), pack: s(r.pack, 40), size: s(r.size, 80), note: s(r.note, 200) || undefined };
}

export async function readLookups(eans: string[]): Promise<Map<string, LookupResult>> {
  const out = new Map<string, LookupResult>();
  const d = db();
  if (!d || !eans.length) return out;
  try {
    await d.ready;
    const rows = (await d.q`select ean, result from finder.regal_lookups
      where ean = any(${eans}::text[])
        and (status = 'matched' or checked_at > now() - make_interval(days => ${NOT_FOUND_DAYS}))`) as Array<{ ean: string; result: LookupResult }>;
    for (const r of rows) out.set(r.ean, r.result);
  } catch { /* the database is a speed-up only: on any error the EAN is looked up as before */ }
  return out;
}

/** Listed or not, for a whole file. "old": not found more than 14 days ago, or without Regal's own words (before 30 Dec 2026); still taken as not listed until it is asked again */
export async function readListed(eans: string[]): Promise<{ found: string[]; missing: string[]; old: string[] }> {
  const out = { found: [] as string[], missing: [] as string[], old: [] as string[] }, d = db();
  if (!d || !eans.length) return out;
  await d.ready;
  const rows = (await d.q`select ean, status, (checked_at < now() - make_interval(days => ${NOT_FOUND_DAYS}) or coalesce(result->>'note', '') <> ${REGAL_SAYS_NONE}) as old from finder.regal_lookups where ean = any(${eans}::text[])`) as Array<{ ean: string; status: string; old: boolean }>;
  for (const r of rows) out[r.status === "matched" ? "found" : r.old ? "old" : "missing"].push(r.ean);
  return out;
}

export async function saveLookups(results: LookupResult[]): Promise<void> {
  const d = db();
  const clean = [...new Map(results.map(cleanLookup).filter((r): r is LookupResult => !!r).map((r) => [r.ean, r])).values()];
  if (!d || !clean.length) return;
  try {
    await d.ready;
    await d.q`insert into finder.regal_lookups (ean, status, result, checked_at)
      select e, s, r::jsonb, now() from unnest(${clean.map((r) => r.ean)}::text[], ${clean.map((r) => r.status)}::text[],
        ${clean.map((r) => JSON.stringify(r))}::text[]) as x(e, s, r)
      on conflict (ean) do update set status = excluded.status, result = excluded.result, checked_at = now()`;
  } catch { /* not kept this time; the EAN is simply looked up again next time */ }
}

/** Of these EANs, the ones Regal itself said it does not have */
export async function sureNotListed(eans: string[]): Promise<Set<string>> {
  const d = db();
  if (!d || !eans.length) return new Set();
  await d.ready;
  const rows = (await d.q`select ean from finder.regal_lookups where ean = any(${eans}::text[]) and status = 'not-found' and result->>'note' = ${REGAL_SAYS_NONE}`) as Array<{ ean: string }>;
  return new Set(rows.map((r) => r.ean));
}
