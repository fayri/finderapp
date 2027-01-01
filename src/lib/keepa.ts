// What is kept of a Keepa answer (a few KB instead of up to 100): prices in pence, counts as they are, null = not known.
// Field names and rules: keepa.com/api-docs (read 29 Dec 2026).
import type { KeepaFee } from "@/lib/profit";
export type Point = [number, number | null]; // time (ms), value
export type KeepaData = {
  none?: true; // Keepa has nothing on this ASIN
  title?: string; category?: string; updated?: number;
  sold: number | null; // Amazon's "bought in past month": at least this many
  rank: number | null; rank30: number | null; rank90: number | null; drops30: number | null; drops90: number | null;
  buyBox: number | null; buyBox30: number | null; buyBox90: number | null; buyBoxMin: number | null; buyBoxMax: number | null; // with shipping
  buyBoxAmazon: boolean | null; buyBoxFba: boolean | null; amazonShare: number | null; winners: number | null; // last 90 days
  low: number | null; low90: number | null; offers: number | null; offers90: number | null;
  amazon: number | null; amazonOut90: number | null; // Amazon's own price; % of the last 90 days it had none
  fee?: KeepaFee | null; // Amazon's referral fee % (30 Dec 2026; answers kept from before do not have it)
  tree?: string[]; type?: string; group?: string; rankGroup?: string; // Amazon's category path, product type, website and sales rank group
  eans?: string[]; size?: string; items?: number | null; packWeight?: number | null; itemWeight?: number | null; // as Amazon's catalogue has them; grams
  // Price history like Keepa's own page (owner, 31 Dec 2026), information only: now, the 90 / 180 / 365-day averages, lowest and highest of 365 days
  history?: Array<{ name: string; kind: "price" | "count" | "rank"; now: number | null; avg: Array<number | null>; lo: number | null; hi: number | null }>;
  chart: { price: Point[]; amazon: Point[]; rank: Point[] };
};
const pathOf = (p: Raw) => (Array.isArray(p.categoryTree) ? (p.categoryTree as Array<{ name?: string }>) : []).map((c) => c?.name).filter(Boolean).join(" > ").slice(0, 300);
/** The referral fee %, and the price it is worked out at: "the current offer price", else a made-up £100, so without a price it is not used */
export function feeOf(product: unknown): KeepaFee | null {
  const p = (product ?? {}) as Raw, s = (p.stats ?? {}) as Raw, now = (s.current ?? []) as number[];
  const pct = num(p.referralFeePercentage) || num(p.referralFeePercent), at = num(s.buyBoxPrice) || num(now[BUY_BOX]) || num(now[NEW]) || num(now[AMAZON]);
  return pct && pct <= 100 && at ? { pct: Math.round(pct * 100) / 100, at: at / 100, cat: pathOf(p) } : null;
}
const AMAZON = 0, NEW = 1, SALES = 3, LIST = 4, COUNT_NEW = 11, BUY_BOX = 18; // places in Keepa's csv and statistics lists
const AMAZON_UK = "A3P5ROKL5A1OLE"; // Amazon's own seller number on amazon.co.uk
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const time = (m: number) => (m + 21_564_000) * 60_000; // Keepa minutes -> ms
type Raw = Record<string, unknown>;

/** A price or rank list: [time, value, ...], or [time, price, shipping, ...] */
function series(list: unknown, step: 2 | 3): Point[] {
  const a = Array.isArray(list) ? (list as number[]) : [], out: Point[] = [];
  for (let i = 0; i + step <= a.length; i += step) out.push([time(a[i]), a[i + 1] < 0 ? null : a[i + 1] + (step === 3 ? Math.max(0, a[i + 2]) : 0)]);
  return out;
}
function thin(out: Point[]): Point[] {
  if (out.length <= 150) return out;
  const every = out.length / 150;
  return Array.from({ length: 150 }, (_, i) => out[i === 149 ? out.length - 1 : Math.floor(i * every)]);
}

