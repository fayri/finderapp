// The owner's column choice, remembered per page and per set of column names (owner, 25 Dec 2026: "we can save the
// selection so if same file loaded we should not be needed to map the columns again"). Kept in Neon (/api/files, table
// column_choices), so it is the same on every computer. Columns are stored by NAME (and which one, when a name repeats:
// the Regal list has two "Description"), never by number.
import type { ParsedSource } from "@/lib/types";

export const FIELDS = ["ean", "title", "brand", "variant", "size", "pack", "image", "weight", "cost"] as const;
export const NOT_CHOSEN = -1, NOT_IN_FILE = -2; // for the EAN column, which has no typed column of its own
const ADDED = /\((typed|from [^)]*|supplier website)\)$|^Section$/; // columns the app adds itself: not part of the file's layout

type Mapping = { [K in (typeof FIELDS)[number]]?: number | null } & { costIs?: "unit" | "pack" };
export type Choice = { fields: Record<string, { h: string; n: number } | "none" | null>; costIs?: "unit" | "pack" };

/** The file's layout: its own column names. Names that say nothing (A, B, C or "Column D") go with the file's name, so
 *  two suppliers' files without column names never share a choice. */
export function layoutOf(src: ParsedSource): string {
  const own = src.headers.map((h) => h.trim()).filter((h) => h && !ADDED.test(h));
  const blank = own.filter((h) => /^(column\s+)?[a-z]{1,2}$/i.test(h)).length;
  return JSON.stringify([blank * 2 > own.length ? src.fileName.trim().toLowerCase() : "", ...own.map((h) => h.toLowerCase())]);
}

export function toChoice(src: ParsedSource, map: Mapping): Choice {
  const fields: Choice["fields"] = {};
  for (const f of FIELDS) {
    const i = map[f];
    if (i === null || i === undefined || i === NOT_CHOSEN) fields[f] = null;
    else if (i === NOT_IN_FILE) fields[f] = "none";
    else fields[f] = { h: src.headers[i], n: src.headers.slice(0, i).filter((h) => h === src.headers[i]).length };
  }
  return { fields, costIs: map.costIs };
}

/** Column numbers for this file from a remembered choice; a column that is not there comes back as null. */
export function fromChoice(src: ParsedSource, c: Choice): Mapping {
  const out: Mapping = { costIs: c.costIs };
  for (const f of FIELDS) {
    const v = c.fields?.[f];
    if (v === "none") { out[f] = NOT_IN_FILE; continue; }
    const at = v ? src.headers.map((h, i) => [h, i] as const).filter(([h]) => h === v.h).map(([, i]) => i) : [];
    out[f] = v && at.length > v.n ? at[v.n] : null;
  }
  return out;
}

export async function loadChoice(page: string, src: ParsedSource): Promise<Choice | null> {
  try {
    const j = await fetch("/api/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "columns-get", page, layout: layoutOf(src) }) }).then((r) => r.json());
    return j?.ok && j.choice?.fields ? (j.choice as Choice) : null;
  } catch { return null; }
}
export function saveChoice(page: string, src: ParsedSource, map: Mapping): void {
  void fetch("/api/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "columns-set", page, layout: layoutOf(src), choice: toChoice(src, map) }) }).catch(() => {});
}
