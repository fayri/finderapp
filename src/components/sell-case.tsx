"use client";
import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { pickWays, type SaleIn, type Way } from "@/lib/sell-case";

export interface CaseListing extends SaleIn { price: number; feePct: number; fee: number; feeSure: boolean; vat: number; ship: number; misc: number; dsf: number; cost: number; each: number; slab: string }
export interface MissingWay { units: number; price: number | null; check: number; risk: number; amazon: number } // listings of this size that are not counted: to check by eye, a price to check, sold by Amazon itself
export interface CaseView { title: string; size: string; pack: number; packPrice: number; ways: Way<CaseListing>[]; missing: MissingWay[]; minProfit: number; left: { eye: number; amazon: number; risk: number } }

const gbp = (x: number) => `${x < 0 ? "-" : ""}£${Math.abs(x).toFixed(2)}`;
const month$ = (x: number) => (Math.abs(x) >= 10 ? `${x < 0 ? "-" : ""}£${Math.round(Math.abs(x)).toLocaleString("en-GB")}` : gbp(x)); // a guide: no pennies
const n = (x: number) => (x >= 10 ? Math.round(x).toLocaleString("en-GB") : String(Math.round(x * 10) / 10));
const days = (d: number) => (d < 1.5 ? "about a day" : d < 60 ? `about ${Math.round(d)} days` : `about ${Math.round(d / 30)} months`);
export const wayName = (units: number, pack: number) => (units === 1 ? "singles" : units === pack ? `the whole case (pack of ${units})` : `packs of ${units}`);
const many = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;

function Answer({ v }: { v: CaseView }) {
  const { month, perCase } = pickWays(v.ways, v.minProfit);
  if (!perCase) return <p className="sc-answer is-none">No pack size earns {gbp(v.minProfit)} or more at today&apos;s prices.</p>;
  const main = month ?? perCase, other = month && perCase !== month ? perCase : null;
  return (
    <div className="sc-answer">
      <p><b>Sell {wayName(main.units, v.pack)}.</b> {gbp(main.best.net)} a sale, <b>{gbp(main.caseProfit)} a case</b>{main.monthProfit !== null && main.share !== null ? <>, about <b>{month$(main.monthProfit)} a month</b> if all {main.sellers} sellers sell the same.{main.caseDays ? ` One case is sold in ${days(main.caseDays)}.` : ""}</> : ". No sales a month known yet."}{main.best.feeSure ? "" : " The Amazon fee is still an estimate."}</p>
      {other ? <p>From one case, <b>{wayName(other.units, v.pack)}</b> earn more ({gbp(other.caseProfit)}){other.share !== null ? `, but only about ${n(other.share)} a month are yours to sell, against ${n(main.share!)}` : ", but how fast they sell is not known"}.</p> : null}
    </div>
  );
}

