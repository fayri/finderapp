// ProfitPeek calculator (owner's extension v1.6.1, shared.js PPS.calculate), Pro seller: no per-item fee.
// Same formula as the Product Finder Claude page and tools/margin_calc.py (seller "pro", no discount).

export type FeePreset = "flat" | "beauty" | "grocery" | "home" | "kitchen" | "tools" | "baby" | "clothing" | "vitamins" | "petfood" | "jewellery";

export const PRESETS: Record<FeePreset, { name: string; tiers: string; pct: number; min: number }> = {
  flat: { name: "Most categories 15%", tiers: "", pct: 15, min: 0.25 },
  beauty: { name: "Beauty / Health 8% to £10, then 15%", tiers: "8 <=10, 15", pct: 15, min: 0.25 },
  grocery: { name: "Grocery 5% to £10, then 15%", tiers: "5 <=10, 15", pct: 15, min: 0.25 },
  home: { name: "Home Products 8% to £20, then 15%", tiers: "8 <=20, 15", pct: 15, min: 0.25 },
  kitchen: { name: "Kitchen 15%", tiers: "", pct: 15, min: 0.25 },
  tools: { name: "Tools / DIY 13%", tiers: "", pct: 13, min: 0.25 },
  baby: { name: "Baby 8% to £10, then 15%", tiers: "8 <=10, 15", pct: 15, min: 0.25 },
  clothing: { name: "Clothing 5% to £15, 10% to £20, then 15%", tiers: "5 <=15, 10 <=20, 15", pct: 15, min: 0.25 },
  vitamins: { name: "Vitamins / Supplements 5% to £10, then 15%", tiers: "5 <=10, 15", pct: 15, min: 0.25 },
  petfood: { name: "Pet Food / Clothing 5% to £10, then 15%", tiers: "5 <=10, 15", pct: 15, min: 0.25 },
  jewellery: { name: "Jewellery 20% to £225, then 5%", tiers: "20 <=225, 5", pct: 5, min: 0.25 },
};

// Amazon category (breadcrumb "Home & Kitchen > Kitchen & Dining > ..." or a page category word) -> fee preset.
// Same mapping as the Research Desk (research_desk_calc.js presetFor, Amazon UK fee table read 12 Nov 2026);
// anything unclear is costed at the higher rate.
export function presetFor(category: string | undefined): FeePreset {
  const c = String(category || "").toLowerCase().replace(/[\u203a\u00bb|/]/g, ">");
  const has = (...w: string[]) => w.some((x) => c.includes(x));
  if (!c) return "flat";
  if (has("baby")) return "baby";
  if (has("vitamin", "supplement")) return "vitamins";
  if (has("grocer", "gourmet")) return "grocery";
  if (/\bpets?\b/.test(c) && has("food", "treat", "clothing", "clothes")) return "petfood";
  if (has("beauty", "health", "personal care", "drugstore")) return "beauty";
  if (has("jewel") && !has("clean", "care", "accessor")) return "jewellery"; // "Jewellery Accessories > Cleaning & Care" is a polish, not jewellery (owner, 30 Dec 2026: Goddards)
  if (has("diy", "tools", "home improvement", "adhesive")) return "tools";
  if (has("home products")) return "home";
  if (has("kitchen", "home")) return "kitchen";
  if (has("clothing", "shoes", "fashion")) return "clothing";
  return "flat";
}

// Keepa's referral fee of a listing (owner, 30 Dec 2026: "I want the correct category fee from Keepa"). at = the price in £ Keepa
// most likely worked it out at. Keepa gives one percentage at one price, worked out from pennies (£0.60 of £7.49 = 8.01%), and
// Amazon's fee changes with the price (8% to £20, then 15%). So the row of Amazon's table that gives this percentage at that price
// is used, first the one of the listing's own category; a percentage no row gives (7% electronics) is used as it is.
export type KeepaFee = { pct: number; at: number; cat?: string }; // cat = Amazon's category path as Keepa has it
const gives = (p: FeePreset, f: KeepaFee) => {
  const row = PRESETS[p], rate = rateFor(row.tiers, row.pct, f.at), near = 0.06 + 0.5 / f.at; // half a penny either way
  // ... or the penny rounded up: £0.50 of £3.27 = 15.29% is the 15% row (Tate & Lyle sugar, 1 Jan 2027)
  return Math.abs(rate - f.pct) <= near || (f.pct > rate && f.pct - rate <= 0.02 + 1 / f.at) || (rate * f.at < row.min * 100 && Math.abs((row.min * 100) / f.at - f.pct) <= near); // or the £0.25 minimum
};
/** The fee that answers of Keepa prove for one selling price. sure = no other row of the table fits them and gives another fee at this
 *  price (15% at £30 does not say what £15 pays); not sure, or answers that contradict each other = the higher fee. */
