// Login, log out, change password (owner, 28 Dec 2026), see src/lib/auth.ts
//   GET                                               -> {ok, enabled, user: {login, name, role, mustChange} | null}
//   POST {action:"login", login, password}            -> {ok, mustChange} + cookie
//   POST {action:"change-password", current, password}-> {ok}   (every other browser is logged out)
//   Admin only (owner, 28 Dec 2026: "create a new user"):
//   POST {action:"users"}                             -> {ok, users:[{id, login, role, active, mustChange, lastLogin}]}
//   POST {action:"user-add", login, password, role}   -> {ok}   the password is a first one: the user chooses his own
//   POST {action:"user-reset", id, password}          -> {ok}   forgotten: a new first password; logged out everywhere
//   POST {action:"user-active", id, active}           -> {ok}   switched off: can't log in; what he did stays
//   POST {action:"logout"}                            -> {ok}
import { cookies, headers } from "next/headers";
import { COOKIE, SESSION_DAYS, endSession, ensureAdmin, hashPassword, passwordFits, startSession, userOf } from "@/lib/auth";
import { dbUrl, sql } from "@/lib/db";

export const maxDuration = 30;
const fail = (error: string, status = 400) => Response.json({ ok: false, error }, { status });

// 8 wrong passwords from one address: a pause of 15 minutes
const wrong = new Map<string, { n: number; at: number }>();
const WAIT = 15 * 60_000;

export async function GET() {
  if (!dbUrl()) return Response.json({ ok: true, enabled: false, user: null });
  try { return Response.json({ ok: true, enabled: true, user: await userOf((await cookies()).get(COOKIE)?.value) }); }
  catch { return fail("The database did not answer. Try again.", 503); }
}

export async function POST(req: Request) {
  if (!dbUrl()) return fail("No database: add DATABASE_URL (Neon) in Render.");
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail("Bad request."); }
  const jar = await cookies(), token = jar.get(COOKIE)?.value;
  const setCookie = (value: string) => jar.set(COOKIE, value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_DAYS * 86400 });
  const from = ((await headers()).get("cf-connecting-ip") || (await headers()).get("x-forwarded-for") || "?").split(",")[0].trim();
  const blocked = () => { const w = wrong.get(from); if (w && Date.now() - w.at > WAIT) wrong.delete(from); return (wrong.get(from)?.n ?? 0) >= 8; };
  const miss = () => { if (wrong.size > 5000) wrong.clear(); wrong.set(from, { n: (wrong.get(from)?.n ?? 0) + 1, at: Date.now() }); };
  try {
    const { q, ready } = sql();
    await ready;
    if (b.action === "login") {
      if (blocked()) return fail("Too many wrong passwords. Try again in 15 minutes.", 429);
      await ensureAdmin();
      const login = String(b.login ?? "").trim().toLowerCase().slice(0, 200), password = String(b.password ?? "").slice(0, 200);
      const u = ((await q`select id, pass_hash, must_change from finder.users where login = ${login} and active`) as Array<{ id: number; pass_hash: string; must_change: boolean }>)[0];
      if (!u || !(await passwordFits(password, u.pass_hash))) { miss(); return fail("Wrong user name or password.", 401); }
      wrong.delete(from);
      setCookie(await startSession(Number(u.id)));
      return Response.json({ ok: true, mustChange: u.must_change });
    }
    if (b.action === "logout") {
      if (token) await endSession(token);
      jar.delete(COOKIE);
      return Response.json({ ok: true });
    }
    if (b.action === "change-password") {
      const user = await userOf(token);
      if (!user) return fail("Please log in.", 401);
      if (blocked()) return fail("Too many wrong passwords. Try again in 15 minutes.", 429);
      const current = String(b.current ?? "").slice(0, 200), password = String(b.password ?? "");
      const u = ((await q`select pass_hash from finder.users where id = ${user.id}`) as Array<{ pass_hash: string }>)[0];
      if (!u || !(await passwordFits(current, u.pass_hash))) { miss(); return fail("The current password is wrong."); }
      if (password.length < 8 || password.length > 200) return fail("The new password needs at least 8 characters.");
      if (password === current || password.toLowerCase() === user.login) return fail("Choose a password that is new and not your user name.");
      await q`update finder.users set pass_hash = ${await hashPassword(password)}, must_change = false where id = ${user.id}`;
      await q`delete from finder.sessions where user_id = ${user.id}`;
      setCookie(await startSession(user.id));
      return Response.json({ ok: true });
    }
    if (String(b.action).startsWith("user")) {
      const me = await userOf(token);
      if (!me || me.mustChange) return fail("Please log in.", 401);
      if (me.role !== "admin") return fail("Only the admin can manage users.", 403);
      const first = String(b.password ?? ""), id = Math.floor(Number(b.id)) || 0;
      const shortPw = first.length < 6 || first.length > 200 ? "The first password needs at least 6 characters." : "";
      if (b.action === "users") {
        const rows = (await q`select id, login, role, active, must_change, last_login_at from finder.users order by role <> 'admin', login`) as Array<{ id: number; login: string; role: string; active: boolean; must_change: boolean; last_login_at: string | Date | null }>;
        return Response.json({ ok: true, me: me.id, users: rows.map((u) => ({ id: Number(u.id), login: u.login, role: u.role, active: u.active, mustChange: u.must_change, lastLogin: u.last_login_at ? new Date(u.last_login_at).getTime() : 0 })) });
      }
      if (b.action === "user-add") {
        const login = String(b.login ?? "").trim().toLowerCase(), role = b.role === "admin" ? "admin" : "member";
        if (!/^[a-z0-9][a-z0-9._%+@-]{2,99}$/.test(login)) return fail("Type an email or a user name: at least 3 letters or digits, no spaces.");
        if (shortPw) return fail(shortPw);
        const made = (await q`insert into finder.users (login, name, pass_hash, role) values (${login}, ${login.split("@")[0]}, ${await hashPassword(first)}, ${role}) on conflict (login) do nothing returning id`) as unknown[];
        return made.length ? Response.json({ ok: true }) : fail(`${login} is already a user.`);
      }
      if (id === me.id) return fail("This is your own account: use Change password.");
      if (b.action === "user-reset") {
        if (shortPw) return fail(shortPw);
        const done = (await q`update finder.users set pass_hash = ${await hashPassword(first)}, must_change = true where id = ${id} returning id`) as unknown[];
        await q`delete from finder.sessions where user_id = ${id}`;
        return done.length ? Response.json({ ok: true }) : fail("User not found.");
      }
      if (b.action === "user-active") {
        await q`update finder.users set active = ${!!b.active} where id = ${id}`;
        if (!b.active) await q`delete from finder.sessions where user_id = ${id}`;
        return Response.json({ ok: true });
      }
    }
    return fail("Unknown action.");
  } catch (e) {
    console.error("auth", e);
    return fail("The database did not answer. Try again.", 503);
  }
}
