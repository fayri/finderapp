// The page's side of /api/team-search: several users searching one file (owner, 30 Dec 2026)
export type Teammate = { name: string; me: boolean; from: number; to: number; total: number; done: number };
type Answer = { ok: boolean; take?: number[]; free?: number; others?: number; now?: number; people?: Teammate[]; feed?: Array<[number, 0 | 1]>; error?: string };
const post = (body: Record<string, unknown>): Promise<Answer> => fetch("/api/team-search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) }).then((r) => r.json()).catch(() => ({ ok: false }));
/** The next products for this browser; null = the server can't say: search alone, as before */
export async function takeNext(file: string, browser: string, items: Array<[number, string]>, since: number): Promise<{ take: number[]; free: number; others: number } | null> {
  for (let i = 0; i < 3; i++) {
    const d = await post({ action: "next", file, browser, items, since });
    if (d.ok && Array.isArray(d.take)) return { take: d.take, free: d.free ?? 0, others: d.others ?? 0 };
    if (d.ok) return null;
    if (i < 2) await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}
export const tellDone = (file: string, browser: string, items: number[], skip: number[] = []) => (items.length || skip.length ? post({ action: "done", file, browser, items, skip }) : Promise.resolve({ ok: true }));
export const release = (browser: string) => post({ action: "release", browser });
export const teamState = (file: string, browser: string, after: number, working: boolean) => post({ action: "state", file, browser, after, working });
