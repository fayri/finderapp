"use client";

import { Search } from "lucide-react";
import { type FormEvent, useState } from "react";

export interface SingleItem {
  title: string;
  size: string;
  pack: string;
  ean: string;
  brand: string;
  imageUrl: string;
  cost: string;
}

// One product typed in by hand. It runs through exactly the same search as a file (the Chrome extension in your own
// Chrome: UK address, £ prices, lowest new offer, profit, Google Sheet). The old version used the Render server search,
// which was switched off on 1 Dec (German results, no prices), so it no longer worked (owner, 3 Dec 2026).
export function AmazonSingleItemTest({ onRun, disabled, extensionReady }: { onRun: (item: SingleItem) => void; disabled: boolean; extensionReady: boolean }) {
  const [item, setItem] = useState<SingleItem>({ title: "", size: "", pack: "", ean: "", brand: "", imageUrl: "", cost: "" });
  const [error, setError] = useState("");
  const set = (key: keyof SingleItem) => (e: React.ChangeEvent<HTMLInputElement>) => setItem({ ...item, [key]: e.target.value });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item.title.trim()) { setError("Type the supplier title (brand first, e.g. ZOFLORA DISINFECTANT - LEMON ZING)."); return; }
    if (!item.size.trim()) { setError("Size is needed (e.g. 120ml, 6pk): brand and size must both match."); return; }
    setError("");
    onRun(Object.fromEntries(Object.entries(item).map(([k, v]) => [k, v.trim()])) as unknown as SingleItem);
  }
  const field = (key: keyof SingleItem, label: string, placeholder: string, width = "160px") => (
    <label style={{ display: "grid", gap: "3px", fontSize: "12px", color: "#64748b" }}>
      {label}
      <input value={item[key]} onChange={set(key)} placeholder={placeholder} disabled={disabled}
        style={{ width, padding: "7px 9px", border: "1px solid #cbd5e1", borderRadius: "7px", fontSize: "14px" }} />
    </label>
  );
  return (
    <section className="upload-section" aria-labelledby="single-item-title" style={{ marginBottom: "18px" }}>
      <p className="section-kicker">Quick test</p>
      <h2 id="single-item-title" style={{ marginTop: 0 }}>Search one product</h2>
      <form onSubmit={submit} style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "end" }}>
        {field("title", "Supplier title *", "ZOFLORA DISINFECTANT - LEMON ZING", "320px")}
        {field("size", "Size *", "120ml", "90px")}
        {field("pack", "Supplier pack", "12", "70px")}
        {field("cost", "Pack price £", "5.75", "80px")}
        {field("ean", "EAN", "5011309300125", "140px")}
        {field("brand", "Brand (if not first word)", "", "130px")}
        {field("imageUrl", "Supplier photo link", "https://…", "200px")}
        <button type="submit" className="primary-button" disabled={disabled || !extensionReady}>
          <Search size={15} aria-hidden="true" /> Search Amazon UK
        </button>
      </form>
      {!extensionReady ? <p className="run-estimate" style={{ color: "#b45309" }}>Needs the Product Finder Chrome extension (same as the file search).</p> : null}
      {error ? <p className="inline-error" role="alert">{error}</p> : null}
    </section>
  );
}
