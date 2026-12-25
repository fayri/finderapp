// Uploaded files, kept so a list is not uploaded again and again (owner, 9 Dec 2026). Shared by everyone using the
// app; "uploaded on another computer" is told by a random id kept in each browser (no logins).
//   GET ?page=amazon|regal       -> {ok, files:[{id, name, rows, uploadedAt, browserId, scannedAt, searched, total}]}
//   GET ?id=...                  -> {ok, source}   (the parsed file: headers + rows)
//   POST {action:"save", page, browserId, source} -> {ok, id, existing}
//   POST {action:"progress", id, searched, total}  -> {ok}
//   POST {action:"columns-get", page, layout}      -> {ok, choice|null}   (remembered column choice for these column names)
//   POST {action:"columns-set", page, layout, choice} -> {ok}
//   POST {action:"hide", id}                       -> {ok}   (leaves the list; its search results stay saved)
//   POST {action:"reviewed", id, position}         -> {ok, position}   (product of the LAST save to the Google Sheet (24 Dec 2026);
//                                                      the page jumps there when the file is loaded, owner 10 Dec 2026)
import { createHash, randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";

export const maxDuration = 30;
const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`create table if not exists uploaded_files (
      id text primary key, page text not null, name text not null default '', hash text not null,
      row_count integer not null default 0, browser_id text not null default '', uploaded_at timestamptz not null default now(),
      scanned_at timestamptz, searched integer not null default 0, total integer not null default 0,
      hidden boolean not null default false, source jsonb not null
    )`.then(() => q`create index if not exists uploaded_files_page on uploaded_files (page, hidden, uploaded_at desc)`)
      .then(() => q`alter table uploaded_files add column if not exists last_saved_pos integer not null default 0`)
      .then(() => q`alter table uploaded_files add column if not exists last_saved_at timestamptz`)
      .then(() => q`create table if not exists column_choices (page text not null, layout text not null, choice jsonb not null,
        updated_at timestamptz not null default now(), primary key (page, layout))`)
      .catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}
const page = (p: unknown) => (p === "regal" ? "regal" : p === "offers" ? "offers" : "amazon");
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);

type Row = { id: string; name: string; row_count: number; browser_id: string; uploaded_at: string | Date; scanned_at: string | Date | null; searched: number; total: number;
  last_saved_pos: number; last_saved_at: string | Date | null };
const toFile = (r: Row) => ({ id: r.id, name: r.name, rows: r.row_count, browserId: r.browser_id, uploadedAt: new Date(r.uploaded_at).getTime(),
  scannedAt: r.scanned_at ? new Date(r.scanned_at).getTime() : 0, searched: r.searched, total: r.total,
  lastSavedPos: r.last_saved_pos || 0, lastSavedAt: r.last_saved_at ? new Date(r.last_saved_at).getTime() : 0 });

