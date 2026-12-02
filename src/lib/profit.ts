// ProfitPeek calculator (owner's extension v1.6.1, shared.js PPS.calculate), Pro seller: no per-item fee.
// Same formula as the Product Finder Claude page and tools/margin_calc.py (seller "pro", no discount).

export type FeePreset = "flat" | "beauty" | "grocery" | "home" | "kitchen" | "tools" | "baby" | "clothing";

export const PRESETS: Record<FeePreset, { name: string; tiers: string; pct: number; min: number }> = {
  flat: { name: "Most categories 15%", tiers: "", pct: 15, min: 0.25 },
  beauty: { name: "Beauty / Health 8% to £10, then 15%", tiers: "8 <=10, 15", pct: 15, min: 0.25 },
  grocery: { name: "Grocery 5% to £10, then 15%", tiers: "5 <=10, 15", pct: 15, min: 0.25 },
  home: { name: "Home Products 8% to £20, then 15%", tiers: "8 <=20, 15", pct: 15, min: 0.25 },
  kitchen: { name: "Kitchen 15%", tiers: "", pct: 15, min: 0.25 },
  tools: { name: "Tools / DIY 13%", tiers: "", pct: 13, min: 0.25 },
  baby: { name: "Baby 8% to £10, then 15%", tiers: "8 <=10, 15", pct: 15, min: 0.25 },
  clothing: { name: "Clothing 5% to £15, 10% to £20, then 15%", tiers: "5 <=15, 10 <=20, 15", pct: 15, min: 0.25 },
};

export interface ProfitSettings {
  ship: number;
  misc: number;
  vatPct: number;
  dsfPct: number;
  targetRoi: number;
  preset: FeePreset;
}

export const DEFAULT_PROFIT_SETTINGS: ProfitSettings = { ship: 2.07, misc: 0.12, vatPct: 20, dsfPct: 2, targetRoi: 25, preset: "flat" };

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

export function calculateProfit(price: number, cog: number, s: ProfitSettings, preset: FeePreset = s.preset): ProfitResult {
  const p = PRESETS[preset] ?? PRESETS.flat;
  const refPct = rateFor(p.tiers, p.pct, price);
  const r = refPct / 100;
  const referralRaw = round2(price * r);
  const referral = price > 0 ? Math.max(referralRaw, p.min) : 0;
  const dsf = round2(referral * (s.dsfPct / 100));
  const fees = referral + dsf;
  const v = s.vatPct / 100;
  const vat = price * (v / (1 + v));
  const totalCost = s.ship + fees + vat + s.misc + cog;
  const net = price - totalCost;
  const capital = cog + s.ship + s.misc;
  const k = 1 + s.dsfPct / 100;
  const denom = 1 - k * r - v / (1 + v);
  const t = s.targetRoi / 100;
  return {
    price, refPct, referral, referralMin: referral > referralRaw, dsf, fees, vat, ship: s.ship, misc: s.misc, cog, totalCost, net,
    margin: price > 0 ? (net / price) * 100 : NaN,
    roi: capital > 0 ? (net / capital) * 100 : NaN,
    breakEven: denom > 0 ? (s.ship + s.misc + cog) / denom : Infinity,
    maxBuy: (price * (1 - k * r - v / (1 + v)) - s.ship * (1 + t) - s.misc * (1 + t)) / (1 + t),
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
