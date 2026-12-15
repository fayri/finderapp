// Product photos embedded in a supplier's offer file (owner, 15 Dec 2026: clearance lists carry one photo per row), kept
// in Neon so the page, the saved file and the sheet can point at a short link instead of the picture itself.
//   POST {items:[dataUrl]} -> {ok, ids:[id|""]}   (id = sha1 of the picture: the same photo is stored once)
//   GET ?id=<id> -> the picture
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

const dbUrl = () => (process.env.DATABASE_URL || "").trim();
let ready: Promise<unknown> | null = null;
function sql() {
  const q = neon(dbUrl());
  if (!ready) ready = q`create table if not exists offer_images (id text primary key, mime text not null, data text not null, saved_at timestamptz not null default now())`
    .catch((e) => { ready = null; throw e; });
  return { q, ready };
}

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database." });
  let b: { items?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 100).map((x) => String(x || ""));
  try {
    const { q, ready: init } = sql();
    await init;
    const ids: string[] = [];
    for (const item of items) {
      const m = item.match(/^data:(image\/(?:png|jpe?g|gif|webp|bmp));base64,([A-Za-z0-9+/=]+)$/);
      if (!m || m[2].length > 2_000_000) { ids.push(""); continue; }
      const id = createHash("sha1").update(m[2]).digest("hex").slice(0, 24);
      await q`insert into offer_images (id, mime, data) values (${id}, ${m[1]}, ${m[2]}) on conflict (id) do nothing`;
      ids.push(id);
    }
    return Response.json({ ok: true, ids });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) });
  }
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[0-9a-f]{24}$/.test(id) || !dbUrl()) return new Response("Not found", { status: 404 });
  try {
    const { q, ready: init } = sql();
    await init;
    const rows = (await q`select mime, data from offer_images where id = ${id}`) as Array<{ mime: string; data: string }>;
    if (!rows.length) return new Response("Not found", { status: 404 });
    return new Response(Buffer.from(rows[0].data, "base64"), { headers: { "content-type": rows[0].mime, "cache-control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
