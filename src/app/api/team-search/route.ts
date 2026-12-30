// Several users searching the same file (owner, 30 Dec 2026): each takes the next free page of 50 products, so nobody searches a
// product twice, and everyone sees who works on what. A claim is one product; it is free again 5 minutes after its browser stopped
// answering. The Amazon results themselves are in finder.products as always.
//   POST {action:"next", file, browser, items:[[position, key]], since} -> {ok, take:[position], free, others}
//        items = what this browser still sees as not searched, in file order; since = results older than this do not count
//   POST {action:"done", file, browser, items:[position], skip:[position]} -> {ok}   (skip = not on the supplier's website)
//   POST {action:"state", file, browser, after, working} -> {ok, now, people:[{name, me, from, to, total, done}], feed:[[position, skipped]]}
//   POST {action:"release", browser} -> {ok}
import { cookies } from "next/headers";
import { COOKIE, userOf } from "@/lib/auth";
import { dbUrl, keyHash, sql } from "@/lib/db";

export const maxDuration = 30;
const ALIVE = 5; // minutes
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const nums = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => Math.floor(Number(x))).filter((x) => x > 0 && x < 1e6).slice(0, 1000);

export async function POST(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, error: "No database" });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  try {
    const me = await userOf((await cookies()).get(COOKIE)?.value);
    if (!me) return Response.json({ ok: false, loggedOut: true, error: "Please log in." }, { status: 401 });
    const { q, ready } = sql();
    await ready;
    const file = str(b.file, 64), browser = str(b.browser, 64);
    if (!browser) return Response.json({ ok: false, error: "No browser id." }, { status: 400 });
    if (b.action === "release") {
      await q`delete from finder.search_claims where browser = ${browser} and done_at is null`;
      return Response.json({ ok: true });
    }
    if (!file) return Response.json({ ok: false, error: "No file." }, { status: 400 });
    if (b.action === "next") {
      const items = ((Array.isArray(b.items) ? b.items : []) as unknown[][]).slice(0, 25_000).flatMap((x) => (Array.isArray(x) && Number(x[0]) > 0 && x[1] ? [[Math.floor(Number(x[0])), keyHash(str(x[1], 1000))] as const] : []));
      if (!items.length) return Response.json({ ok: true, take: [], free: 0, others: 0 });
      const since = Math.max(0, Number(b.since) || 0);
      // one at a time, so two users never get the same page
      const out = await q.transaction([
        q`select pg_advisory_xact_lock(726601)`,
        q`with ask as (select distinct on (key) decode(h, 'hex') as key, pos from unnest(${items.map((i) => i[1])}::text[], ${items.map((i) => i[0])}::int[]) as x(h, pos), lateral (select decode(h, 'hex') as key) k order by key, pos),
          live as (select c.* from finder.search_claims c where c.done_at is null and c.browser <> ${browser} and c.alive_at > now() - make_interval(mins => ${ALIVE})),
          open as (select a.key, a.pos, (a.pos - 1) / 50 as page from ask a where not exists (select 1 from live l where l.key = a.key)
            and not exists (select 1 from finder.products p where p.key = a.key and p.result is not null and p.searched_at >= to_timestamp(${since}::float8 / 1000))),
          mine as (select o.* from open o join finder.search_claims c on c.key = o.key where c.browser = ${browser} and c.done_at is null),
          n as (select (select count(*) from open)::int as free, (select count(distinct l.browser) from live l)::int as others),
          -- a full page while there is plenty; smaller near the end, so nobody waits for one user's full page
          lim as (select greatest(10, least(50, ceil(free::numeric / (2 * (others + 1)))))::int as size from n),
          first as (select page from open order by (page in (select (a.pos - 1) / 50 from ask a join live l on l.key = a.key)), pos limit 1),
          pick as (select key, pos from mine union all
            (select key, pos from open where not exists (select 1 from mine) and page = (select page from first) order by pos limit (select size from lim))),
          put as (insert into finder.search_claims (key, file_id, pos, user_id, browser, claimed_at, alive_at) select key, ${file}, pos, ${me.id}, ${browser}, now(), now() from pick
            on conflict (key) do update set file_id = excluded.file_id, pos = excluded.pos, user_id = excluded.user_id, browser = excluded.browser, claimed_at = now(), alive_at = now(), done_at = null, skipped = false returning pos)
          select n.free, n.others, array(select pos from put order by pos) as take from n`,
        q`delete from finder.search_claims where done_at < now() - interval '1 day' or (done_at is null and alive_at < now() - interval '1 day')`,
      ]);
      const r = (out[1] as Array<{ free: number; others: number; take: number[] | string }>)[0];
      const take = Array.isArray(r?.take) ? r.take : String(r?.take ?? "").replace(/[{}]/g, "").split(",").filter(Boolean);
      return Response.json({ ok: true, take: take.map(Number), free: Number(r?.free) || 0, others: Number(r?.others) || 0 });
    }
    if (b.action === "done") {
      const done = nums(b.items), skip = nums(b.skip);
      if (done.length || skip.length) await q`update finder.search_claims set done_at = now(), alive_at = now(), skipped = pos = any(${skip}::int[]) where file_id = ${file} and browser = ${browser} and pos = any(${[...done, ...skip]}::int[])`;
      return Response.json({ ok: true });
    }
    if (b.action === "state") {
      const after = Math.max(0, Number(b.after) || 0);
      if (b.working) await q`update finder.search_claims set alive_at = now() where browser = ${browser} and done_at is null`;
      const people = (await q`with last as (select browser, max(claimed_at) as at from finder.search_claims where file_id = ${file} group by browser)
        select u.name, c.browser = ${browser} as me, min(c.pos) as a, max(c.pos) as z, count(*)::int as total, count(c.done_at)::int as done
        from finder.search_claims c join last l on l.browser = c.browser and l.at = c.claimed_at join finder.users u on u.id = c.user_id
        where c.file_id = ${file} group by u.name, c.browser having bool_or(c.done_at is null and c.alive_at > now() - make_interval(mins => ${ALIVE})) order by min(c.pos)`) as Array<{ name: string; me: boolean; a: number; z: number; total: number; done: number }>;
      const feed = after ? ((await q`select pos, skipped from finder.search_claims where file_id = ${file} and browser <> ${browser} and done_at > to_timestamp(${after}::float8 / 1000) order by done_at limit 1000`) as Array<{ pos: number; skipped: boolean }>) : [];
      const now = ((await q`select extract(epoch from now()) * 1000 as ms`) as Array<{ ms: number | string }>)[0];
      return Response.json({ ok: true, now: Math.floor(Number(now.ms)) - 2000, people: people.map((p) => ({ name: p.name, me: p.me, from: Number(p.a), to: Number(p.z), total: Number(p.total), done: Number(p.done) })), feed: feed.map((f) => [Number(f.pos), f.skipped ? 1 : 0]) });
    }
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (e) {
    console.error("team-search", String((e as Error)?.message || e).slice(0, 300));
    return Response.json({ ok: false, error: "The database did not answer." }, { status: 503 });
  }
}