export function SellCase({ v, onClose, onListing }: { v: CaseView; onClose: () => void; onListing: (asin: string) => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const { month, perCase } = pickWays(v.ways, v.minProfit), best = month ?? perCase;
  const cheapest = v.ways.length ? v.ways.reduce((a, b) => (b.best.price / b.units < a.best.price / a.units ? b : a)) : null;
  const skipped = [v.left.eye ? `${v.left.eye} to check by eye` : "", v.left.amazon ? `${v.left.amazon} sold by Amazon itself` : "", v.left.risk ? `${v.left.risk} with a price to check` : ""].filter(Boolean);
  return createPortal(
    <div className="pc-lightbox" role="dialog" aria-modal="true" aria-label="How to sell this case" onClick={onClose}>
      <div className="sc-box" onClick={(e) => e.stopPropagation()}>
        <header><div><h2>How to sell this case</h2><p>{v.title} · {v.size} · case of {v.pack} for {gbp(v.packPrice)}</p></div><button type="button" className="pc-small-btn" onClick={onClose}>Close</button></header>
        <Answer v={v} />
        <div className="sc-ways">
          {[...v.ways].sort((a, b) => +(b === best) - +(a === best)).map((w) => { // the best first, then by pack size
            const x = w.best, low = x.net < v.minProfit - 1e-9;
            return (
              <section key={w.units} className={`sc-way${w === best ? " is-best" : low ? " is-low" : ""}`}>
                <h3>{w.units === 1 ? "Singles" : `Pack of ${w.units}`}{w.units === v.pack && w.units > 1 ? <small> whole case</small> : null}{w === best ? <em>Best</em> : null}
                  <button type="button" className="pc-linkbtn" title={x.title} onClick={() => onListing(x.asin)}>{x.asin}</button>
                  {w.listings > 1 ? <small> best of {w.listings} listings</small> : null}</h3>
                <dl>
                  <div><dt>Amazon price</dt><dd>{gbp(x.price)}</dd></div>
                  <div><dt>Profit a sale</dt><dd className={x.net > 0 ? "" : "pc-bad"}>{gbp(x.net)}</dd></div>
                  <div><dt>Profit a case</dt><dd className={w.caseProfit > 0 ? "" : "pc-bad"}>{gbp(w.caseProfit)}</dd></div>
                  <div><dt>Your sales a month</dt><dd>{w.share === null ? "not known" : `about ${n(w.share)}`}</dd></div>
                  <div><dt>Profit a month</dt><dd>{w.monthProfit === null ? "not known" : `about ${month$(w.monthProfit)}`}</dd></div>
                </dl>
                <ul>
                  <li><b>Sale:</b> {gbp(x.price)} − fee {x.feePct}% {gbp(x.fee + x.dsf)}{x.feeSure ? " ✓" : " (estimate)"} − VAT {gbp(x.vat)} − shipping {gbp(x.ship)} − packaging {gbp(x.misc)} ({x.slab}) − product {gbp(x.cost)} ({w.units} × £{x.each.toFixed(4)}) = {gbp(x.net)}</li>
                  <li><b>Case:</b> {w.parcels >= 1 ? <>{v.pack} ÷ {w.units} = {many(w.parcels, "sale")} × {gbp(x.net)}{w.left ? ` − ${many(w.left, "unit")} left over ${gbp(w.leftCost)}` : ""} = {gbp(w.caseProfit)}</> : <>one sale needs {n(1 / w.parcels)} cases, {gbp(x.net)} ÷ {n(1 / w.parcels)} = {gbp(w.caseProfit)}</>}</li>
                  <li><b>Month:</b> {x.sales === null ? "Amazon and Keepa show no sales number for it" : <>{x.estimate ? "about " : ""}{x.sales.toLocaleString("en-GB")}{x.estimate ? " sold (estimate)" : "+ sold"}{w.sellers ? <> ÷ {w.sellers} sellers ({w.sellers - 1} now + you) = about {n(w.share!)}{w.caseDays ? `; one case in ${days(w.caseDays)}` : ""}</> : "; the number of sellers is not read, so your share is not known"}</>}</li>
                </ul>
              </section>
            );
          })}
        </div>
        {v.missing.length ? (
          <section className="sc-missing">
            <h3>Other pack sizes: no listing that can be counted</h3>
            <ul>{v.missing.map((m) => (
              <li key={m.units}><b>{m.units === 1 ? "Singles" : `Pack of ${m.units}`}:</b> {m.price === null ? "no price works" : <>needs {gbp(m.price)} or more to earn {gbp(v.minProfit)}{m.units > 1 ? ` (${gbp(m.price / m.units)} each)` : ""}{cheapest ? m.price / m.units > cheapest.best.price / cheapest.units ? `: dearer than today's ${gbp(cheapest.best.price / cheapest.units)} each in ${wayName(cheapest.units, v.pack)}` : `: cheaper than today's ${gbp(cheapest.best.price / cheapest.units)} each in ${wayName(cheapest.units, v.pack)}${m.check || m.risk || m.amazon ? "" : ", worth a look"}` : ""}</>}{[m.risk ? `${many(m.risk, "listing")} of this size: check the price first` : "", m.check ? `${many(m.check, "listing")} of this size to check by eye` : "", m.amazon ? `${many(m.amazon, "listing")} of this size sold by Amazon itself` : ""].filter(Boolean).map((x) => ` · ${x}`).join("")}</li>
            ))}</ul>
          </section>
        ) : null}
        <p className="sc-foot">Your share is a rough guide: sales divided equally over all sellers. The cheapest seller and Amazon&apos;s own warehouse sell more. {skipped.length ? `Not counted: ${skipped.join(", ")}.` : ""}</p>
      </div>
    </div>, document.body);
}
