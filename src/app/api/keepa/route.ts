// Keepa for one listing, only when someone presses its Keepa button (owner, 29 Dec 2026). His plan (Keepa Pro) gives 1 token a
// minute, 60 at most; a listing costs 3 (1 + 2 for the Buy Box). An answer is kept 7 days for every user. Keepa answers as long
// as the balance is above zero; else the listing waits its turn and the page counts down.
//   POST {action:"have", asins}        -> {ok, have:{ASIN: time}}                      (kept answers; no tokens)
//   POST {action:"get", asin, fresh?}  -> {ok, data, at, tokens} or {ok, wait: seconds, ahead, tokens}
//   POST {action:"cancel", asin}       -> {ok}
// Monthly sales of all matches (owner, 29 Dec 2026), 1 token each without the Buy Box, up to 100 in one request:
//   POST {action:"sales", asins, fill?} -> {ok, sales:{ASIN:[sold, drops in 30 days, rank, 1 = asked Keepa, time, 1 = sold read on Amazon]}, tokens, rate}
//        fill = also ask Keepa for the first ones that are not known; RESERVE tokens stay for the Keepa buttons
//   POST {action:"seen", items:{ASIN: number|null}} -> {ok}   Amazon's label read on the product page
import { dbUrl, sql } from "@/lib/db";
import { compactKeepa, salesOf, type KeepaData } from "@/lib/keepa";

export const maxDuration = 60;
const COST = 3, KEEP_DAYS = 7, SALES_DAYS = 14, RESERVE = 9;
const key = () => (process.env.KEEPA_API_KEY || "").trim();
const base = () => (process.env.KEEPA_URL || "https://api.keepa.com").replace(/\/$/, "");
const isAsin = (a: unknown): a is string => typeof a === "string" && /^[A-Z0-9]{10}$/.test(a);

// The balance as Keepa last told it; it grows by itself. One server, so memory is enough (after a restart the first answer tells it)
let balance: { left: number; rate: number; next: number } | null = null; // next = when the next refill comes
let flying = 0; // tokens of requests under way
let filling = false;
const queue = new Map<string, { asked: number; due: number }>(); // listings waiting for a token, first asked first served
const inFlight = new Map<string, Promise<Result>>();
type Result = { data: KeepaData; at: number } | { error: string } | { empty: true };

function tokensNow(now = Date.now()): number {
  if (!balance) return 60;
  const refills = now < balance.next ? 0 : 1 + Math.floor((now - balance.next) / 60_000);
  return Math.min(balance.rate * 60, balance.left + refills * balance.rate);
}
/** Seconds until `need` tokens are there */
function waitFor(need: number, now = Date.now()): number {
  const have = tokensNow(now) - flying;
  if (!balance || have >= need) return 0;
  const passed = now < balance.next ? 0 : 1 + Math.floor((now - balance.next) / 60_000);
  return Math.max(1, Math.ceil((balance.next + (passed + Math.ceil((need - have) / balance.rate) - 1) * 60_000 - now) / 1000) + 1);
}
function noteBalance(j: { tokensLeft?: number; refillIn?: number; refillRate?: number }) {
  if (typeof j.tokensLeft !== "number") return;
  balance = { left: j.tokensLeft, rate: Math.max(1, Number(j.refillRate) || balance?.rate || 1), next: Date.now() + Math.max(0, Math.min(60_000, Number(j.refillIn) || 60_000)) };
}

