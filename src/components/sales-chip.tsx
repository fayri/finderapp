"use client";
import { useEffect, useState } from "react";
import { fillSales, saleText, useSale, type SalesNote } from "@/lib/sales-store";

export function SalesChip({ asin, label, match = false }: { asin: string; label?: string; match?: boolean }) {
  const t = saleText(label, useSale(asin));
  if (!t) return match && asin ? <span className="pc-chip pc-sales-wait" title="Amazon shows no number on the search page. Keepa is asked for it by itself, the best listings first"><b>Sales</b> not read yet</span> : null;
  return <span className={`pc-chip${t.sure ? " ok" : ""}`} title={t.why}><b>Sales</b> {t.text}</span>;
}

const long = (minutes: number) => (minutes < 90 ? `${Math.max(1, Math.round(minutes))} min` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`);
/** The line in the left panel, and what keeps the filling going while the page is open */
export function SalesStatus({ asins }: { asins: { total: number; labelled: number; ask: string[] } }) {
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem("finder.salesPaused") === "1"; } catch { return false; } });
  const [note, setNote] = useState<SalesNote | null>(null);
  useEffect(() => fillSales(asins.ask, paused, setNote), [asins, paused]);
  if (!asins.total) return <p className="side-muted">No listing passes the product and profit rules yet, so Keepa is not asked.</p>;
  const known = asins.labelled + (note?.known ?? 0), left = note?.left ?? 0;
  return (
    <p className="side-muted" role="status">
      <b>Monthly sales:</b> {known} of {asins.total} listings that are surely your product with enough profit.{" "}
      {!note ? "" : left && note.error ? <span className="warn-text">{note.error}</span> : left ? paused ? "Keepa is paused." : `Keepa fills the other ${left}, about ${long(left / Math.max(1, note.rate))} (${note.rate} a minute) while this page is open.` : ""}
      {note && left && !note.error ? <> <button type="button" className="pc-linkbtn" onClick={() => { const v = !paused; setPaused(v); try { localStorage.setItem("finder.salesPaused", v ? "1" : "0"); } catch { /* per browser only */ } }}>{paused ? "Carry on" : "Pause"}</button></> : null}
    </p>
  );
}
