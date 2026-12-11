// Product Finder extension log (owner, 11 Dec 2026: searches got stuck; this records what the extension did so it
// can be traced). The FinderApp page copies new log lines here while it searches.
//   GET ?limit=300            -> {ok, lines:[{at, browserId, version, line}]}   (newest last)
//   POST {browserId, version, lines:[{t, m}]} -> {ok}
import { neon } from "@neondatabase/serverless";

export const maxDuration = 30;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists ext_log (
      at timestamptz not null, browser_id text not null default '', version text not null default '', line text not null,
      primary key (browser_id, at, line)
    )`.catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}

export async function GET(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, lines: [] });
  const limit = Math.max(1, Math.min(2000, Number(new URL(req.url).searchParams.get("limit")) || 300));
  try {
    const { q, ready: init } = sql();
    await init;
    const rows = (await q`select at, browser_id, version, line from ext_log order by at desc limit ${limit}`) as Array<{ at: string | Date; browser_id: string; version: string; line: string }>;
    return Response.json({ ok: true, lines: rows.reverse().map((r) => ({ at: new Date(r.at).toISOString(), browserId: r.browser_id, version: r.version, line: r.line })) });
  } catch (e) {
    return Response.json({ ok: false, lines: [], error: String((e as Error)?.message || e).slice(0, 300) });
  }
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false });
  let b: { browserId?: unknown; version?: unknown; lines?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(-400) as Array<{ t?: unknown; m?: unknown }>;
  try {
    const { q, ready: init } = sql();
    await init;
    for (const l of lines) {
      const t = Number(l.t);
      if (!t) continue;
      await q`insert into ext_log (at, browser_id, version, line) values (to_timestamp(${t / 1000}), ${String(b.browserId ?? "").slice(0, 64)},
        ${String(b.version ?? "").slice(0, 20)}, ${String(l.m ?? "").slice(0, 400)}) on conflict do nothing`;
    }
    await q`delete from ext_log where at < now() - interval '30 days'`;
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
