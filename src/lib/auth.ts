// Login (owner, 28 Dec 2026: "only admin login ... with password change option"). Server only.
// The first account is admin / admin; it works for nothing but choosing a new password. Passwords are kept as scrypt
// hashes, a login as the fingerprint of a random token (cookie, 30 days). Without DATABASE_URL (local tests) there is no login.
// Forgotten: run  delete from finder.users where role = 'admin'  in Neon's SQL Editor; admin / admin works again.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { dbUrl, sql } from "@/lib/db";

export const COOKIE = "finder_session";
export const SESSION_DAYS = 30;
export interface User { id: number; login: string; name: string; role: string; mustChange: boolean }

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(password.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await derive(password, salt)).toString("base64")}`;
}
export async function passwordFits(password: string, stored: string): Promise<boolean> {
  const [kind, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64"), got = await derive(password, Buffer.from(salt, "base64"));
  return want.length === got.length && timingSafeEqual(want, got);
}
const fingerprint = (token: string) => createHash("sha256").update(token).digest("hex");

export async function ensureAdmin() {
  const { q, ready } = sql();
  await ready;
  const there = (await q`select 1 from finder.users where role = 'admin' limit 1`) as unknown[];
  if (!there.length) await q`insert into finder.users (login, name, pass_hash, role) values ('admin', 'admin', ${await hashPassword("admin")}, 'admin') on conflict (login) do nothing`;
}

export async function startSession(userId: number): Promise<string> {
  const { q, ready } = sql(), token = randomBytes(32).toString("base64url");
  await ready;
  await q`delete from finder.sessions where expires_at < now()`;
  await q`insert into finder.sessions (token, user_id, expires_at) values (decode(${fingerprint(token)}, 'hex'), ${userId}, now() + make_interval(days => ${SESSION_DAYS}))`;
  await q`update finder.users set last_login_at = now() where id = ${userId}`;
  return token;
}
export async function endSession(token: string) {
  const { q, ready } = sql();
  await ready;
  await q`delete from finder.sessions where token = decode(${fingerprint(token)}, 'hex')`;
}

/** Who this cookie belongs to; null when it is not a login (any more). Throws when the database does not answer. */
export async function userOf(token: string | undefined): Promise<User | null> {
  if (!token || token.length > 100 || !dbUrl()) return null;
  const { q, ready } = sql();
  await ready;
  const rows = (await q`select u.id, u.login, u.name, u.role, u.must_change from finder.sessions s join finder.users u on u.id = s.user_id
    where s.token = decode(${fingerprint(token)}, 'hex') and s.expires_at > now() and u.active`) as Array<{ id: number; login: string; name: string; role: string; must_change: boolean }>;
  const u = rows[0];
  return u ? { id: Number(u.id), login: u.login, name: u.name || u.login, role: u.role, mustChange: u.must_change } : null;
}
