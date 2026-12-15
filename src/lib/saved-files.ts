// Saved uploads (owner, 9 Dec 2026), see /api/files.
import type { ParsedSource } from "@/lib/types";

export type FilePage = "amazon" | "regal" | "offers"; // offers: supplier offer files (owner, 15 Dec 2026)
export interface SavedFile { id: string; name: string; rows: number; browserId: string; uploadedAt: number; scannedAt: number; searched: number; total: number;
  lastSavedPos?: number; lastSavedAt?: number } // furthest product saved to the Google Sheet (1-based position in the file)

export function browserId(): string {
  try {
    let id = localStorage.getItem("finder.browserId");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("finder.browserId", id); }
    return id;
  } catch { return ""; }
}

const post = (body: unknown) => fetch("/api/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

export async function listFiles(page: FilePage): Promise<SavedFile[]> {
  try { const j = await fetch(`/api/files?page=${page}`).then((r) => r.json()); return j && j.ok ? j.files : []; } catch { return []; }
}
export async function saveFile(page: FilePage, source: ParsedSource): Promise<string> {
  return (await saveFileInfo(page, source)).id;
}
// Same, plus where you left off when this exact file was uploaded before
export async function saveFileInfo(page: FilePage, source: ParsedSource): Promise<{ id: string; lastSavedPos: number }> {
  try { const j = await post({ action: "save", page, browserId: browserId(), source }); return j && j.ok ? { id: String(j.id), lastSavedPos: Number(j.lastSavedPos) || 0 } : { id: "", lastSavedPos: 0 }; }
  catch { return { id: "", lastSavedPos: 0 }; }
}
export async function loadFile(id: string): Promise<ParsedSource | null> {
  return (await loadFileInfo(id))?.source ?? null;
}
export async function loadFileInfo(id: string): Promise<{ source: ParsedSource; lastSavedPos: number } | null> {
  try { const j = await fetch(`/api/files?id=${encodeURIComponent(id)}`).then((r) => r.json()); return j && j.ok ? { source: j.source as ParsedSource, lastSavedPos: Number(j.lastSavedPos) || 0 } : null; } catch { return null; }
}
export async function reportReviewed(id: string, position: number): Promise<number> {
  try { const j = await post({ action: "reviewed", id, position }); return j && j.ok ? Number(j.position) || position : position; } catch { return position; }
}
export function reportProgress(id: string, searched: number, total: number) {
  void post({ action: "progress", id, searched, total }).catch(() => {});
}
export async function hideFile(id: string) { try { await post({ action: "hide", id }); } catch { /* ignore */ } }