export async function GET(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, files: [], error: "No database" });
  const url = new URL(req.url);
  try {
    const { q, ready: init } = sql();
    await init;
    const id = url.searchParams.get("id");
    if (id) {
      const rows = (await q`select source, last_saved_pos from uploaded_files where id = ${str(id, 64)}`) as Array<{ source: unknown; last_saved_pos: number }>;
      return rows.length ? Response.json({ ok: true, source: rows[0].source, lastSavedPos: rows[0].last_saved_pos || 0 }) : Response.json({ ok: false, error: "Not found" }, { status: 404 });
    }
    const rows = (await q`select id, name, row_count, browser_id, uploaded_at, scanned_at, searched, total, last_saved_pos, last_saved_at from uploaded_files
      where page = ${page(url.searchParams.get("page"))} and hidden = false order by greatest(uploaded_at, coalesce(scanned_at, uploaded_at)) desc limit 100`) as Row[];
    return Response.json({ ok: true, files: rows.map(toFile) });
  } catch (e) {
    return Response.json({ ok: false, files: [], error: String((e as Error)?.message || e).slice(0, 300) });
  }
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database" });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  try {
    const { q, ready: init } = sql();
    await init;
    if (b.action === "save") {
      const src = b.source as { fileName?: unknown; fileKind?: unknown; headers?: unknown; rows?: unknown; eanColumnIndex?: unknown; headerRowNumber?: unknown };
      if (!src || !Array.isArray(src.rows) || !Array.isArray(src.headers)) return Response.json({ ok: false, error: "Bad file." }, { status: 400 });
      const rows = (src.rows as unknown[][]).slice(0, 25000).map((r) => (Array.isArray(r) ? r.slice(0, 60).map((c) => str(c, 500)) : []));
      const source = { fileName: str(src.fileName, 200), fileKind: str(src.fileKind, 10), headers: (src.headers as unknown[]).slice(0, 60).map((h) => str(h, 200)),
        rows, eanColumnIndex: Number(src.eanColumnIndex) || 0, headerRowNumber: src.headerRowNumber == null ? null : Number(src.headerRowNumber) };
      const json = JSON.stringify(source);
      const hash = createHash("sha256").update(page(b.page) + "|" + JSON.stringify([source.headers, rows])).digest("hex");
      const found = (await q`select id, last_saved_pos from uploaded_files where page = ${page(b.page)} and hash = ${hash} limit 1`) as Array<{ id: string; last_saved_pos: number }>;
      if (found.length) {
        await q`update uploaded_files set hidden = false, name = ${source.fileName} where id = ${found[0].id}`;
        return Response.json({ ok: true, id: found[0].id, existing: true, lastSavedPos: found[0].last_saved_pos || 0 });
      }
      const id = randomUUID();
      await q`insert into uploaded_files (id, page, name, hash, row_count, browser_id, total, source)
        values (${id}, ${page(b.page)}, ${source.fileName}, ${hash}, ${rows.length}, ${str(b.browserId, 64)}, ${rows.length}, ${json}::jsonb)`;
      return Response.json({ ok: true, id, existing: false });
    }
    // The owner's column choice per layout (its column names), see lib/column-choice.ts (owner, 25 Dec 2026)
    if (b.action === "columns-get" || b.action === "columns-set") {
      const layout = createHash("sha256").update(str(b.layout, 20000)).digest("hex");
      if (b.action === "columns-get") {
        const rows = (await q`select choice from column_choices where page = ${page(b.page)} and layout = ${layout}`) as Array<{ choice: unknown }>;
        return Response.json({ ok: true, choice: rows[0]?.choice ?? null });
      }
      const json = JSON.stringify(b.choice ?? null);
      if (json === "null" || json.length > 5000) return Response.json({ ok: false, error: "Bad choice." }, { status: 400 });
      await q`insert into column_choices (page, layout, choice) values (${page(b.page)}, ${layout}, ${json}::jsonb)
        on conflict (page, layout) do update set choice = excluded.choice, updated_at = now()`;
      return Response.json({ ok: true });
    }
    if (b.action === "progress") {
      await q`update uploaded_files set scanned_at = now(), searched = ${Math.max(0, Number(b.searched) || 0)}, total = ${Math.max(0, Number(b.total) || 0)}
        where id = ${str(b.id, 64)}`;
      return Response.json({ ok: true });
    }
    if (b.action === "reviewed") {
      const pos = Math.max(0, Math.floor(Number(b.position) || 0));
      const rows = (await q`update uploaded_files set last_saved_pos = ${pos}, last_saved_at = now()
        where id = ${str(b.id, 64)} returning last_saved_pos`) as Array<{ last_saved_pos: number }>;
      return Response.json({ ok: true, position: rows[0]?.last_saved_pos ?? 0 });
    }
    if (b.action === "hide") {
      await q`update uploaded_files set hidden = true where id = ${str(b.id, 64)}`;
      return Response.json({ ok: true });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) });
  }
}
