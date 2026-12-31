"use client";
// The Keepa button of a listing and what it opens (owner, 29 Dec 2026: "when I want I'll check it by pressing the button; if it
// needs to wait, a timer"). What was asked stays here while cards come and go, so a countdown carries on when you scroll away.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { KeepaData, Point } from "@/lib/keepa";
import { fromKeepaButton } from "@/lib/sales-store";

type State = { step: "have" | "loading" | "waiting" | "ready" | "error"; at?: number; until?: number; ahead?: number; tokens?: number | null; data?: KeepaData; error?: string };
const states = new Map<string, State>(), listeners = new Set<() => void>(), timers = new Map<string, number>();
const put = (asin: string, s: State | undefined) => { if (s) states.set(asin, s); else states.delete(asin); listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const useKeepa = (asin: string) => useSyncExternalStore(subscribe, () => states.get(asin), () => undefined);
const call = (body: Record<string, unknown>) => fetch("/api/keepa", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ ok: false, error: "No connection. Try again." }));

async function load(asin: string, fresh = false) {
  window.clearTimeout(timers.get(asin));
  const before = states.get(asin);
  if (before?.step === "loading") return;
  put(asin, { ...before, step: "loading", error: undefined });
  const d = await call({ action: "get", asin, fresh });
  if (d.wait > 0) {
    put(asin, { step: "waiting", until: Date.now() + d.wait * 1000, ahead: d.ahead, tokens: d.tokens, data: before?.data, at: before?.at });
    timers.set(asin, window.setTimeout(() => { if (states.get(asin)?.step === "waiting") void load(asin, fresh); }, d.wait * 1000));
  } else if (d.ok) fromKeepaButton(asin, d.data);
  if (!(d.wait > 0)) put(asin, d.ok ? { step: "ready", data: d.data, at: d.at, tokens: d.tokens } : { step: "error", error: d.error || "Keepa did not answer. Try again.", data: before?.data, at: before?.at });
}
function cancel(asin: string) {
  window.clearTimeout(timers.get(asin));
  const s = states.get(asin);
  put(asin, s?.data ? { ...s, step: "ready" } : undefined);
  void call({ action: "cancel", asin });
}

// Which listings on the page have a kept answer: asked for together, once each; costs no tokens
const asked = new Set<string>(), toAsk = new Set<string>();
let asking = 0;
function askHave(asin: string) {
  if (!asin || asked.has(asin)) return;
  asked.add(asin); toAsk.add(asin);
  window.clearTimeout(asking);
  asking = window.setTimeout(async () => {
    const asins = [...toAsk]; toAsk.clear();
    const d = await call({ action: "have", asins });
    for (const [a, at] of Object.entries((d.have ?? {}) as Record<string, number>)) if (!states.has(a)) states.set(a, { step: "have", at });
    listeners.forEach((f) => f());
  }, 400);
}

function Left({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(t); }, []);
  const s = Math.max(0, Math.ceil((until - now) / 1000));
  return <>{s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`}</>;
}

export function KeepaButton({ asin, open, onToggle }: { asin: string; open: boolean; onToggle: () => void }) {
  const s = useKeepa(asin);
  useEffect(() => askHave(asin), [asin]);
  if (!asin) return null;
  const kept = s?.step === "have" || s?.step === "ready";
  return (
    <button type="button" className={`kp-btn${kept ? " is-kept" : ""}`} aria-expanded={open}
      title={kept ? "Already loaded: opening it uses no tokens" : "Sales, sales rank, Buy Box and price history from Keepa. Uses 3 tokens"}
      onClick={(e) => { e.stopPropagation(); if (!open && s?.step !== "ready" && s?.step !== "waiting") void load(asin); onToggle(); }}>
      Keepa{s?.step === "waiting" && s.until ? <> · <Left until={s.until} /></> : s?.step === "loading" ? " · loading…" : open ? " · hide" : kept ? " ✓" : ""}
    </button>
  );
}

const gbp = (p: number | null | undefined) => (typeof p === "number" ? `£${(p / 100).toFixed(2)}` : "—");
const int = (n: number | null | undefined) => (typeof n === "number" ? Math.round(n).toLocaleString("en-GB") : "—");
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Steps, not slopes: a price holds until it changes. A gap = no offer. */
function Chart({ label, lines, format, to }: { label: string; lines: Array<{ name: string; color: string; points: Point[] }>; format: (v: number) => string; to: number }) {
  const from = to - 90 * 86_400_000, W = 520, H = 110, values = lines.flatMap((l) => l.points.map(([, v]) => v)).filter((v): v is number => v !== null);
  if (!values.length) return <p className="kp-muted">{label}: no history.</p>;
  let lo = Math.min(...values), hi = Math.max(...values);
  if (lo === hi) { lo *= 0.95; hi = hi * 1.05 || 1; }
  const x = (t: number) => (Math.max(0, Math.min(1, (t - from) / (to - from))) * W).toFixed(1), y = (v: number) => (H - 4 - ((v - lo) / (hi - lo)) * (H - 8)).toFixed(1);
  return (
    <figure className="kp-chart">
      <figcaption><b>{label}</b>{lines.filter((l) => l.points.some(([, v]) => v !== null)).map((l) => <span key={l.name}><i style={{ background: l.color }} />{l.name}</span>)}</figcaption>
      <div className="kp-plot">
        <div className="kp-scale"><span>{format(hi)}</span><span>{format(lo)}</span></div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label}, last 90 days, between ${format(lo)} and ${format(hi)}`}>
          {lines.map((l) => {
            let d = "", up = true;
            l.points.forEach(([t, v], i) => { const end = l.points[i + 1]?.[0] ?? to; if (v === null) { up = true; return; } d += `${up ? "M" : "L"}${x(t)} ${y(v)}H${x(end)}`; up = false; });
            return <path key={l.name} d={d} fill="none" stroke={l.color} strokeWidth="2" vectorEffect="non-scaling-stroke" />;
          })}
        </svg>
      </div>
      <div className="kp-days"><span>{day(from)}</span><span>{day(to)}</span></div>
    </figure>
  );
}

