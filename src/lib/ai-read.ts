// AI title reader, page side (see /api/ai-read). Owner, 14 Dec 2026.
export type AiRead = { units: number; perItem: string; sameSize: boolean; confidence: "high" | "medium" | "low"; reason: string };

export async function readTitles(supplier: { title: string; size: string }, listings: Array<{ asin: string; title: string; page?: string }>):
  Promise<{ reads: Record<string, AiRead>; error: string }> {
  try {
    const r = await fetch("/api/ai-read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ supplier, listings }),
      signal: AbortSignal.timeout(60_000) });
    const j = (await r.json()) as { ok?: boolean; reads?: Record<string, AiRead>; error?: string };
    return { reads: j.reads || {}, error: j.ok ? "" : j.error || `HTTP ${r.status}` };
  } catch (e) {
    return { reads: {}, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function aiEnabled(): Promise<{ enabled: boolean; model: string }> {
  try { const j = await fetch("/api/ai-read").then((r) => r.json()); return { enabled: !!j.enabled, model: String(j.model || "") }; }
  catch { return { enabled: false, model: "" }; }
}