export function feeByKeepa(known: KeepaFee[], own: FeePreset, price: number, others = false): { preset: FeePreset; pct?: number; sure: boolean } | null {
  const list = known.filter((f) => f.pct > 0 && f.at > 0);
  if (!list.length) return null;
  const at = (p: FeePreset) => rateFor(PRESETS[p].tiers, PRESETS[p].pct, price), top = (l: FeePreset[]) => l.reduce((a, b) => (at(b) > at(a) ? b : a));
  // others = fees of other listings, not of this one: 8% at £7.99 is the home row (8% to £20) or the beauty row (8% to £10), so at £19.99 it is
  // not proven and the higher one counts (product 556, 12 refills)
  const rows = [...new Set<FeePreset>([own, "flat", "tools", "home", "grocery", ...(others ? ["beauty" as const] : [])])], fit = rows.filter((p) => list.every((f) => gives(p, f)));
  if (fit.length) return { preset: top(fit), sure: new Set(fit.map(at)).size === 1 };
  const each = list.map((f) => { const l = rows.filter((p) => gives(p, f)), whole = Math.round(f.pct); return l.length ? { preset: top(l) } : { preset: own, pct: Math.abs(whole - f.pct) <= 0.06 + 0.5 / f.at ? whole : Math.round(f.pct * 100) / 100 }; });
  const rate = (e: { preset: FeePreset; pct?: number }) => e.pct ?? at(e.preset), best = each.reduce((a, b) => (rate(b) > rate(a) ? b : a));
  return { ...best, sure: each.every((e) => rate(e) === rate(best)) };
}

export interface ProfitSettings {
  ship: number; // shipping per parcel under 2 kg (Next Day, rate card section 43)
  shipMed?: number; // parcel 2 kg to 15 kg
  shipHeavy?: number; // parcel over 15 kg (team does not usually select these: row flagged)
  misc: number; // small packaging, parcels under 2 kg
  miscMed?: number; // medium box, 2 kg to 15 kg (brain sections 43, 61)
  vatPct: number;
  dsfPct: number;
  targetRoi: number;
  preset: FeePreset;
  costIs?: "pack" | "unit";
  bestFrom?: number; // rules (owner, 29 Dec 2026): sales a month for BEST (300) and GOOD (50); side bar
  goodFrom?: number;
  keepaFrom?: number; // Keepa is asked for the sales of every match with this gross profit (owner, 29 Dec 2026: £1)
  minProfit?: number; // a listing is "Profitable" from this gross profit (owner, 7 Dec 2026: £0.50); below it and above £0 is "Low profit"
  checkFrom?: number; // a gross profit from here is suspicious: "check the price" (owner, 27 Dec 2026: was fixed at £3); 0 = never
  dsfOn?: boolean; // digital services fee charged (default true; sellerassistant.app leaves it out) // what the file's cost column holds (default: the supplier pack / sterling price)
}

// Digital services fee off by default: sellerassistant.app (the owner's reference) does not charge it; the checkbox adds it.
export const DEFAULT_PROFIT_SETTINGS: ProfitSettings = { ship: 2.07, shipMed: 2.7, shipHeavy: 4.59, misc: 0.12, miscMed: 0.35, vatPct: 20, dsfPct: 2, dsfOn: false, targetRoi: 25, preset: "flat", minProfit: 0.5, checkFrom: 3 };

