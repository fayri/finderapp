// Saved uploads (owner, 9 Dec 2026), see /api/files.
import type { ParsedSource } from "@/lib/types";

export type FilePage = "amazon" | "regal";
export interface SavedFile { id: string; name: string; rows: number; browserId: string; uploadedAt: number; scannedAt: number; searched: number; total: number }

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
  try { const j = await post({ action: "save", page, browserId: browserId(), source }); return j && j.ok ? String(j.id) : ""; } catch { return ""; }
}
export async function loadFile(id: string): Promise<ParsedSource | null> {
  try { const j = await fetch(`/api/files?id=${encodeURIComponent(id)}`).then((r) => r.json()); return j && j.ok ? (j.source as ParsedSource) : null; } catch { return null; }
}
export function reportProgress(id: string, searched: number, total: number) {
  void post({ action: "progress", id, searched, total }).catch(() => {});
}
export async function hideFile(id: string) { try { await post({ action: "hide", id }); } catch { /* ignore */ } }