export function compactKeepa(product: unknown): KeepaData {
  const p = (product ?? {}) as Raw, s = (p.stats ?? {}) as Raw, csv = (Array.isArray(p.csv) ? p.csv : []) as unknown[];
  const at = (field: string, i: number) => num((s[field] as number[] | undefined)?.[i]), edge = (field: string, i: number) => num((s[field] as number[][] | undefined)?.[i]?.[1]);
  const won = s.buyBoxStats && typeof s.buyBoxStats === "object" ? Object.entries(s.buyBoxStats as Record<string, { percentageWon?: number }>) : null;
  const amazonIds = new Set([AMAZON_UK, s.buyBoxIsAmazon === true ? String(s.buyBoxSellerId) : ""]);
  const holder = typeof s.buyBoxSellerId === "string" && !s.buyBoxSellerId.startsWith("-"), bb = num(s.buyBoxPrice), root = (p.categoryTree as Array<{ catId?: number; name?: string }> | null) ?? [];
  const line = (name: string, kind: "price" | "count" | "rank", i: number, now = at("current", i)) => {
    const [lo, hi] = range(csv[i], i === BUY_BOX ? 3 : 2), avg = ["avg90", "avg180", "avg365"].map((f) => at(f, i));
    return { name, kind, now, avg, lo, hi };
  };
  const shipped = bb !== null ? bb + (num(s.buyBoxShipping) ?? 0) : at("current", BUY_BOX), from90 = Date.now() - 90 * 86_400_000;
  // 90 days for the charts: the last change before that is the price the first day starts with
  const last90 = (list: Point[]) => { const i = list.findIndex(([t]) => t >= from90); return i < 0 ? list.slice(-1) : list.slice(Math.max(0, i - 1)); };
  return {
    ...(!product || p.productType === 3 || p.productType === 4 || (!p.title && !csv.some(Boolean)) ? { none: true as const } : {}),
    title: String(p.title ?? "").slice(0, 300), category: String((root.find((c) => c.catId === p.salesRankReference) ?? root[0])?.name ?? "").slice(0, 80), updated: num(p.lastUpdate) ? time(p.lastUpdate as number) : undefined,
    fee: feeOf(p), tree: root.map((c) => String(c.name ?? "")).filter(Boolean), type: String(p.type ?? "").slice(0, 80), group: String(p.websiteDisplayGroupName ?? p.websiteDisplayGroup ?? "").slice(0, 80), rankGroup: String(p.salesRankDisplayGroup ?? "").slice(0, 80), eans: (Array.isArray(p.eanList) ? p.eanList : []).map(String).slice(0, 12), size: String(p.size ?? "").slice(0, 80), items: num(p.numberOfItems) || null, packWeight: num(p.packageWeight) || null, itemWeight: num(p.itemWeight) || null,
    sold: num(p.monthlySold),
    rank: at("current", SALES), rank30: at("avg30", SALES), rank90: at("avg90", SALES), drops30: num(s.salesRankDrops30), drops90: num(s.salesRankDrops90),
    buyBox: bb !== null ? bb + (num(s.buyBoxShipping) ?? 0) : at("current", BUY_BOX), buyBox30: at("avg30", BUY_BOX), buyBox90: at("avg90", BUY_BOX), buyBoxMin: edge("minInInterval", BUY_BOX), buyBoxMax: edge("maxInInterval", BUY_BOX),
    buyBoxAmazon: holder ? s.buyBoxIsAmazon === true || s.buyBoxSellerId === AMAZON_UK : null, buyBoxFba: holder && typeof s.buyBoxIsFBA === "boolean" ? s.buyBoxIsFBA : null,
    amazonShare: won?.length ? Math.round(won.filter(([id]) => amazonIds.has(id)).reduce((t, [, x]) => t + (num(x?.percentageWon) ?? 0), 0)) : null, winners: won?.length ?? null,
    low: at("current", NEW), low90: at("avg90", NEW), offers: at("current", COUNT_NEW), offers90: at("avg90", COUNT_NEW),
    amazon: at("current", AMAZON), amazonOut90: at("outOfStockPercentage90", AMAZON),
    history: [line("Buy Box", "price", BUY_BOX, shipped), line("Amazon", "price", AMAZON), line("New, lowest", "price", NEW), line("List price", "price", LIST), line("New offers", "count", COUNT_NEW), line("Sales rank", "rank", SALES)]
      .filter((x) => x.now !== null || x.avg.some((v) => v !== null)),
    chart: { price: thin(last90(csv[BUY_BOX] && series(csv[BUY_BOX], 3).length ? series(csv[BUY_BOX], 3) : series(csv[NEW], 2))), amazon: thin(last90(series(csv[AMAZON], 2))), rank: thin(last90(series(csv[SALES], 2))) },
  };
}

/** Lowest and highest of a price or rank list; the request asks for 365 days */
function range(list: unknown, step: 2 | 3): [number | null, number | null] {
  const a = Array.isArray(list) ? (list as number[]) : [], v: number[] = [];
  for (let i = 0; i + step <= a.length; i += step) if (a[i + 1] >= 0) v.push(a[i + 1] + (step === 3 ? Math.max(0, a[i + 2]) : 0));
  return v.length ? [Math.min(...v), Math.max(...v)] : [null, null];
}

/** Monthly sales only (asked for many listings at once) */
export function salesOf(product: unknown): { sold: number | null; drops: number | null; rank: number | null; price90: number | null; fee: KeepaFee | null; cat: string } {
  const p = (product ?? {}) as Raw, s = (p.stats ?? {}) as Raw, rank = num((s.current as number[] | undefined)?.[SALES]), drops = num(s.salesRankDrops30);
  return { fee: feeOf(p), cat: pathOf(p), sold: num(p.monthlySold) || null, rank, drops: drops || (rank !== null || num((s.avg30 as number[] | undefined)?.[SALES]) !== null) ? drops : null, price90: num((s.avg90 as number[] | undefined)?.[NEW]) ?? num((s.avg90 as number[] | undefined)?.[AMAZON]) }; // 0 drops without any rank = nothing known
}