// Owner (2 Dec 2026): always round UP (ceil). Money to the penny, percentages to 0.1. The tiny offset stops float
// noise (2.0000000001) from adding a penny.
export const ceil2 = (x: number) => (Number.isFinite(x) ? Math.ceil(x * 100 - 1e-7) / 100 : x);
export const ceil1 = (x: number) => (Number.isFinite(x) ? Math.ceil(x * 10 - 1e-7) / 10 : x);
// Owner, 28-29 Dec 2026: "use ceil for calculations", "4 decimal places, so the calculation will be correct up to 2". Every amount
// is worked out to 4 decimals (the 4th rounded up) and added up like that; only the result is shown in pennies.
export const ceil4 = (x: number) => (Number.isFinite(x) ? Math.ceil(x * 1e4 - 1e-6) / 1e4 : x);
const round4 = (x: number) => Math.round(x * 1e4) / 1e4; // clears float noise of sums and differences
const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

function rateFor(tiers: string, fallback: number, price: number): number {
  const list: { pct: number; max: number }[] = [];
  let fb: number | null = null;
  tiers.split(",").forEach((part) => {
    const m = part.trim().match(/^(\d+(?:\.\d+)?)\s*(?:<=\s*(\d+(?:\.\d+)?))?$/);
    if (!m) return;
    if (m[2] !== undefined) list.push({ pct: +m[1], max: +m[2] });
    else fb = +m[1];
  });
  if (!list.length) return fallback;
  const hit = list.sort((a, b) => a.max - b.max).find((t) => price <= t.max);
  return hit ? hit.pct : (fb ?? fallback);
}

export interface ProfitResult {
  price: number;
  refPct: number;
  referral: number;
  referralMin: boolean;
  dsf: number;
  fees: number;
  vat: number;
  ship: number;
  misc: number;
  cog: number;
  totalCost: number;
  net: number;
  margin: number;
  roi: number;
  breakEven: number;
  maxBuy: number;
}

export type SavedCalc = { net?: number; margin?: number; price?: number; cost?: number; shipping?: number; packaging?: number; fee?: number; feePct?: number; feeName?: string };
/** A calculation kept earlier (Shortlisted page) with Keepa's fee; null = nothing to correct: no fee known, your own fee, or the same */
export function withKeepaFee(c: SavedCalc, category: string | undefined, f: KeepaFee | null): { net: number; margin: number; roi: number; pct: number; fee: number; cat: string } | null {
  const by = f && c.price ? feeByKeepa([f], presetFor(category), c.price) : null;
  if (!by || !c.price || c.fee === undefined || c.net === undefined || /^(Own fee|Keepa)/.test(c.feeName || "")) return null;
  const row = PRESETS[by.preset], pct = by.pct ?? rateFor(row.tiers, row.pct, c.price), fee = Math.max(ceil4((c.price * pct) / 100), row.min);
  if (Math.abs(fee - c.fee) < 0.005) return null;
  const net = round4(c.net + c.fee - fee), capital = (c.cost ?? 0) + (c.shipping ?? 0) + (c.packaging ?? 0);
  return { net, margin: (net / c.price) * 100, roi: capital > 0 ? (net / capital) * 100 : NaN, pct, fee, cat: f?.cat || "" };
}

export function calculateProfit(price0: number, cog0: number, s: ProfitSettings, preset: FeePreset = s.preset, ownPct?: number): ProfitResult {
  const p = PRESETS[preset] ?? PRESETS.flat, price = ceil4(price0), cog = ceil4(cog0);
  const refPct = ownPct && ownPct > 0 ? ownPct : rateFor(p.tiers, p.pct, price); // ownPct: the fee typed for this one listing
  const r = refPct / 100;
  const referralRaw = ceil4(price * r);
  const referral = price > 0 ? Math.max(referralRaw, p.min) : 0;
  const dsfPct = s.dsfOn === false ? 0 : s.dsfPct;
  const dsf = ceil4(referral * (dsfPct / 100));
  const fees = referral + dsf;
  const v = s.vatPct / 100;
  const vat = ceil4(price * (v / (1 + v)));
  const totalCost = round4(s.ship + fees + vat + s.misc + cog);
  const net = round4(price - totalCost);
  const capital = cog + s.ship + s.misc;
  const k = 1 + dsfPct / 100;
  const denom = 1 - k * r - v / (1 + v);
  const t = s.targetRoi / 100;
  return {
    price, refPct, referral, referralMin: referral > referralRaw, dsf, fees: round4(fees), vat, ship: s.ship, misc: s.misc, cog, totalCost, net,
    margin: price > 0 ? (net / price) * 100 : NaN,
    roi: capital > 0 ? (net / capital) * 100 : NaN,
    breakEven: denom > 0 ? ceil2((s.ship + s.misc + cog) / denom) : Infinity,
    maxBuy: round2((price * (1 - k * r - v / (1 + v)) - s.ship * (1 + t) - s.misc * (1 + t)) / (1 + t)),
  };
}

