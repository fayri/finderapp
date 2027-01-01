"use client";
// Monthly sales of every match (owner, 29 Dec 2026: "I want last month's sales for all search results"). In this order:
// Amazon's own label ("200+ bought in past month": search page or product page, free), then Keepa, asked for by itself
// (1 token a listing). Amazon shows no label on slow sellers: then the rank drops of 30 days are the estimate.
import { useSyncExternalStore } from "react";
import type { KeepaData } from "@/lib/keepa";
import type { KeepaFee } from "@/lib/profit";

export type Sale = { amazon: number | null; keepa: { sold: number | null; drops: number | null; rank: number | null; fee: KeepaFee | null; feed: boolean } | null; at: number; fee?: KeepaFee | null; cat?: string }; // fee: known for 180 days, longer than the sales // amazon = product page; keepa null = not asked
export type SalesNote = { total: number; known: number; left: number; rate: number; tokens: number | null; error: string; paused: boolean };
const sales = new Map<string, Sale>(), listeners = new Set<() => void>();
let version = 0, feeVersion = 0;
const tell = () => { version++; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useSale = (asin: string) => useSyncExternalStore(subscribe, () => sales.get(asin), () => undefined);

/** Keepa's referral fee of a listing, once known (every profit is worked out with it) */
export const keepaFeeOf = (asin: string | undefined): KeepaFee | null => (asin ? sales.get(asin)?.fee ?? null : null);
/** Amazon's category path as Keepa has it, also when Keepa has no fee for the listing (1 Jan 2027: the scourers of product 139) */
export const keepaPathOf = (asin: string | undefined): string => (asin ? sales.get(asin)?.cat ?? "" : "");
/** false = Keepa was not asked for the fee yet */
export const keepaFeeAsked = (asin: string | undefined) => !!asin && !!sales.get(asin)?.keepa?.feed;
// Fees per sub-category (31 Dec 2026): what Keepa said about one listing serves the others of its sub-category. The last two steps of the
// path are the key: Amazon's page and Keepa name the department differently now and then
const byPath = new Map<string, KeepaFee[]>();
const pathKey = (path: string | undefined) => { const p = String(path || "").split(/\s*>\s*/).map((x) => x.toLowerCase().replace(/[^a-z0-9]+/g, "")).filter(Boolean); return p.length > 1 ? p.slice(-2).join(">") : ""; };
export const pathKeyOf = pathKey;
export const savedFeesOf = (path: string | undefined): KeepaFee[] => byPath.get(pathKey(path)) ?? [];
function learn(path: string | undefined, fee: KeepaFee | null): boolean {
  const key = pathKey(path);
  if (!key || !fee) return false;
  const list = byPath.get(key) ?? [];
  // one of a kind is enough: the same % on the same side of £10, £15 and £20
  if (list.some((f) => Math.abs(f.pct - fee.pct) < 0.15 && [10, 15, 20].every((x) => f.at <= x === fee.at <= x))) return false;
  byPath.set(key, [...list, { pct: fee.pct, at: fee.at }]);
  feeVersion++;
  return true;
}
/** A listing Keepa was asked about, with the path read on its Amazon page */
export function learnFees(items: Array<{ asin: string; path?: string }>) { if (items.map((x) => learn(x.path, keepaFeeOf(x.asin))).some(Boolean)) tell(); }
let feesHere = false;
export const feesLoaded = () => feesHere;
export async function loadSavedFees() {
  if (feesHere) return;
  const d = await post({ action: "fees" });
  if (!d.ok) return;
  feesHere = true;
  for (const [path, pct, at] of (d.fees ?? []) as Array<[string, number, number]>) learn(path, { pct, at });
  tell();
}
/** Changes only when a fee comes in */
export const useFeeVersion = () => useSyncExternalStore(subscribe, () => feeVersion, () => 0);
/** Changes whenever a number comes in */
export const useSalesVersion = () => useSyncExternalStore(subscribe, () => version, () => 0);
/** The same for a few listings: a card is only drawn again for its own */
export const useSalesOf = (asins: string[], paths: Array<string | undefined> = []) => useSyncExternalStore(subscribe, () => asins.map((a) => { const s = sales.get(a); return s ? `${s.amazon}/${s.keepa ? `${s.keepa.sold}/${s.keepa.drops}/` : ""}/${s.fee?.pct}` : ""; }).join("|") + paths.map((p) => savedFeesOf(p).length).join(), () => "");
/** n = Amazon's number a month (null: Amazon shows none); known = asked, so null means slow */
export function saleNumber(asin: string, label: string | undefined): { n: number | null; known: boolean } {
  const own = boughtNumber(label), s = sales.get(asin);
  if (own !== null) return { n: /week/i.test(label || "") ? own * 4 : own, known: true };
  const n = s?.amazon ?? s?.keepa?.sold ?? null;
  return { n, known: n !== null || !!s?.keepa };
}

/** Keepa's estimate when there is no number: how often the sales rank improved in 30 days */
export const salesGuess = (asin: string): number | null => sales.get(asin)?.keepa?.drops ?? null;

/** "1.5K+ bought in past month" -> 1500 */
export function boughtNumber(label: string | undefined): number | null {
  const m = String(label || "").match(/(\d[\d,.]*)\s*([km])?/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, "")) * (m[2] ? (m[2].toLowerCase() === "k" ? 1000 : 1e6) : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}
const int = (n: number) => n.toLocaleString("en-GB");
export const hasAmazonNumber = (asin: string, label: string | undefined) => boughtNumber(label) !== null || !!sales.get(asin)?.amazon;
export type SaleText = { text: string; sure: boolean; why: string };
/** Amazon's own number, read on Amazon by us */
export function amazonText(label: string | undefined, s: Sale | undefined): SaleText | null {
  const own = boughtNumber(label);
  if (own !== null) return { text: `${int(own)}+ a ${/week/i.test(label || "") ? "week" : "month"}`, sure: true, why: "“Bought in past month” on Amazon's search page: at least this many" };
  return s?.amazon ? { text: `${int(s.amazon)}+ a month`, sure: true, why: "“Bought in past month” on Amazon's product page: at least this many" } : null;
}
/** What Keepa says; null = not asked yet */
export function keepaText(s: Sale | undefined): SaleText | null {
  const k = s?.keepa;
  if (!k) return null;
  const drops = typeof k.drops === "number" ? `Its sales rank improved ${int(k.drops)} time${k.drops === 1 ? "" : "s"} in 30 days` : "";
  if (k.sold) return { text: `${int(k.sold)}+ a month${drops ? ` · ${int(k.drops!)} rank drop${k.drops === 1 ? "" : "s"}` : ""}`, sure: true, why: `From Keepa: at least ${int(k.sold)} bought in the past month. ${drops}${drops ? ", usually one sale or more each" : ""}` };
  if (drops) return { text: `about ${int(k.drops!)} a month (estimate)`, sure: false, why: `From Keepa, an estimate: there is no “bought in past month” number (usually under 50 a month). ${drops}, usually one sale or more each` };
  return { text: "no data", sure: false, why: "Keepa has no sales number and no sales rank for this listing" };
}
/** One line for the Shortlisted page and the CSV: "100+ a month · Amazon; 100+ a month · 9 rank drops · Keepa" */
export const saleTextOf = (asin: string, label: string | undefined) => {
  const s = sales.get(asin), a = amazonText(label, s), k = keepaText(s);
  return [a ? `${a.text} · Amazon` : "", k && k.text !== "no data" ? `${k.text} · Keepa` : ""].filter(Boolean).join("; ");
};
const done = (a: string) => !!sales.get(a)?.keepa?.feed; // a number from before 30 Dec 2026 has no fee yet: asked once more

const post = (body: Record<string, unknown>) => fetch("/api/keepa", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ ok: false, error: "" }));
type Row = [number | null, number | null, number | null, 0 | 1, number, number | null, [number, number, string] | null, 0 | 1, string?];
function take(rows: Record<string, Row> | undefined) {
  const list = Object.entries(rows ?? {});
  for (const [a, [sold, drops, rank, asked, at, amazon, fee, feed, cat]] of list) {
    if (keepaFeeOf(a)?.pct !== fee?.[0] || (cat && !fee && keepaPathOf(a) !== cat)) feeVersion++;
    sales.set(a, { amazon, fee: fee ? { pct: fee[0], at: fee[1], cat: fee[2] } : null, keepa: asked ? { sold, drops, rank, fee: fee ? { pct: fee[0], at: fee[1], cat: fee[2] } : null, feed: !!feed } : null, at, cat: fee?.[2] || cat });
    if (fee) learn(fee[2], { pct: fee[0], at: fee[1] });
  }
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
/** What the Keepa button brought: its fee and sales count at once */
export function fromKeepaButton(asin: string, d: KeepaData) {
  if (d.fee === undefined) return; // kept from before the fee was read
  const cat = (d.tree ?? []).join(" > ");
  if (keepaFeeOf(asin)?.pct !== d.fee?.pct || keepaPathOf(asin) !== cat) feeVersion++;
  sales.set(asin, { amazon: sales.get(asin)?.amazon ?? null, fee: d.fee, keepa: { sold: d.sold || null, drops: d.drops30, rank: d.rank, fee: d.fee, feed: true }, at: Date.now(), cat: d.fee?.cat || cat });
  if (d.fee) learn(d.fee.cat, d.fee);
  tell();
}
/** Read on Amazon product pages by the extension (1.8.10): the label, or "" when the page shows none */
export function seenOnAmazon(labels: Record<string, string>) {
  const items = Object.fromEntries(Object.entries(labels).map(([a, l]) => [a, boughtNumber(l)]));
  if (!Object.keys(items).length) return;
  for (const [a, amazon] of Object.entries(items)) sales.set(a, { amazon, keepa: sales.get(a)?.keepa ?? null, fee: sales.get(a)?.fee, cat: sales.get(a)?.cat, at: Date.now() });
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
