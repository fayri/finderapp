"use client";
// Shortlisted products (owner, 28-29 Dec 2026): everyone sees who shortlisted, accepted or rejected what. The rules are kept by
// the server (api/shortlist); the page only hides what a user can't do anyway.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeepaButton, KeepaPanel } from "@/components/keepa-box";
import { ToolNavigation } from "@/components/tool-navigation";
import { isAmazonSeller } from "@/lib/private-label";
import { withKeepaFee, type SavedCalc } from "@/lib/profit";
import { fillSales, useSale } from "@/lib/sales-store";

type Status = "shortlisted" | "accepted" | "rejected";
type Num = number | null | undefined;
type Item = {
  id: number; asin: string; ean: string; status: Status; by: string; mine: boolean; at: number; decided: string; decidedByMe: boolean; decidedAt: number; reason: string; seen: boolean; sheet: string;
  before: { by: string; reason: string; at: string } | null;
  data: {
    supplier?: { name?: string; file?: string; code?: string; no?: number; serial?: string; ean?: string; title?: string; size?: string; pack?: number; packPrice?: number; unit?: number; kg?: Num; photo?: string; photoPage?: string };
    amazon?: { title?: string; url?: string; image?: string; brand?: string; category?: string; price?: number; size?: string; pack?: string; soldBy?: string; offers?: Num; bought?: string };
    calc?: SavedCalc & { pack?: string; roi?: number };
  };
};
type Full = { row: Array<[string, string]>; lines: Array<[string, string, string]>; amazon: Record<string, unknown>; events: Array<{ action: string; reason: string; at: number; by: string }> };
type List = { me: { id: number; name: string }; items: Item[]; counts: Record<Status, number>; pageSize: number; users: Array<{ id: number; name: string }>; suppliers: string[] };

