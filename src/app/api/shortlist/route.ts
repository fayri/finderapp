// Shortlisted products (owner, 28-29 Dec 2026). The rules are kept here, on the server:
//   - every user can shortlist, and accept or reject what ANOTHER user shortlisted; nobody decides on his own;
//   - only the one who shortlisted can remove it, while it waits and no other user has seen it;
//   - the one who decided can undo it; a rejected product can be shortlisted again (a new line, the old one stays);
//   - everything is saved here first, then in the Google Sheet as a backup. A sheet that fails loses nothing: "Send again".
//   GET ?keys=1                                              -> {ok, me, items:[{id, seen, key, status, by, mine, reason, at}]}  (marks for the offer page)
//   GET ?id=                                                 -> {ok, row, lines, amazon, events}  (one product in full)
//   GET ?status=&user=&supplier=&from=&to=&q=&by=&page=      -> {ok, me, items, counts, total, users, suppliers}
//   POST {action:"add", items:[{key, sheetRow, data}], pin?} -> {ok, added, already:[{key, status, by}], sheet}
//   POST {action:"decide", id, decision:"accepted"|"rejected", reason?} / {action:"undo", id} / {action:"remove", id, pin?}
//   POST {action:"seen", ids} / {action:"sheet", id, pin?}
import { cookies } from "next/headers";
import { COOKIE, userOf } from "@/lib/auth";
import { dbUrl, sql } from "@/lib/db";
import { callSheet } from "@/lib/sheet";

export const maxDuration = 60;
const PAGE = 30;
const fail = (error: string, status = 400) => Response.json({ ok: false, error }, { status });
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const ms = (t: string | Date | null) => (t ? new Date(t).getTime() : 0);
const loggedOut = () => Response.json({ ok: false, loggedOut: true, error: "Please log in." }, { status: 401 });

