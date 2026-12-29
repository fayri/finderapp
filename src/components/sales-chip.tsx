"use client";
import { useEffect, useState } from "react";
import { amazonText, fillSales, keepaText, useSale, type SalesNote } from "@/lib/sales-store";

// Two chips, so it is always clear who says it (owner, 29 Dec 2026). match = Keepa is asked for this listing by itself
export function SalesChip({ asin, label, match = false }: { asin: string; label?: string; match?: boolean }) {
  const s = useSale(asin), a = amazonText(label, s), k = keepaText(s);
  return (
    <>
      {a ? <span className="pc-chip ok" title={a.why}><b>Amazon sales</b> {a.text}</span> : null}
      {k ? <span className={`pc-chip pc-keepa-sales${k.sure ? "" : " is-estimate"}`} title={k.why}><b>Keepa sales</b> {k.text}</span>
        : match && asin ? <span className="pc-chip pc-sales-wait" title="Keepa is asked for it by itself, the best listings first (1 a minute)"><b>Keepa sales</b> waiting</span> : null}
    </>
  );
}

const long = (minutes: number) => (minutes < 90 ? `${Math.max(1, Math.round(minutes))} min` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`);
/** The line in the left panel, and what keeps the filling going while the page is open */
export function SalesStatus({ asins }: { asins: string[] }) {
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem("finder.salesPaused") === "1"; } catch { return false; } });
  const [note, setNote] = useState<SalesNote | null>(null);
  useEffect(() => fillSales(asins, paused, setNote), [asins, paused]);
  if (!asins.length) return <p className="side-muted">No listing is close enough to your product with enough profit yet, so Keepa is not asked.</p>;
  const left = note?.left ?? 0;
  return (
    <p className="side-muted" role="status">
      <b>Keepa sales:</b> {note?.known ?? 0} of {asins.length} listings.{" "}
      {!note ? "" : left && note.error ? <span className="warn-text">{note.error}</span> : left ? paused ? "Paused." : `The other ${left} take about ${long(left / Math.max(1, note.rate))} (${note.rate} a minute) while this page is open, the best first.` : ""}
      {note && left && !note.error ? <> <button type="button" className="pc-linkbtn" onClick={() => { const v = !paused; setPaused(v); try { localStorage.setItem("finder.salesPaused", v ? "1" : "0"); } catch { /* per browser only */ } }}>{paused ? "Carry on" : "Pause"}</button></> : null}
    </p>
  );
}