const gbp = (x: Num) => (typeof x === "number" && Number.isFinite(x) ? `${x < 0 ? "-" : ""}£${Math.abs(x).toFixed(2)}` : "—");
const pct = (x: Num) => (typeof x === "number" && Number.isFinite(x) ? `${x.toFixed(1)}%` : "—");
const when = (t: number | string) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const LABEL: Record<Status, string> = { shortlisted: "Waiting", accepted: "Accepted", rejected: "Rejected" };
const DID: Record<string, string> = { shortlisted: "shortlisted it", accepted: "accepted it", rejected: "rejected it", undone: "took the decision back", removed: "removed it" };
const sheetPin = () => { try { return String(JSON.parse(localStorage.getItem("finder.sheet") || "{}").pin || ""); } catch { return ""; } };
type Answer = { ok?: boolean; error?: string; sheet?: string; loggedOut?: boolean };
const post = (body: Record<string, unknown>): Promise<Answer> => fetch("/api/shortlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, pin: sheetPin() }) })
  .then((r) => r.json()).catch(() => ({ ok: false, error: "No connection. Try again." }));

function Photo({ src, alt }: { src?: string; alt: string }) {
  const [bad, setBad] = useState("");
  // eslint-disable-next-line @next/next/no-img-element
  return <div className="sl-photo">{src && bad !== src ? <img src={src} alt={alt} loading="lazy" onError={() => setBad(src)} /> : <span>No photo</span>}</div>;
}

function Asin({ asin }: { asin: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="sl-asin"><code>{asin}</code>
      <button type="button" className="sl-copy" aria-label={`Copy ASIN ${asin}`} onClick={() => void navigator.clipboard.writeText(asin).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>{copied ? "Copied ✓" : "Copy"}</button></span>
  );
}
/** "300+ a month · Amazon; 300+ a month · 39 rank drops · Keepa" as it was that day -> the two chips of the offers page */
function Sales({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <div className="sl-sales">
      {text.split("; ").map((part) => {
        const keepa = /Keepa/.test(part), guess = /estimate/i.test(part);
        const said = part.replace(/ bought in past month/, " a month").replace(/ · (?:Amazon|Keepa(?: estimate)?)$/, "") + (/Keepa estimate$/.test(part) ? " (estimate)" : "");
        return <span key={part} className={`pc-chip ${keepa ? `pc-keepa-sales${guess ? " is-estimate" : ""}` : "ok"}`}><b>{keepa ? "Keepa" : "Amazon"} sales</b> {said}</span>;
      })}
    </div>
  );
}

function Details({ id }: { id: number }) {
  const [full, setFull] = useState<Full | null>(null), [error, setError] = useState("");
  useEffect(() => { void fetch(`/api/shortlist?id=${id}`).then((r) => r.json()).then((d) => (d?.ok ? setFull(d) : setError(d?.error || "Could not load it."))).catch(() => setError("No connection.")); }, [id]);
  if (error) return <p className="sl-error" role="alert">{error}</p>;
  if (!full) return <p className="sl-muted">Loading…</p>;
  return (
    <div className="sl-details">
      <section>
        <h3>Calculation that day</h3>
        {full.lines.length ? <table><tbody>{full.lines.map(([from, label, value], i) => <tr key={i} className={label.startsWith("Gross profit") ? "is-total" : ""}><td>{from ? <span className={`pc-from ${from.toLowerCase()}`}>{from}</span> : null}{label.split(/(\([^()]*\d[^()]*\))/).map((t, n) => (n % 2 ? <span key={n} className="sl-work">{t}</span> : t))}</td><td className="sl-value">{value}</td></tr>)}</tbody></table> : <p className="sl-muted">No price was known.</p>}
      </section>
      <section>
        <h3>Supplier&apos;s sheet</h3>
        <table><tbody>{full.row.map(([k, v], i) => <tr key={i}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
      </section>
      <section>
        <h3>History</h3>
        <ul>{full.events.map((e, i) => <li key={i}><b>{e.by}</b> {DID[e.action] ?? e.action}{e.reason ? `: “${e.reason}”` : ""} <small>{when(e.at)}</small></li>)}</ul>
      </section>
    </div>
  );
}

function Card({ item, onDone, onSeen }: { item: Item; onDone: (text: string, warn?: string) => void; onSeen: (id: number) => void }) {
  const [open, setOpen] = useState(false), [keepa, setKeepa] = useState(false), [ask, setAsk] = useState<"" | "reject" | "remove">(""), [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const ref = useRef<HTMLElement>(null);
  const s = item.data.supplier ?? {}, a = item.data.amazon ?? {}, c = item.data.calc ?? {}, keepaFee = useSale(item.asin)?.fee ?? null, fixed = withKeepaFee(c, a.category, keepaFee), now = fixed ?? c, name = s.title || a.title || item.asin;
  // "seen" = the card was on another user's screen for a second; from then on it can't be removed
  useEffect(() => {
    const el = ref.current;
    if (!el || item.mine || item.status !== "shortlisted" || typeof IntersectionObserver !== "function") return;
    let t = 0;
    const io = new IntersectionObserver(([e]) => { window.clearTimeout(t); if (e.isIntersecting) t = window.setTimeout(() => { onSeen(item.id); io.disconnect(); }, 1000); }, { threshold: 0.5 });
    io.observe(el);
    return () => { window.clearTimeout(t); io.disconnect(); };
  }, [item.id, item.mine, item.status, onSeen]);
  async function run(body: Record<string, unknown>, text: string) {
    setBusy(true); setError("");
    const d = await post({ ...body, id: item.id });
    setBusy(false);
    if (!d.ok) { setError(d.error || "That did not work. Try again."); return; }
    setAsk("");
    onDone(text, d.sheet ? `The Google Sheet did not follow: ${d.sheet} Delete the row there by hand.` : undefined);
  }
  return (
    <article className={`sl-card is-${item.status}`} ref={ref}>
      <div className="sl-main">
        <div className="sl-photos"><Photo src={s.photo} alt="Supplier photo" /><Photo src={a.image} alt="Amazon photo" /></div>
        <div className="sl-info">
          <h2>{s.serial || s.no ? <span className="sl-no" title={`Number ${s.serial || s.no} in the sheet${s.file ? ` ${s.file}` : ""}: the product number on the offers page`}>No {s.serial || s.no}</span> : null}{name}</h2>
          <a href={a.url || `https://www.amazon.co.uk/dp/${item.asin}`} target="_blank" rel="noreferrer">{a.title || item.asin} ↗</a>
          <dl>
            <div><dt>Supplier</dt><dd>{s.name ? <><b className="sl-supplier">{s.name}</b> · </> : null}Size {s.size || "—"} · Pack {s.pack ?? "—"} · {gbp(s.packPrice)}{s.code ? ` · Supplier SKU ${s.code}` : ""}{item.ean ? ` · EAN ${item.ean}` : ""}</dd></div>
            <div><dt>Amazon</dt><dd>Size {a.size || "—"} · Pack {a.pack || "—"} · {gbp(a.price)}{a.brand ? ` · ${a.brand}` : ""}{a.soldBy ? <> · Seller <b className={isAmazonSeller(a.soldBy) ? "sl-amazon" : ""}>{a.soldBy}</b></> : null}</dd></div>
          </dl>
          <div className="sl-line"><Asin asin={item.asin} /><Sales text={a.bought} /></div>
        </div>
        <div className="sl-profit">
          <strong className={(now.net ?? 0) > 0 ? "is-good" : "is-bad"}>{gbp(now.net)}</strong>
          <small>pack of {c.pack ?? "—"} · margin {pct(now.margin)} · ROI {pct(now.roi)}</small>
          {keepaFee ? <small className="sl-checked" title={`${keepaFee.cat || ""} · ${keepaFee.pct}% at ${gbp(keepaFee.at)}`}>✓ Amazon fee checked</small> : null}
          {fixed ? <small className="sl-fee" title="The calculation in Details and the row in the Google Sheet stay as they were that day">Fee {fixed.pct}% = {gbp(fixed.fee)}, from Keepa{fixed.cat ? ` (${fixed.cat.split(" > ").pop()})` : ""}. That day: {c.feePct}% = {gbp(c.fee)}, profit {gbp(c.net)}</small> : null}
          <span className={`sl-status ${item.status}`}>{LABEL[item.status]}</span>
        </div>
      </div>
      <div className="sl-foot">
        <p>
          Shortlisted by <b>{item.mine ? "you" : item.by}</b> <small>{when(item.at)}</small>
          {item.decided ? <> · {item.status === "accepted" ? "Accepted" : "Rejected"} by <b>{item.decidedByMe ? "you" : item.decided}</b> <small>{when(item.decidedAt)}</small>{item.reason ? <> “{item.reason}”</> : null}</> : null}
          {item.before ? <span className="sl-before"> Rejected before by {item.before.by} ({when(item.before.at)}){item.before.reason ? `: “${item.before.reason}”` : ""}</span> : null}
          {item.sheet === "failed" || item.sheet === "" ? <span className="sl-before"> Not in the Google Sheet. <button type="button" className="sl-link" disabled={busy} onClick={() => void run({ action: "sheet" }, "Saved in the Google Sheet.")}>Send again</button></span> : null}
        </p>
        <div className="sl-actions">
          <KeepaButton asin={item.asin} open={keepa} onToggle={() => setKeepa(!keepa)} />
          <button type="button" className="sl-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide details" : "Details"}</button>
          {item.status === "shortlisted" && !item.mine ? (
            <>
              <button type="button" className="sl-btn is-accept" disabled={busy} onClick={() => void run({ action: "decide", decision: "accepted" }, `Accepted: ${name}`)}>Accept</button>
              <button type="button" className="sl-btn is-reject" disabled={busy} onClick={() => setAsk(ask === "reject" ? "" : "reject")}>Reject</button>
            </>
          ) : null}
          {item.status === "shortlisted" && item.mine ? (item.seen ? <small className="sl-muted">Seen by another user: they accept or reject it now</small>
            : <button type="button" className="sl-btn is-reject" disabled={busy} onClick={() => setAsk("remove")}>Remove</button>) : null}
          {item.decidedByMe ? <button type="button" className="sl-btn" disabled={busy} onClick={() => void run({ action: "undo" }, `Waiting again: ${name}`)}>Undo</button> : null}
        </div>
      </div>
      {ask === "reject" ? (
        <form className="sl-ask" onSubmit={(e) => { e.preventDefault(); void run({ action: "decide", decision: "rejected", reason }, `Rejected: ${name}`); }}>
          <label>Reason (you can leave it empty)<input autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. price too low, wrong variant" /></label>
          <button type="submit" className="sl-btn is-reject" disabled={busy}>Reject</button><button type="button" className="sl-btn" onClick={() => setAsk("")}>Cancel</button>
        </form>
      ) : ask === "remove" ? (
        <div className="sl-ask" role="alertdialog" aria-label="Remove?">
          <span>Remove it from the list{item.sheet === "saved" ? " and its row from the Google Sheet" : ""}?</span>
          <button type="button" className="sl-btn is-reject" disabled={busy} onClick={() => void run({ action: "remove" }, `Removed: ${name}`)}>Remove</button><button type="button" className="sl-btn" onClick={() => setAsk("")}>Cancel</button>
        </div>
      ) : null}
      {error ? <p className="sl-error" role="alert">{error}</p> : null}
      {keepa ? <KeepaPanel asin={item.asin} price={a.price} /> : null}
      {open ? <Details id={item.id} /> : null}
    </article>
  );
}

const SEARCH_IN: Array<[string, string, string]> = [["", "Everything", "title, supplier, EAN, ASIN, SKU, number in sheet"], ["title", "Product title", "words of the title"], ["asin", "ASIN", "B0…"], ["ean", "EAN", "all or part of the EAN"],
  ["code", "Supplier SKU", "all or part of the SKU"], ["no", "Number in sheet", "e.g. 25"]];
const TABS: Array<[Status | "", string]> = [["shortlisted", "Waiting"], ["accepted", "Accepted"], ["rejected", "Rejected"], ["", "All"]];
export function ShortlistPage({ buildVersion }: { buildVersion: string }) {
  const [filter, setFilter] = useState({ status: "shortlisted" as Status | "", user: "", supplier: "", from: "", to: "", q: "", by: "" });
  const [typed, setTyped] = useState(""), [page, setPage] = useState(0);
  const [list, setList] = useState<List | null>(null), [error, setError] = useState(""), [note, setNote] = useState<{ text: string; warn?: string } | null>(null);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    const d = await fetch(`/api/shortlist?${new URLSearchParams({ ...filter, page: String(page) })}`).then((r) => r.json()).catch(() => ({ ok: false, error: "No connection. Reload the page." }));
    if (mine !== asked.current) return; // a newer filter is on its way
    if (d.ok) { setList(d); setError(""); } else setError(d.error || "Could not load the list.");
  }, [filter, page]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  // what the others do shows by itself: every minute, and when you come back to this tab
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") void load(); };
    const t = window.setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", again); };
  }, [load]);
  useEffect(() => { const t = window.setTimeout(() => { setFilter((f) => (f.q === typed.trim() ? f : { ...f, q: typed.trim() })); setPage((p) => (filter.q === typed.trim() ? p : 0)); }, 350); return () => window.clearTimeout(t); }, [typed, filter.q]);
  const seen = useRef(new Set<number>()), timer = useRef(0);
  const onSeen = useCallback((id: number) => {
    seen.current.add(id);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { const ids = [...seen.current]; seen.current.clear(); void post({ action: "seen", ids }); }, 400);
  }, []);
  const set = (patch: Partial<typeof filter>) => { setFilter((f) => ({ ...f, ...patch })); setPage(0); };
  // The right fee of what is still to be decided (owner, 30 Dec 2026): Keepa is asked once per listing, 1 token; never for a loss or Amazon's own
  const feeAsk = (list?.items ?? []).filter((x) => x.status === "shortlisted" && (x.data.calc?.net ?? 0) > 0 && !isAmazonSeller(x.data.amazon?.soldBy || "")).map((x) => x.asin).join(" ");
  useEffect(() => (feeAsk ? fillSales([...new Set(feeAsk.split(" "))], false, () => {}) : undefined), [feeAsk]);
  const count = (s: Status | "") => (list ? (s ? list.counts[s] : list.counts.shortlisted + list.counts.accepted + list.counts.rejected) : 0);
  const total = count(filter.status), pages = Math.max(1, Math.ceil(total / (list?.pageSize || 30))), filtered = !!(filter.user || filter.supplier || filter.from || filter.to || filter.q);
  return (
    <main className="sl-page">
      <header className="topbar finder-topbar"><Link className="brand" href="/offers" aria-label="FinderApp home"><span className="brand-name">finder<span>app</span></span></Link><ToolNavigation active="shortlist" buildVersion={buildVersion} /></header>
      <div className="sl-body">
        <h1>Shortlisted products</h1>
        <div className="sl-tabs" role="group" aria-label="Status">{TABS.map(([s, label]) => <button key={label} type="button" aria-pressed={filter.status === s} onClick={() => set({ status: s })}>{label} ({count(s)})</button>)}</div>
        <div className="sl-filters">
          <label>Search in<select value={filter.by} onChange={(e) => set({ by: e.target.value })}>{SEARCH_IN.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
          <label className="is-wide">Search<input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={SEARCH_IN.find(([v]) => v === filter.by)?.[2]} /></label>
          <label>User<select value={filter.user} onChange={(e) => set({ user: e.target.value })}><option value="">Everyone</option>{list?.users.map((u) => <option key={u.id} value={u.id}>{u.id === list.me.id ? `${u.name} (you)` : u.name}</option>)}</select></label>
          <label>Supplier<select value={filter.supplier} onChange={(e) => set({ supplier: e.target.value })}><option value="">All</option>{list?.suppliers.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>From<input type="date" value={filter.from} max={filter.to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
          <label>To<input type="date" value={filter.to} min={filter.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
          {filtered ? <button type="button" className="sl-btn" onClick={() => { setTyped(""); set({ user: "", supplier: "", from: "", to: "", q: "", by: "" }); }}>Clear filters</button> : null}
        </div>
        {note ? <p className="sl-note" role="status">{note.text}{note.warn ? <b> {note.warn}</b> : null}</p> : null}
        {error ? <p className="sl-error" role="alert">{error}</p> : null}
        {!list ? (error ? null : <p className="sl-muted">Loading…</p>) : !list.items.length ? (
          <p className="sl-empty">{filtered ? "No product fits these filters." : filter.status === "shortlisted" || !filter.status ? <>Nothing here yet. On <Link href="/offers">Supplier offers</Link>, tick a listing and press Shortlist.</> : `Nothing ${filter.status} yet.`}</p>
        ) : list.items.map((x) => <Card key={x.id} item={x} onSeen={onSeen} onDone={(text, warn) => { setNote({ text, warn }); void load(); }} />)}
        {pages > 1 ? <div className="sl-pager"><button type="button" className="sl-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Previous</button><span>Page {page + 1} of {pages}</span><button type="button" className="sl-btn" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next ›</button></div> : null}
      </div>
    </main>
  );
}