export async function GET(req: Request) {
  if (!dbUrl()) return Response.json({ ok: false, items: [], error: "No database: add DATABASE_URL (Neon) in Render." });
  try {
    const me = await userOf((await cookies()).get(COOKIE)?.value);
    if (!me) return loggedOut();
    const { q, ready } = sql();
    await ready;
    const p = new URL(req.url).searchParams;
    if (p.get("keys")) {
      // the last line of every product: what the offer page says next to a listing
      const rows = (await q`select distinct on (s.item_key) s.id, exists (select 1 from finder.shortlist_views v where v.item_id = s.id and v.user_id <> s.added_by) as seen, s.item_key, s.status, s.reason, s.added_at, a.name as by, s.added_by, d.name as decided from finder.shortlist s
        join finder.users a on a.id = s.added_by left join finder.users d on d.id = s.decided_by where s.status <> 'removed' order by s.item_key, s.id desc`) as Array<{ id: number; seen: boolean; item_key: string; status: string; reason: string; added_at: string | Date; by: string; added_by: number; decided: string | null }>;
      return Response.json({ ok: true, me: me.id, items: rows.map((r) => ({ id: Number(r.id), seen: r.seen, key: r.item_key, status: r.status, by: r.by, mine: Number(r.added_by) === me.id, decided: r.decided || "", reason: r.reason, at: ms(r.added_at) })) });
    }
    const id = Math.floor(Number(p.get("id"))) || 0;
    if (id) {
      const row = ((await q`select data from finder.shortlist where id = ${id} and status <> 'removed'`) as Array<{ data: Record<string, unknown> }>)[0];
      if (!row) return fail("This product is not on the list any more.", 404);
      const events = (await q`select e.action, e.reason, e.at, u.name from finder.shortlist_events e join finder.users u on u.id = e.user_id
        where e.item_id in (select o.id from finder.shortlist o join finder.shortlist s on s.item_key = o.item_key where s.id = ${id}) order by e.id`) as Array<{ action: string; reason: string; at: string | Date; name: string }>;
      return Response.json({ ok: true, row: row.data.row ?? [], lines: row.data.lines ?? [], amazon: row.data.amazon ?? {}, events: events.map((e) => ({ action: e.action, reason: e.reason, at: ms(e.at), by: e.name })) });
    }
    const status = ["shortlisted", "accepted", "rejected"].includes(p.get("status") || "") ? p.get("status")! : "";
    const user = Math.floor(Number(p.get("user"))) || 0, supplier = str(p.get("supplier"), 200), page = Math.max(0, Math.floor(Number(p.get("page"))) || 0);
    const day = (v: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v! : null), from = day(p.get("from")), to = day(p.get("to"));
    // Search (owner, 29 Dec 2026): everywhere, or in one thing only: title, ASIN, EAN, supplier code, number in the sheet
    const text = str(p.get("q"), 200).trim().toLowerCase(), tight = text.replace(/\s+/g, ""), like = (w: string) => `%${w.replace(/[\\%_]/g, "\\$&")}%`;
    // a short number typed alone is a number in the sheet, a code or a number in the title: every EAN would contain it
    const by = !text ? "" : ["title", "asin", "ean", "code", "no"].includes(p.get("by") || "") ? p.get("by")! : /^\d{1,5}$/.test(text) ? "number" : "all";
    const words = text.split(/\s+/).filter(Boolean).map(like), num = tight.replace(/^#/, ""), part = like(tight), ean = like(tight.replace(/^0+(?=\d)/, "")), whole = `(^|[^0-9.])${/^\d{1,5}$/.test(text) ? text : "x"}([^0-9.]|$)`;
    const rows = (await q`with hit as (
        select s.* from finder.shortlist s where s.status <> 'removed' and (${user} = 0 or s.added_by = ${user} or s.decided_by = ${user}) and (${supplier} = '' or s.supplier = ${supplier})
          and (${from}::date is null or (s.added_at at time zone 'Europe/London')::date >= ${from}::date) and (${to}::date is null or (s.added_at at time zone 'Europe/London')::date <= ${to}::date)
          and case ${by}::text when '' then true when 'all' then s.search like all (${words}::text[])
            when 'title' then lower(s.title || ' ' || coalesce(s.data->'amazon'->>'title', '')) like all (${words}::text[])
            when 'asin' then lower(s.asin) like ${part} when 'ean' then s.ean like ${ean} when 'code' then lower(coalesce(s.data->'supplier'->>'code', '')) like ${part}
            when 'no' then ${num} in (s.data->'supplier'->>'no', lower(s.data->'supplier'->>'serial'))
            else ${num} in (s.data->'supplier'->>'no', lower(s.data->'supplier'->>'serial'), lower(s.data->'supplier'->>'code')) or lower(s.title || ' ' || coalesce(s.data->'amazon'->>'title', '')) ~ ${whole} end),
      n as (select count(*) filter (where status = 'shortlisted')::int as waiting, count(*) filter (where status = 'accepted')::int as accepted, count(*) filter (where status = 'rejected')::int as rejected from hit),
      show as (select * from hit where ${status} = '' or status = ${status} order by added_at desc, id desc limit ${PAGE} offset ${page * PAGE})
      select n.*, s.id, s.item_key, s.asin, s.ean, s.status, s.added_by, s.added_at, s.decided_by, s.decided_at, s.reason, s.sheet_state, s.data - 'row' - 'lines' as data, a.name as by, d.name as decided,
        exists (select 1 from finder.shortlist_views v where v.item_id = s.id and v.user_id <> s.added_by) as seen,
        (select jsonb_build_object('by', x.name, 'reason', o.reason, 'at', o.decided_at) from finder.shortlist o join finder.users x on x.id = o.decided_by
          where o.item_key = s.item_key and o.id < s.id and o.status = 'rejected' order by o.id desc limit 1) as before
      from n left join show s on true left join finder.users a on a.id = s.added_by left join finder.users d on d.id = s.decided_by order by s.added_at desc, s.id desc`) as Array<Record<string, unknown>>;
    const n = rows[0] ?? {}, counts = { shortlisted: Number(n.waiting) || 0, accepted: Number(n.accepted) || 0, rejected: Number(n.rejected) || 0 };
    const users = (await q`select id, name from finder.users where id in (select added_by from finder.shortlist union select decided_by from finder.shortlist) order by name`) as Array<{ id: number; name: string }>;
    const suppliers = (await q`select distinct supplier from finder.shortlist where status <> 'removed' and supplier <> '' order by 1`) as Array<{ supplier: string }>;
    return Response.json({ ok: true, me: { id: me.id, name: me.name }, counts, pageSize: PAGE, users: users.map((u) => ({ id: Number(u.id), name: u.name })), suppliers: suppliers.map((x) => x.supplier),
      items: rows.filter((r) => r.id != null).map((r) => ({ id: Number(r.id), asin: r.asin, ean: r.ean, status: r.status, by: r.by, mine: Number(r.added_by) === me.id, at: ms(r.added_at as string),
        decided: r.decided || "", decidedByMe: Number(r.decided_by) === me.id, decidedAt: ms(r.decided_at as string | null), reason: r.reason, seen: r.seen, sheet: r.sheet_state, before: r.before ?? null, data: r.data })) });
  } catch (e) {
    console.error("shortlist", e);
    return fail("The database did not answer. Try again.", 503);
  }
}

type SheetLine = { id: number; row: Record<string, unknown> };
/** Adds the lines that are not on the sheet yet, and remembers how it went. */
async function toSheet(lines: SheetLine[], pin: string): Promise<string> {
  if (!lines.length) return "";
  const { q } = sql(), set = (ids: number[], state: string) => (ids.length ? q`update finder.shortlist set sheet_state = ${state} where id = any(${ids}::bigint[])` : null);
  const all = lines.map((l) => l.id);
  await set(all, "failed"); // until the sheet has said yes
  const there = await callSheet("check", lines.map((l) => l.row), pin);
  if (!there.ok) return there.error || "The sheet did not answer.";
  const old = lines.filter((_l, i) => there.duplicates?.[i]?.length), fresh = lines.filter((_l, i) => !there.duplicates?.[i]?.length);
  await set(old.map((l) => l.id), "was-there"); // a row from before: left as it is, also when the product is removed here
  if (fresh.length) {
    const done = await callSheet("append", fresh.map((l) => l.row), pin);
    if (!done.ok) return done.error || "The sheet did not accept the rows.";
    await set(fresh.map((l) => l.id), "saved");
  }
  return "";
}

export async function POST(req: Request) {
  if (!dbUrl()) return fail("No database: add DATABASE_URL (Neon) in Render.");
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail("Bad request."); }
  try {
    const me = await userOf((await cookies()).get(COOKIE)?.value);
    if (!me) return loggedOut();
    if (me.role === "viewer") return fail("You can look, but not change the list.", 403);
    const { q, ready } = sql();
    await ready;
    const pin = str(b.pin, 200), id = Math.floor(Number(b.id)) || 0;
    if (b.action === "add") {
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200) as Array<{ key?: unknown; sheetRow?: Record<string, unknown>; data?: { supplier?: Record<string, unknown>; amazon?: Record<string, unknown>; calc?: Record<string, unknown> } }>;
      // Products shortlisted before the supplier had a name carry his website: they get the name too (31 Dec 2026)
      const named = items[0]?.data?.supplier ?? {}, site = str(named.site, 200), who = str(named.name, 200);
      if (site && who && who !== site) await q`update finder.shortlist set supplier = ${who}, data = jsonb_set(data, '{supplier,name}', to_jsonb(${who}::text)) where supplier = ${site}`;
      const added: SheetLine[] = [], addedKeys: string[] = [], already: Array<{ key: string; status: string; by: string }> = [];
      for (const it of items) {
        const key = str(it.key, 400), s = it.data?.supplier ?? {}, a = it.data?.amazon ?? {}, asin = str(a.asin, 10), json = JSON.stringify(it.data ?? {});
        if (!key || !/^[A-Z0-9]{10}$/.test(asin) || json.length > 60_000) return fail("A listing could not be read. Reload the page and try again.");
        const net = Number(it.data?.calc?.net), search = [s.name, s.title, s.code, s.ean, s.brand, a.title, asin, a.brand].map((x) => str(x, 500)).join(" ").toLowerCase();
        const made = (await q`with x as (insert into finder.shortlist (item_key, asin, ean, title, supplier, search, net, added_by, sheet_row, data)
            values (${key}, ${asin}, ${str(s.ean, 20)}, ${str(s.title, 300)}, ${str(s.name, 200)}, ${search}, ${Number.isFinite(net) ? net : null}, ${me.id}, ${JSON.stringify(it.sheetRow ?? {})}::jsonb, ${json}::jsonb)
            on conflict (item_key) where status in ('shortlisted', 'accepted') do nothing returning id)
          insert into finder.shortlist_events (item_id, user_id, action) select id, ${me.id}, 'shortlisted' from x returning item_id`) as Array<{ item_id: number }>;
        if (made.length) { added.push({ id: Number(made[0].item_id), row: it.sheetRow ?? {} }); addedKeys.push(key); continue; }
        const old = ((await q`select s.status, u.name from finder.shortlist s join finder.users u on u.id = s.added_by where s.item_key = ${key} and s.status in ('shortlisted', 'accepted')`) as Array<{ status: string; name: string }>)[0];
        already.push({ key, status: old?.status ?? "shortlisted", by: old?.name ?? "" });
      }
      const sheet = await toSheet(added, pin).catch((e) => String((e as Error)?.message || e).slice(0, 200));
      return Response.json({ ok: true, added: addedKeys, already, sheet });
    }
    if (b.action === "seen") {
      const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 200).map((x) => Math.floor(Number(x)) || 0).filter(Boolean);
      if (ids.length) await q`insert into finder.shortlist_views (item_id, user_id) select id, ${me.id} from finder.shortlist where id = any(${ids}::bigint[]) and added_by <> ${me.id} on conflict do nothing`;
      return Response.json({ ok: true });
    }
    if (b.action === "decide") {
      const decision = b.decision === "accepted" ? "accepted" : b.decision === "rejected" ? "rejected" : "";
      if (!decision) return fail("Accept or reject?");
      const reason = decision === "rejected" ? str(b.reason, 500).trim() : "";
      const done = (await q`with x as (update finder.shortlist set status = ${decision}, decided_by = ${me.id}, decided_at = now(), reason = ${reason}
          where id = ${id} and status = 'shortlisted' and added_by <> ${me.id} returning id)
        insert into finder.shortlist_events (item_id, user_id, action, reason) select id, ${me.id}, ${decision}, ${reason} from x returning item_id`) as unknown[];
      if (done.length) return Response.json({ ok: true });
      const now = ((await q`select s.status, s.added_by, d.name from finder.shortlist s left join finder.users d on d.id = s.decided_by where s.id = ${id}`) as Array<{ status: string; added_by: number; name: string | null }>)[0];
      return fail(!now || now.status === "removed" ? "This product was removed from the list." : Number(now.added_by) === me.id ? "You shortlisted this product: another user has to accept or reject it." : `${now.name || "Another user"} has already ${now.status} it.`, 409);
    }
    if (b.action === "undo") {
      try {
        const done = (await q`with x as (update finder.shortlist set status = 'shortlisted', decided_by = null, decided_at = null, reason = ''
            where id = ${id} and status in ('accepted', 'rejected') and decided_by = ${me.id} returning id)
          insert into finder.shortlist_events (item_id, user_id, action) select id, ${me.id}, 'undone' from x returning item_id`) as unknown[];
        return done.length ? Response.json({ ok: true }) : fail("Only the user who accepted or rejected it can undo that.", 409);
      } catch (e) {
        if ((e as { code?: string }).code === "23505" || /shortlist_open/.test(String((e as Error)?.message))) return fail("This product has been shortlisted again since then: decide on the new one.", 409);
        throw e;
      }
    }
    if (b.action === "remove") {
      const gone = ((await q`with x as (update finder.shortlist s set status = 'removed' where s.id = ${id} and s.status = 'shortlisted' and s.added_by = ${me.id}
            and not exists (select 1 from finder.shortlist_views v where v.item_id = s.id and v.user_id <> ${me.id}) returning s.id, s.item_key, s.sheet_state, s.sheet_row),
          e as (insert into finder.shortlist_events (item_id, user_id, action) select id, ${me.id}, 'removed' from x)
        select * from x`) as Array<{ item_key: string; sheet_state: string; sheet_row: Record<string, unknown> }>)[0];
      if (!gone) {
        const now = ((await q`select s.status, s.added_by from finder.shortlist s where s.id = ${id}`) as Array<{ status: string; added_by: number }>)[0];
        return fail(!now || now.status === "removed" ? "This product is already removed." : Number(now.added_by) !== me.id ? "Only the user who shortlisted it can remove it."
          : now.status !== "shortlisted" ? `It is already ${now.status}: it can't be removed any more.` : "Another user has seen it: it can only be accepted or rejected now.", 409);
      }
      const sheet = gone.sheet_state === "saved" ? await callSheet("remove", [gone.sheet_row], pin) : { ok: true };
      return Response.json({ ok: true, key: gone.item_key, offSheet: gone.sheet_state === "saved" && !!sheet.ok, sheet: sheet.ok ? "" : sheet.error || "The sheet did not answer." });
    }
    if (b.action === "sheet") {
      const row = ((await q`select id, sheet_row from finder.shortlist where id = ${id} and status <> 'removed' and sheet_state in ('', 'failed')`) as Array<{ id: number; sheet_row: Record<string, unknown> }>)[0];
      if (!row) return Response.json({ ok: true });
      const why = await toSheet([{ id: Number(row.id), row: row.sheet_row }], pin);
      return why ? fail(why, 502) : Response.json({ ok: true });
    }
    return fail("Unknown action.");
  } catch (e) {
    console.error("shortlist", e);
    return fail("The database did not answer. Try again.", 503);
  }
}