const PRICE_HEADS = ["Now", "vs. 90 days", "90-day avg.", "180-day avg.", "365-day avg.", "365-day range"];
function History({ rows }: { rows: NonNullable<KeepaData["history"]> }) {
  return (
    <div className="kp-hist"><table>
      <caption>Price history <small>information only: the profit uses Amazon&apos;s price, not these</small></caption>
      <thead><tr><th />{PRICE_HEADS.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => {
        const show = (v: number | null) => (v === null ? "–" : r.kind === "price" ? gbp(v) : `${r.kind === "rank" ? "#" : ""}${int(v)}`);
        const diff = r.now !== null && r.avg[0] ? Math.round((r.now / r.avg[0] - 1) * 100) : null;
        const lo = r.lo !== null && r.now !== null ? Math.min(r.lo, r.now) : r.lo, hi = r.hi !== null && r.now !== null ? Math.max(r.hi, r.now) : r.hi;
        const pos = (v: number) => (hi! > lo! ? Math.max(0, Math.min(100, ((v - lo!) / (hi! - lo!)) * 100)) : 50);
        return (
          <tr key={r.name}><th scope="row">{r.name}</th><td><b>{show(r.now)}</b></td>
            <td>{diff === null ? "" : <span className="kp-diff">{diff > 0 ? "▲" : diff < 0 ? "▼" : "="} {Math.abs(diff)}%</span>}</td>
            {r.avg.map((v, i) => <td key={i}>{show(v)}</td>)}
            <td>{lo === null || hi === null ? "–" : <span className="kp-range">{show(lo)}<i role="img" aria-label={`lowest ${show(lo)}, highest ${show(hi)}`}>{r.avg[2] !== null ? <s style={{ left: `${pos(r.avg[2])}%` }} /> : null}{r.now !== null ? <u style={{ left: `${pos(r.now)}%` }} /> : null}</i>{show(hi)}</span>}</td></tr>
        );
      })}</tbody>
    </table><p className="kp-muted">○ now, | 365-day average. Buy Box includes postage; the lowest new price includes it since 23 Feb 2026.</p></div>
  );
}