export function parsePounds(text: string | undefined): number {
  if (!text || !text.includes("£")) return NaN; // UK marketplace only: never treat $ or € as £
  const m = text.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

export function parseCost(text: string | undefined): number {
  const m = String(text ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

// Parcel weight and packaging slot (brain section 61, Research Desk parcelWeight): shipping is one figure for every
// parcel; packaging is the small packaging under 2 kg, the medium box from 2 kg to 15 kg, over 15 kg "check".
// Weight: supplier weight for one piece x pieces, else the size in the supplier title, then the listing title
// (1 ml = 1 g, +10%, +30 g a container), else the lightest slot (assumed).
const SIZE_KG: Record<string, number> = { ml: 0.001, cl: 0.01, l: 1, ltr: 1, litre: 1, litres: 1, g: 0.001, kg: 1, oz: 0.02835, lb: 0.4536 };
function sizeKg(t: string): { kg: number; count: number; text: string } | null {
  const s = String(t || "").toLowerCase().replace(/\u00d7/g, "x"), U = "(ml|cl|ltr|litres?|l|kg|g|oz|lb)\\b";
  let m = s.match(new RegExp("(?<![\\d.])(\\d+)\\s*x\\s*(\\d+(?:\\.\\d+)?)\\s*" + U));
  if (m) return { kg: +m[1] * +m[2] * SIZE_KG[m[3]], count: +m[1], text: `${m[1]} x ${m[2]}${m[3]}` };
  m = s.match(new RegExp("(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*" + U));
  return m ? { kg: +m[1] * SIZE_KG[m[2]], count: 1, text: m[1] + m[2] } : null;
}
export interface ParcelWeight { kg: number | null; slot: "small" | "medium" | "heavy"; why: string }
// listingUnits: how many units the listing itself holds, when fewer than that are costed (Amazon 12, supplier 6 -> 6)
export function parcelWeight(listingTitle: string, supplierTitle: string, units: number, supUnitKg?: number, listingUnits = units): ParcelWeight {
  const u = Math.max(1, units || 1), k3 = (n: number) => Math.round(n * 1000) / 1000;
  let kg: number | null = null, why = "no weight or size found: lightest slot assumed";
  const a = sizeKg(supplierTitle), b = sizeKg(listingTitle);
  if (supUnitKg && supUnitKg > 0) { kg = supUnitKg * u; why = `${k3(supUnitKg)} kg a piece (supplier list)${u > 1 ? ` x ${u}` : ""}`; }
  else if (a && a.kg > 0) { kg = (a.kg * 1.1 + 0.03 * a.count) * u; why = `estimated from the supplier title (${a.text})${u > 1 ? ` x ${u}` : ""}`; }
  else if (b && b.kg > 0) { kg = b.count > 1 ? (b.kg * 1.1 + 0.03 * b.count) * (u / Math.max(u, listingUnits || 1)) : (b.kg * 1.1 + 0.03) * u; why = `estimated from the listing title (${b.text})${b.count === 1 && u > 1 ? ` x ${u}` : ""}`; }
  const slot = kg == null || kg < 2 ? "small" : kg <= 15 ? "medium" : "heavy";
  return { kg: kg == null ? null : k3(kg), slot, why };
}

// Shipping and packaging are PER PARCEL, chosen by the parcel's weight slab (owner, 2 Dec 2026 14:08: a parcel can hold
// several items; 0.1 kg or 0.2 kg is the same under-2 kg slab, so the price does not change).
export function parcelCosts(slot: ParcelWeight["slot"], s: ProfitSettings): { ship: number; misc: number } {
  if (slot === "small") return { ship: s.ship, misc: s.misc };
  if (slot === "medium") return { ship: s.shipMed ?? 2.7, misc: s.miscMed ?? 0.35 };
  return { ship: s.shipHeavy ?? 4.59, misc: s.miscMed ?? 0.35 };
}
