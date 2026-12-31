// "How to sell this case" (owner, 31 Dec 2026: "our supplier has bundles and we want to know how we can sell the same"; "there's
// calculations, it must be meaningful and add value"). One case can be sold as singles, 2-packs, 3-packs ... or whole. For every pack size
// that surely the same product is sold in on Amazon today: profit of one sale, of the whole case, and your likely share a month.
export interface SaleIn { units: number; asin: string; title: string; net: number; sales: number | null; estimate: boolean; offers: number | null }
export interface Way<T extends SaleIn = SaleIn> {
  units: number; best: T; listings: number;
  parcels: number; // sales out of one case (below 1: one sale needs more than a case)
  left: number; leftCost: number; // units of the case that make no whole pack, and what they cost
  caseProfit: number;
  sellers: number | null; share: number | null; // sellers with you; sales a month for each when all sell the same
  monthProfit: number | null; caseDays: number | null;
}
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** An offer count of 100 or more is a misread page ("£18.99" + "9 offers from" = 999), not 100 sellers */
export const realOffers = (n: number | null | undefined): number | null => (typeof n === "number" && n > 0 && n < 100 ? n : null);

export function wayOf<T extends SaleIn>(x: T, casePack: number, unitCost: number, listings = 1): Way<T> {
  const whole = x.units <= casePack, parcels = whole ? Math.floor(casePack / x.units) : casePack / x.units;
  const left = whole ? casePack - parcels * x.units : 0, leftCost = r4(left * unitCost);
  const sellers = x.offers ? x.offers + 1 : null, share = sellers && x.sales !== null ? x.sales / sellers : null;
  return { units: x.units, best: x, listings, parcels, left, leftCost, caseProfit: r4(x.net * parcels - leftCost), sellers, share,
    monthProfit: share === null ? null : r4(share * (x.net - (parcels ? leftCost / parcels : 0))), caseDays: share ? (parcels / share) * 30 : null };
}
/** One way per pack size, the best listing of each size: most profit a month, else most profit a sale */
export function waysOf<T extends SaleIn>(list: T[], casePack: number, unitCost: number): Way<T>[] {
  const by = new Map<number, T[]>();
  for (const x of list) if (x.units > 0 && Number.isFinite(x.net)) by.set(x.units, [...(by.get(x.units) ?? []), x]);
  return [...by].map(([, l]) => l.map((x) => wayOf(x, casePack, unitCost, l.length)).sort((a, b) => (b.monthProfit ?? -Infinity) - (a.monthProfit ?? -Infinity) || b.best.net - a.best.net)[0]).sort((a, b) => a.units - b.units);
}
/** The two answers: most profit a month (when sales and sellers are known) and most profit out of one case; only ways that earn enough */
export function pickWays<T extends SaleIn>(ways: Way<T>[], minProfit: number): { month: Way<T> | null; perCase: Way<T> | null } {
  const ok = ways.filter((w) => w.best.net >= minProfit - 1e-9 && w.caseProfit > 0), top = (l: Way<T>[], f: (w: Way<T>) => number) => (l.length ? l.reduce((a, b) => (f(b) > f(a) ? b : a)) : null);
  return { month: top(ok.filter((w) => w.monthProfit !== null), (w) => w.monthProfit!), perCase: top(ok, (w) => w.caseProfit) };
}
/** Even ways to split a case that are not in the list: 1, 2, 3, 6 of a case of 6 */
export const otherSplits = (casePack: number, have: number[]): number[] => Array.from({ length: casePack }, (_, i) => i + 1).filter((u) => casePack % u === 0 && !have.includes(u));
/** The lowest price, to the penny, at which net(price) reaches a target */
export function priceFor(net: (price: number) => number, target: number, max = 500): number | null {
  // the fee can jump up at £10, £15 or £20, so the first price that works is looked for from below
  for (let p = 0.5; p <= max; p += 0.5) if (net(p) >= target - 1e-9) { let c = Math.round((p - 0.5) * 100) + 1; while (net(c / 100) < target - 1e-9) c++; return c / 100; }
  return null;
}
