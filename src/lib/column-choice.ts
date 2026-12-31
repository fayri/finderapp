// The owner's column choice, remembered per page and per set of column names (owner, 25 Dec 2026: "we can save the
// selection so if same file loaded we should not be needed to map the columns again"). Kept in Neon (/api/files, table
// column_choices), so it is the same on every computer. Columns are stored by NAME (and which one, when a name repeats:
// the Regal list has two "Description"), never by number.
import type { ParsedSource } from "@/lib/types";

export const FIELDS = ["ean", "title", "brand", "variant", "size", "pack", "image", "weight", "cost"] as const;
export const NOT_CHOSEN = -1, NOT_IN_FILE = -2; // for the EAN column, which has no typed column of its own
const ADDED = /\((typed|from [^)]*|supplier website)\)$|^Section$/; // columns the app adds itself: not part of the file's layout

/** Extra columns shown in product info (owner, 25 Dec 2026: "add more columns in product info like supplier's code"). Shown
 *  only: never used for matching, the search or the Google Sheet. */
export interface InfoColumn { col: number; name: string }
export const MAX_INFO = 6;

type Mapping = { [K in (typeof FIELDS)[number]]?: number | null } & { costIs?: "unit" | "pack"; info?: InfoColumn[] };
export type Choice = { fields: Record<string, { h: string; n: number } | "none" | null>; costIs?: "unit" | "pack"; info?: Array<{ h: string; n: number; name: string }>;
  site?: string; // the supplier's website / product search address of files with these column names
  supplier?: string }; // his name, as shown on the Shortlisted page (owner, 31 Dec 2026)
const nth = (src: ParsedSource, i: number) => ({ h: src.headers[i], n: src.headers.slice(0, i).filter((h) => h === src.headers[i]).length });
function find(src: ParsedSource, v: { h: string; n: number }): number | null {
  const at = src.headers.flatMap((h, i) => (h === v.h ? [i] : []));
  return at.length > v.n ? at[v.n] : null;
}

/** The file's layout: its own column names. Names that say nothing (A, B, C or "Column D") go with the file's name, so
 *  two suppliers' files without column names never share a choice. */
export function layoutOf(src: ParsedSource): string {
  const own = src.headers.map((h) => h.trim()).filter((h) => h && !ADDED.test(h));
  const blank = own.filter((h) => /^(column\s+)?[a-z]{1,2}$/i.test(h)).length;
  return JSON.stringify([blank * 2 > own.length ? src.fileName.trim().toLowerCase() : "", ...own.map((h) => h.toLowerCase())]);
}

export function toChoice(src: ParsedSource, map: Mapping, site?: string, supplier?: string): Choice {
  const fields: Choice["fields"] = {};
  for (const f of FIELDS) {
    const i = map[f];
    if (i === null || i === undefined || i === NOT_CHOSEN) fields[f] = null;
    else if (i === NOT_IN_FILE) fields[f] = "none";
    else fields[f] = nth(src, i);
  }
  return { fields, costIs: map.costIs, info: map.info?.length ? map.info.map((x) => ({ ...nth(src, x.col), name: x.name })) : undefined, site, supplier };
}

/** Column numbers for this file from a remembered choice; a column that is not there comes back as null. */
export function fromChoice(src: ParsedSource, c: Choice): Mapping {
  const out: Mapping = { costIs: c.costIs };
  for (const f of FIELDS) {
    const v = c.fields?.[f];
    if (v === "none") { out[f] = NOT_IN_FILE; continue; }
    out[f] = v ? find(src, v) : null;
  }
  const info = (Array.isArray(c.info) ? c.info : []).flatMap((x) => { const col = find(src, x); return col === null ? [] : [{ col, name: String(x.name || x.h) }]; });
  if (info.length) out.info = info.slice(0, MAX_INFO);
  return out;
}

/** The name a column starts with: the Regal list calls its product code "No", which says nothing on a card. */
export function infoName(header: string): string {
  const h = header.replace(/\s+/g, " ").trim();
  return /^(no\.?|code|(item|product|stock|supplier'?s?)\s*(code|no\.?|number)|sku)$/i.test(h) ? "Supplier code" : h.slice(0, 40) || "Column";
}
export const isCode = (name: string, header: string) => /\b(code|sku|ref|reference|barcode|ean|no|number|model|mpn)\b/i.test(`${name} ${header}`);
/** What a product shows for the extra columns: empty ones left out; rows joined into one product show every different value. */
export function infoValues(src: ParsedSource, info: InfoColumn[], rowNumbers: number[]): Array<{ name: string; values: string[]; code: boolean }> {
  return info.flatMap(({ col, name }) => {
    const values = [...new Set(rowNumbers.map((n) => (src.rows[n - 1]?.[col] ?? "").replace(/\s+/g, " ").trim())
      .map((v) => (/^-?\d+\.\d{7,}$/.test(v) ? String(Math.round(Number(v) * 10000) / 10000) : v)).filter(Boolean))]; // 0.30000000000000004 -> 0.3
    return values.length ? [{ name, values, code: isCode(name, src.headers[col] ?? "") }] : [];
  });
}

export async function loadChoice(page: string, src: ParsedSource): Promise<Choice | null> {
  try {
    const j = await fetch("/api/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "columns-get", page, layout: layoutOf(src) }) }).then((r) => r.json());
    return j?.ok && j.choice?.fields ? (j.choice as Choice) : null;
  } catch { return null; }
}
export function saveChoice(page: string, src: ParsedSource, map: Mapping, site?: string, supplier?: string): void {
  void fetch("/api/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "columns-set", page, layout: layoutOf(src), choice: toChoice(src, map, site, supplier) }) }).catch(() => {});
}
