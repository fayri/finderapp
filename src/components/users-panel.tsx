"use client";
// Users (owner, 28 Dec 2026): the admin adds a user with an email or a name and a first password; the user chooses his own
// password at the first login. Forgotten password: "New first password". A user is switched off, never deleted, so that
// what he did keeps his name.
import { useEffect, useState } from "react";

type Row = { id: number; login: string; role: string; active: boolean; mustChange: boolean; lastLogin: number };
const post = (body: unknown) => fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  .then((r) => r.json() as Promise<{ ok?: boolean; error?: string; me?: number; users?: Row[] }>).catch(() => ({ ok: false, error: "No connection. Try again." } as { ok?: boolean; error?: string; me?: number; users?: Row[] }));
const when = (t: number) => (t ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "not yet");

export function UsersPanel() {
  const [rows, setRows] = useState<Row[] | null>(null), [me, setMe] = useState(0);
  const [login, setLogin] = useState(""), [password, setPassword] = useState(""), [role, setRole] = useState("member");
  const [resetId, setResetId] = useState(0), [resetPw, setResetPw] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const show = (j: { ok?: boolean; error?: string; me?: number; users?: Row[] }) => { if (j.ok && j.users) { setRows(j.users); setMe(j.me ?? 0); } else setNote({ ok: false, text: j.error || "Could not load the users." }); };
  useEffect(() => { void post({ action: "users" }).then(show); }, []);
  async function run(body: unknown, text: string) {
    setBusy(true); setNote(null);
    const j = await post(body);
    if (j.ok) show(await post({ action: "users" }));
    setBusy(false);
    setNote(j.ok ? { ok: true, text } : { ok: false, text: j.error || "That did not work. Try again." });
    return !!j.ok;
  }
  return (
    <main className="users-page">
      <p><a href="/offers">‹ Back to Supplier offers</a></p>
      <h1>Users</h1>
      <form className="users-add" onSubmit={(e) => { e.preventDefault(); void run({ action: "user-add", login, password, role }, `${login.trim().toLowerCase()} added. Give them the first password; they choose their own when they log in.`).then((ok) => { if (ok) { setLogin(""); setPassword(""); setRole("member"); } }); }}>
        <label>Email or user name<input required autoComplete="off" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} /></label>
        <label>First password (6 or more)<input required minLength={6} autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <label>Role<select value={role} onChange={(e) => setRole(e.target.value)}><option value="member">Member</option><option value="admin">Admin (can manage users)</option></select></label>
        <button type="submit" disabled={busy}>Add user</button>
      </form>
      {note ? <p className={note.ok ? "users-ok" : "users-bad"} role={note.ok ? "status" : "alert"}>{note.text}</p> : null}
      {rows ? (
        <ul className="users-list">
          {rows.map((u) => (
            <li key={u.id} className={u.active ? "" : "is-off"}>
              <span><b>{u.login}</b>{u.id === me ? " (you)" : ""}<small>{u.role === "admin" ? "Admin" : "Member"} · {!u.active ? "switched off" : u.mustChange ? "has not chosen a password yet" : `last login ${when(u.lastLogin)}`}</small></span>
              {u.id === me ? <a href="/login?change=1">Change password</a> : resetId === u.id ? (
                <form onSubmit={(e) => { e.preventDefault(); void run({ action: "user-reset", id: u.id, password: resetPw }, `New first password set for ${u.login}. They choose their own when they log in.`).then((ok) => { if (ok) { setResetId(0); setResetPw(""); } }); }}>
                  <input autoFocus required minLength={6} autoComplete="off" placeholder="new first password" aria-label={`New first password for ${u.login}`} value={resetPw} onChange={(e) => setResetPw(e.target.value)} />
                  <button type="submit" disabled={busy}>Save</button><button type="button" onClick={() => setResetId(0)}>Cancel</button>
                </form>
              ) : (
                <span className="users-tools">
                  {u.active ? <button type="button" disabled={busy} onClick={() => { setResetId(u.id); setResetPw(""); }}>New first password</button> : null}
                  <button type="button" disabled={busy} onClick={() => void run({ action: "user-active", id: u.id, active: !u.active }, u.active ? `${u.login} is switched off and logged out.` : `${u.login} can log in again.`)}>{u.active ? "Switch off" : "Switch on"}</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : !note ? <p>Loading…</p> : null}
    </main>
  );
}
