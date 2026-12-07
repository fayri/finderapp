// Regal price sheet (public/regal_sheet.json, owner's Regal Wholesale price list) used to fill the Regal lookup
// without searching regalsales.co.uk (owner, 7 Dec 2026). Every Regal product page and photo is named after the
// sheet's product number ("No"): /zoflora-disinfectant-lemon-zing-wsl-27322 and
// /product/image/mediumsmall/27322_0.jpeg, so an EAN in the sheet needs no catalogue search; only its photo is
// loaded once (in the browser, like viewing the catalogue) to learn the file type. EANs not in the sheet are
// still searched on regalsales.co.uk at the 10-second pace its robots.txt asks for.
import type { LookupResult } from "@/lib/types";

const REGAL_ORIGIN = "https://regalsales.co.uk";
const IMAGE_TYPES = ["jpeg", "png", "jpg", "webp"];

type SheetJson = { date?: string; fields: string[]; rows: Record<string, Array<string | number>> };
export interface RegalSheetRow { no: string; description: string; size: string; pack: string }
export type RegalSheetIndex = Map<string, RegalSheetRow>;

const bare = (ean: string) => ean.replace(/\D/g, "").replace(/^0+/, "");

export async function loadRegalSheet(): Promise<RegalSheetIndex> {
  const index: RegalSheetIndex = new Map();
  try {
    const d = (await fetch("/regal_sheet.json").then((r) => r.json())) as SheetJson;
    const col = (name: string) => d.fields.indexOf(name);
    const [no, desc, size, pack, ean, caseEan] = ["No", "Description", "Size", "Pack", "EAN", "Case Barcode"].map(col);
    for (const [key, row] of Object.entries(d.rows)) {
      const r: RegalSheetRow = { no: String(row[no] ?? "").trim(), description: String(row[desc] ?? "").trim(),
        size: String(row[size] ?? "").trim(), pack: String(row[pack] ?? "").trim() };
      if (!/^\d+$/.test(r.no)) continue;
      for (const e of [key, String(row[ean] ?? ""), String(row[caseEan] ?? "")]) {
        const k = bare(e);
        if (k.length >= 7 && !index.has(k)) index.set(k, r);
      }
    }
  } catch { /* no sheet: every EAN is searched as before */ }
  return index;
}

export const sheetRowFor = (index: RegalSheetIndex, ean: string) => index.get(bare(ean));

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function imageLoads(url: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    const done = (ok: boolean) => { window.clearTimeout(timer); signal.removeEventListener("abort", stop); resolve(ok); };
    const stop = () => { img.src = ""; done(false); };
    const timer = window.setTimeout(() => done(false), 20_000);
    signal.addEventListener("abort", stop, { once: true });
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = url;
  });
}

/** The lookup result for an EAN listed in the price sheet; its photo is found by trying the usual file types. */
export async function resultFromSheet(ean: string, row: RegalSheetRow, signal: AbortSignal): Promise<LookupResult> {
  let imageUrl = "";
  for (const type of IMAGE_TYPES) {
    if (signal.aborted) break;
    const url = `${REGAL_ORIGIN}/product/image/mediumsmall/${row.no}_0.${type}`;
    if (await imageLoads(url, signal)) { imageUrl = url; break; }
  }
  return {
    ean, status: "matched", imageUrl, title: row.description, size: row.size, pack: row.pack,
    productUrl: `${REGAL_ORIGIN}/${slug(row.description)}-${row.no}`,
    note: imageUrl ? "From the Regal price sheet (no search needed)" : "In the Regal price sheet; no photo on regalsales.co.uk",
  };
}