async function ask(asin: string): Promise<Result> {
  flying += COST;
  try {
    const p = new URLSearchParams({ key: key(), domain: "2", asin, stats: "90", days: "90", buybox: "1" });
    const r = await fetch(`${base()}/product?${p}`, { signal: AbortSignal.timeout(45_000), cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as { tokensLeft?: number; refillIn?: number; refillRate?: number; products?: unknown[]; error?: { message?: string } };
    noteBalance(j);
    if (r.status === 429) { if (!balance || balance.left > 0) balance = { left: 0, rate: balance?.rate ?? 1, next: Date.now() + 60_000 }; return { empty: true }; }
    if (r.status === 402 || r.status === 401 || r.status === 403) return { error: "Keepa did not accept the key. Check KEEPA_API_KEY in Render." };
    if (!r.ok) return { error: `Keepa answered with an error (${r.status})${j.error?.message ? `: ${String(j.error.message).slice(0, 150)}` : ""}.` };
    const data = compactKeepa(j.products?.[0]), { q, ready } = sql();
    await ready;
    await q`insert into finder.keepa (asin, data, fetched_at) values (${asin}, ${JSON.stringify(data)}::jsonb, now()) on conflict (asin) do update set data = excluded.data, fetched_at = now()`
      .catch((e) => console.error("keepa save", String((e as Error)?.message).slice(0, 200))); // paid for: shown even when it can't be kept
    await saveSales([asin], [{ sold: data.sold, drops: data.drops30, rank: data.rank }]).catch(() => {}); // the listing's Sales too
    return { data, at: Date.now() };
  } catch (e) {
    return { error: (e as Error)?.name === "TimeoutError" ? "Keepa took too long. Try again." : "Could not reach Keepa. Try again." }; // never the address: it holds the key
  } finally { flying -= COST; }
}

/** Sales, rank and rank drops of up to 100 listings. "" or what went wrong */
async function askSales(asins: string[]): Promise<string> {
  flying += asins.length;
  try {
    const p = new URLSearchParams({ key: key(), domain: "2", asin: asins.join(","), stats: "30", history: "0" });
    const r = await fetch(`${base()}/product?${p}`, { signal: AbortSignal.timeout(50_000), cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as { tokensLeft?: number; refillIn?: number; refillRate?: number; products?: unknown[]; error?: { message?: string } };
    noteBalance(j);
    if (r.status === 429) { if (!balance || balance.left > 0) balance = { left: 0, rate: balance?.rate ?? 1, next: Date.now() + 60_000 }; return ""; }
    if ([401, 402, 403].includes(r.status)) return "Keepa did not accept the key. Check KEEPA_API_KEY in Render.";
    if (!r.ok) return `Keepa answered with an error (${r.status}).`;
    const got = new Map((j.products ?? []).filter(Boolean).map((x) => [String((x as { asin?: string }).asin), salesOf(x)])), list = asins.map((a) => got.get(a) ?? { sold: null, drops: null, rank: null });
    await saveSales(asins, list);
    return "";
  } catch { return "Could not reach Keepa."; } finally { flying -= asins.length; }
}
/** A number Amazon showed on its page lately stays when Keepa has none */
async function saveSales(asins: string[], list: Array<{ sold: number | null; drops: number | null; rank: number | null }>) {
  const { q } = sql();
  await q`insert into finder.sales as s (asin, sold, sold_from, drops30, rank, sold_at, keepa_at)
    select a, x, case when x is not null then 'keepa' end, d, r, now(), now() from unnest(${asins}::text[], ${list.map((x) => x.sold)}::int[], ${list.map((x) => x.drops)}::int[], ${list.map((x) => x.rank)}::int[]) as t(a, x, d, r)
    on conflict (asin) do update set sold = coalesce(excluded.sold, case when s.sold_at > now() - make_interval(days => ${SALES_DAYS}) then s.sold end),
      sold_from = case when excluded.sold is not null then 'keepa' else s.sold_from end, drops30 = excluded.drops30, rank = excluded.rank, sold_at = now(), keepa_at = now()`;
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database: add DATABASE_URL (Neon) in Render." });
  let b: { action?: string; asin?: unknown; asins?: unknown; fresh?: unknown; items?: unknown; fill?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  try {
    const { q, ready } = sql();
    await ready;
    if (b.action === "have") {
      const asins = (Array.isArray(b.asins) ? b.asins : []).filter(isAsin).slice(0, 2000);
      const rows = asins.length ? (await q`select asin, fetched_at from finder.keepa where asin = any(${asins}::text[]) and fetched_at > now() - make_interval(days => ${KEEP_DAYS})`) as Array<{ asin: string; fetched_at: string | Date }> : [];
      return Response.json({ ok: true, have: Object.fromEntries(rows.map((r) => [r.asin, new Date(r.fetched_at).getTime()])) });
    }
    if (b.action === "seen") {
      const items = Object.entries((b.items ?? {}) as Record<string, unknown>).filter(([a]) => isAsin(a)).slice(0, 500).map(([a, n]) => [a, typeof n === "number" && n > 0 && n < 1e8 ? Math.round(n) : null] as const);
      if (items.length) await q`insert into finder.sales (asin, sold, sold_from, sold_at) select a, x, case when x is not null then 'amazon' end, now() from unnest(${items.map(([a]) => a)}::text[], ${items.map(([, n]) => n)}::int[]) as t(a, x)
        on conflict (asin) do update set sold = excluded.sold, sold_from = excluded.sold_from, sold_at = now()`;
      return Response.json({ ok: true });
    }
    if (b.action === "sales") {
      const asins = [...new Set((Array.isArray(b.asins) ? b.asins : []).filter(isAsin))].slice(0, 2000);
      type Row = { asin: string; sold: number | null; drops30: number | null; rank: number | null; sold_from: string | null; keepa: boolean; at: string | Date };
      const read = async (list: string[]) => (list.length ? (await q`select asin, sold, sold_from, drops30, rank, coalesce(keepa_at > now() - make_interval(days => ${SALES_DAYS}), false) as keepa, greatest(sold_at, keepa_at) as at from finder.sales
        where asin = any(${list}::text[]) and greatest(sold_at, keepa_at) > now() - make_interval(days => ${SALES_DAYS})`) as Row[] : []);
      let rows = await read(asins), error = "";
      if (b.fill && !key()) error = "Add KEEPA_API_KEY in Render.";
      else if (b.fill && !filling) {
        const have = new Set(rows.filter((r) => r.keepa || r.sold).map((r) => r.asin)), missing = asins.filter((a) => !have.has(a));
        filling = true;
        try {
          // after a restart the balance is not known: one listing first, its answer tells it, then the rest
          for (let first = !balance; missing.length && !error; first = false) {
            const spare = first ? 1 : tokensNow() - flying - queue.size * COST - RESERVE, ask = missing.splice(0, Math.max(0, Math.min(100, spare)));
            if (!ask.length) break;
            error = await askSales(ask);
            rows = [...rows, ...(await read(ask))];
            if (!first) break;
          }
        } finally { filling = false; }
      }
      return Response.json({ ok: true, sales: Object.fromEntries(rows.map((r) => [r.asin, [r.sold, r.drops30, r.rank, r.keepa ? 1 : 0, new Date(r.at).getTime(), r.sold_from === "amazon" ? 1 : 0]])), tokens: balance ? Math.max(0, tokensNow()) : null, rate: balance?.rate ?? 1, ...(error ? { error } : {}) });
    }
    if (!isAsin(b.asin)) return Response.json({ ok: false, error: "No ASIN." }, { status: 400 });
    const asin = b.asin;
    if (b.action === "cancel") { queue.delete(asin); return Response.json({ ok: true }); }
    if (b.action !== "get") return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
    // "Refresh" of an answer another user got a moment ago costs nothing either
    const kept = ((await q`select data, fetched_at from finder.keepa where asin = ${asin} and fetched_at > now() - make_interval(mins => ${b.fresh ? 5 : KEEP_DAYS * 24 * 60})`) as Array<{ data: KeepaData; fetched_at: string | Date }>)[0];
    if (kept) { queue.delete(asin); return Response.json({ ok: true, data: kept.data, at: new Date(kept.fetched_at).getTime(), tokens: balance ? tokensNow() : null }); }
    if (!key()) return Response.json({ ok: false, error: "The Keepa key is missing: add KEEPA_API_KEY in Render." });

    for (let round = 0; round < 2; round++) {
      const now = Date.now();
      for (const [a, w] of queue) if (now > w.due + 45_000) queue.delete(a); // its page was closed
      const mine = queue.get(asin), ahead = [...queue].filter(([a, w]) => a !== asin && (!mine || w.asked < mine.asked)).length;
      const wait = inFlight.has(asin) ? 0 : waitFor(1 + ahead * COST, now);
      if (wait > 0) {
        queue.set(asin, { asked: mine?.asked ?? now, due: now + wait * 1000 });
        return Response.json({ ok: true, wait, ahead, tokens: Math.max(0, tokensNow(now)) });
      }
      let run = inFlight.get(asin);
      if (!run) { run = ask(asin).finally(() => inFlight.delete(asin)); inFlight.set(asin, run); }
      const got = await run;
      if ("empty" in got) continue; // the balance was used elsewhere: now it is known, so the wait is too
      queue.delete(asin);
      return "error" in got ? Response.json({ ok: false, error: got.error }) : Response.json({ ok: true, data: got.data, at: got.at, tokens: Math.max(0, tokensNow()) });
    }
    return Response.json({ ok: true, wait: 60, ahead: 0, tokens: 0 });
  } catch (e) {
    console.error("keepa", String((e as Error)?.message || e).slice(0, 200));
    return Response.json({ ok: false, error: "The database did not answer. Try again." }, { status: 503 });
  }
}
