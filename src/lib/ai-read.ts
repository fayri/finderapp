// AI title reader, page side (see /api/ai-read). Owner, 14 Dec 2026.
// sameProduct: the same product line / variant / scent as the supplier's (owner, 15 Dec 2026: "Huggies Pure Wipes 12 x 60"
// was put under Other variants for HUGGIES BABY WIPES - PURE MAXI PLASTIC FREE); undefined in reads saved before then
export type AiRead = { units: number; perItem: string; sameSize: boolean; sameProduct?: boolean; confidence: "high" | "medium" | "low"; reason: string;
  by?: string }; // the model that read it ("Gemini gemini-3.5-flash-lite"), from 15 Dec 2026

export async function readTitles(supplier: { title: string; size: string }, listings: Array<{ asin: string; title: string; page?: string }>):
  Promise<{ reads: Record<string, AiRead>; error: string; allDown: boolean; model: string }> {
  try {
    const r = await fetch("/api/ai-read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ supplier, listings }),
      signal: AbortSignal.timeout(60_000) });
    const j = (await r.json()) as { ok?: boolean; reads?: Record<string, AiRead>; error?: string; allDown?: boolean; model?: string };
    return { reads: j.reads || {}, error: j.ok ? "" : j.error || `HTTP ${r.status}`, allDown: !!j.allDown, model: j.model || "" };
  } catch (e) {
    return { reads: {}, error: e instanceof Error ? e.message : String(e), allDown: false, model: "" };
  }
}

export type AiUsage = { provider: string; model: string; requests: number; listings: number; input: number; output: number };
export type AiStatus = { enabled: boolean; model: string; providers: Array<{ name: string; model: string; ready: boolean; hasKey: boolean; downUntil: number; why: string }>; today: AiUsage[] };
export async function aiEnabled(): Promise<AiStatus> {
  try {
    const j = await fetch("/api/ai-read").then((r) => r.json());
    return { enabled: !!j.enabled, model: String(j.model || ""), providers: Array.isArray(j.providers) ? j.providers : [], today: Array.isArray(j.today) ? j.today : [] };
  } catch { return { enabled: false, model: "", providers: [], today: [] }; }
}
