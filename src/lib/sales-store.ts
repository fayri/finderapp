"use client";
// Monthly sales of every match (owner, 29 Dec 2026: "I want last month's sales for all search results"). In this order:
// Amazon's own label ("200+ bought in past month": search page or product page, free), then Keepa, asked for by itself
// (1 token a listing). Amazon shows no label on slow sellers: then the rank drops of 30 days are the estimate.
import { useSyncExternalStore } from "react";

export type Sale = { sold: number | null; drops: number | null; rank: number | null; from: "amazon" | "keepa"; soldFrom: "amazon" | "keepa"; at: number };
export type SalesNote = { total: number; known: number; left: number; rate: number; tokens: number | null; error: string; paused: boolean };
const sales = new Map<string, Sale>(), listeners = new Set<() => void>();
let version = 0;
const tell = () => { version++; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useSale = (asin: string) => useSyncExternalStore(subscribe, () => sales.get(asin), () => undefined);

/** Changes whenever a number comes in */
export const useSalesVersion = () => useSyncExternalStore(subscribe, () => version, () => 0);
/** The same for a few listings: a card is only drawn again for its own */
export const useSalesOf = (asins: string[]) => useSyncExternalStore(subscribe, () => asins.map((a) => { const s = sales.get(a); return s ? `${s.sold}/${s.drops}/${s.from}` : ""; }).join("|"), () => "");
/** n = Amazon's number a month (null: Amazon shows none); known = asked, so null means slow */
export function saleNumber(asin: string, label: string | undefined): { n: number | null; known: boolean } {
  const own = boughtNumber(label), s = sales.get(asin);
  if (own !== null) return { n: /week/i.test(label || "") ? own * 4 : own, known: true };
  return { n: s?.sold ?? null, known: !!s && (!!s.sold || s.from === "keepa") };
}

/** "1.5K+ bought in past month" -> 1500 */
export function boughtNumber(label: string | undefined): number | null {
  const m = String(label || "").match(/(\d[\d,.]*)\s*([km])?/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, "")) * (m[2] ? (m[2].toLowerCase() === "k" ? 1000 : 1e6) : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}
const int = (n: number) => n.toLocaleString("en-GB");
/** What the listing shows, always with where it is from (owner, 29 Dec 2026). sure = Amazon's number; else an estimate, or nothing known */
export function saleText(label: string | undefined, s: Sale | undefined): { text: string; sure: boolean; why: string } | null {
  const own = boughtNumber(label);
  if (own !== null) return /week/i.test(label || "") ? { text: `${int(own)}+ a week · Amazon`, sure: true, why: "Amazon's own label on the search page" } : { text: `${int(own)}+ a month · Amazon`, sure: true, why: "Amazon's own label on the search page" };
  if (s?.sold) return { text: `${int(s.sold)}+ a month · ${s.soldFrom === "keepa" ? "Keepa" : "Amazon"}`, sure: true, why: s.soldFrom === "keepa" ? "Amazon's “bought in past month”, from Keepa" : "Amazon's own label on the product page" };
  if (typeof s?.drops === "number") return { text: `about ${int(s.drops)} a month · Keepa estimate`, sure: false, why: `An estimate: Amazon shows no number for this listing (usually under 50 a month). Its sales rank improved ${int(s.drops)} time${s.drops === 1 ? "" : "s"} in 30 days, usually one sale or more each` };
  return s?.from === "keepa" ? { text: "no data · Keepa", sure: false, why: "Amazon shows no number and Keepa has no sales rank for this listing" } : null;
}
export const saleTextOf = (asin: string, label: string | undefined) => { const t = saleText(label, sales.get(asin)); return t && !t.text.startsWith("no data") ? t.text : ""; };
const done = (a: string) => { const s = sales.get(a); return !!s && (s.from === "keepa" || !!s.sold); };

const post = (body: Record<string, unknown>) => fetch("/api/keepa", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ ok: false, error: "" }));
type Row = [number | null, number | null, number | null, 0 | 1, number, 0 | 1];
function take(rows: Record<string, Row> | undefined) {
  const list = Object.entries(rows ?? {});
  for (const [a, [sold, drops, rank, keepa, at, amazon]] of list) sales.set(a, { sold, drops, rank, from: keepa ? "keepa" : "amazon", soldFrom: amazon ? "amazon" : "keepa", at });
  if (list.length) tell();
}
const looked = new Set<string>();
/** What is known already, for every listing of the file; no tokens */
export async function knownSales(asins: string[]) {
  const ask = asins.filter((a) => a && !looked.has(a));
  ask.forEach((a) => looked.add(a));
  for (let i = 0; i < ask.length; i += 2000) {
    const part = ask.slice(i, i + 2000), d = await post({ action: "sales", asins: part });
    if (d.ok) take(d.sales); else part.forEach((a) => looked.delete(a));
  }
}
/** Read on Amazon product pages by the extension (1.8.10): the label, or "" when the page shows none */
export function seenOnAmazon(labels: Record<string, string>) {
  const items = Object.fromEntries(Object.entries(labels).map(([a, l]) => [a, boughtNumber(l)]));
  if (!Object.keys(items).length) return;
  for (const [a, sold] of Object.entries(items)) { const old = sales.get(a); sales.set(a, { sold, drops: old?.drops ?? null, rank: old?.rank ?? null, from: old?.from === "keepa" && old.drops !== null ? "keepa" : "amazon", soldFrom: "amazon", at: Date.now() }); }
  tell();
  void post({ action: "seen", items });
}

/** Fills the listings that have no number yet, in the order given, as fast as the tokens allow. Returns the stop. */
export function fillSales(asins: string[], paused: boolean, onNote: (n: SalesNote) => void): () => void {
  let live = true, timer = 0, rate = 1;
  const round = async () => {
    await knownSales(asins);
    if (!live) return;
    let missing = asins.filter((a) => !done(a)), d: { ok?: boolean; sales?: Record<string, Row>; rate?: number; tokens?: number | null; error?: string } = {};
    if (missing.length && !paused) {
      d = await post({ action: "sales", asins: missing.slice(0, 300), fill: true });
      if (d.ok) take(d.sales);
      if (!live) return;
      rate = d.rate || rate;
      missing = asins.filter((a) => !done(a));
    }
    onNote({ total: asins.length, known: asins.length - missing.length, left: missing.length, rate, tokens: d.tokens ?? null, error: d.error || "", paused });
    if (missing.length && !paused) timer = window.setTimeout(() => void round(), d.error ? 300_000 : Object.keys(d.sales ?? {}).length > 1 ? 3_000 : 60_000);
  };
  timer = window.setTimeout(() => void round(), 1500); // paging through asks nothing
  return () => { live = false; window.clearTimeout(timer); };
}