// price: the selling price used now, in £; netAt: the gross profit when this listing sold at another price
export function KeepaPanel({ asin, price, netAt }: { asin: string; price?: number; netAt?: (price: number) => number | undefined }) {
  const s = useKeepa(asin), d = s?.data;
  const avg = d?.buyBox90 ?? d?.low90 ?? null, diff = avg && price ? Math.round((price / (avg / 100) - 1) * 100) : null, net = avg && netAt ? netAt(avg / 100) : undefined;
  return (
    <div className="kp-panel" onClick={(e) => e.stopPropagation()}>
      {s?.step === "waiting" && s.until ? (
        <p className="kp-wait" role="status"><b>Shows in <Left until={s.until} /></b> The Keepa tokens are used up: 1 comes back every minute.{s.ahead ? ` ${s.ahead} listing${s.ahead === 1 ? " is" : "s are"} before this one.` : ""} You can carry on working, it opens by itself.{" "}
          <button type="button" className="pc-linkbtn" onClick={() => cancel(asin)}>Cancel</button></p>
      ) : s?.step === "loading" || s?.step === "have" ? <p className="kp-muted" role="status">Asking Keepa…</p>
        : s?.step === "error" ? <p className="kp-error" role="alert">{s.error} <button type="button" className="pc-linkbtn" onClick={() => void load(asin)}>Try again</button></p>
        : !s ? <p className="kp-muted">Not loaded. <button type="button" className="pc-linkbtn" onClick={() => void load(asin)}>Load from Keepa</button></p> : null}
      {d?.none ? <p className="kp-muted">Keepa has no data for this listing.</p> : d ? (
        <>
          <dl className="kp-facts">
            <div><dt>Bought in past month</dt><dd>{d.sold !== null ? `${int(d.sold)}+` : "not shown by Amazon"}</dd></div>
            <div><dt>Sales rank{d.category ? ` in ${d.category}` : ""}</dt><dd>{int(d.rank)}<small>90-day average {int(d.rank90)}</small></dd></div>
            <div><dt title="How often the rank improved: usually a sale each time, but several sales can be one drop">Rank drops (about sales)</dt><dd>{int(d.drops30)} in 30 days<small>{int(d.drops90)} in 90 days</small></dd></div>
            <div><dt>Buy Box price</dt><dd>{gbp(d.buyBox)}<small>90-day average {gbp(d.buyBox90)}{d.buyBoxMin !== null && d.buyBoxMax !== null ? `, from ${gbp(d.buyBoxMin)} to ${gbp(d.buyBoxMax)}` : ""}</small></dd></div>
            <div><dt>Buy Box now with</dt><dd className={d.buyBoxAmazon ? "kp-amazon" : ""}>{d.buyBoxAmazon === null ? "nobody / not known" : d.buyBoxAmazon ? "Amazon" : `another seller${d.buyBoxFba === null ? "" : d.buyBoxFba ? " (FBA)" : " (FBM)"}`}<small>{d.amazonShare !== null ? `Amazon had it ${d.amazonShare}% of 90 days; ${d.winners} seller${d.winners === 1 ? "" : "s"} won it` : "no 90-day record"}</small></dd></div>
            <div><dt>Amazon&apos;s own offer</dt><dd>{d.amazon !== null ? gbp(d.amazon) : "none now"}<small>{d.amazonOut90 !== null ? `out of stock ${d.amazonOut90}% of 90 days` : "no 90-day record"}</small></dd></div>
            <div><dt>New offers</dt><dd>{int(d.offers)}<small>90-day average {int(d.offers90)}</small></dd></div>
            {diff !== null && price ? <div><dt>Price of this listing</dt><dd>£{price.toFixed(2)}<small>{diff === 0 ? "same as" : `${Math.abs(diff)}% ${diff > 0 ? "above" : "below"}`} the 90-day average {gbp(avg)}</small></dd></div> : null}
            {typeof net === "number" ? <div><dt>Gross profit at the average price</dt><dd className={net > 0 ? "kp-good" : "kp-bad"}>{net < 0 ? "-" : ""}£{Math.abs(net).toFixed(2)}<small>if it sells at {gbp(avg)}</small></dd></div> : null}
            {d.fee ? <div><dt>Amazon&apos;s referral fee</dt><dd>{d.fee.pct}%<small>{gbp(Math.max(25, Math.round(d.fee.pct * d.fee.at)))} at {gbp(d.fee.at * 100)}</small></dd></div>
              : d.fee === undefined ? <div><dt>Amazon&apos;s referral fee</dt><dd>—<small>press Refresh below to get it</small></dd></div> : <div><dt>Amazon&apos;s referral fee</dt><dd>not known</dd></div>}
            {d.size || d.items ? <div><dt>Size and items</dt><dd>{d.size || "—"}{d.items ? <small>number of items: {d.items}</small> : null}</dd></div> : null}
            {d.packWeight || d.itemWeight ? <div><dt>Weight with packing</dt><dd>{d.packWeight ? `${int(d.packWeight)} g` : "—"}{d.itemWeight ? <small>item only {int(d.itemWeight)} g</small> : null}</dd></div> : null}
            {d.eans?.length ? <div><dt>EAN on Amazon</dt><dd>{d.eans[0]}{d.eans.length > 1 ? <small title={d.eans.join(", ")}>and {d.eans.length - 1} more</small> : null}</dd></div> : null}
          </dl>
          {d.history?.length ? <History rows={d.history} /> : d.history ? null : <p className="kp-muted">Price history table: press Refresh below to get it.</p>}
          {d.tree?.length ? (
            <table className="kp-cat"><caption>Category</caption><tbody>
              {([["Sub", d.tree[d.tree.length - 1]], ["Root", d.tree[0]], ["Tree", d.tree.join(" › ")], ["Type", d.type], ["Website display group", d.group], ["Sales rank display group", d.rankGroup]] as Array<[string, string | undefined]>)
                .filter(([, v]) => v).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
            </tbody></table>
          ) : null}
          <div className="kp-charts">
            <Chart label="Price, 90 days" to={s?.at ?? 0} format={(v) => gbp(v)} lines={[{ name: "Buy Box / lowest new", color: "#db2777", points: d.chart.price }, { name: "Amazon", color: "#f59e0b", points: d.chart.amazon }]} />
            <Chart label="Sales rank, 90 days (lower is better)" to={s?.at ?? 0} format={(v) => int(v)} lines={[{ name: "Rank", color: "#16a34a", points: d.chart.rank }]} />
          </div>
        </>
      ) : null}
      {d && s?.at ? (
        <p className="kp-foot">From Keepa, {new Date(s.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}. Kept 7 days for every user.{" "}
          {s.step === "ready" ? <button type="button" className="pc-linkbtn" onClick={() => void load(asin, true)} title="Uses 3 tokens">Refresh</button> : null}
          {typeof s.tokens === "number" ? ` · ${s.tokens} token${s.tokens === 1 ? "" : "s"} left` : ""} · <a href={`https://keepa.com/#!product/2-${asin}`} target="_blank" rel="noreferrer">Open on Keepa ↗</a></p>
      ) : null}
    </div>
  );
}
