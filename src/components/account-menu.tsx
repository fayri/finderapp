"use client";
// Who is logged in, with "Change password" and "Log out"; says so when the login has ended while the page was open
import { useEffect, useState } from "react";

export function AccountMenu() {
  const [user, setUser] = useState<{ login: string; name: string; role: string } | null>(null);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    void fetch("/api/auth").then((r) => r.json()).then((j) => setUser(j?.user ?? null)).catch(() => {});
    const real = window.fetch;
    const watched: typeof fetch = async (...a) => {
      const r = await real(...a);
      if (r.status === 401 && r.url.startsWith(`${window.location.origin}/api/`)) {
        r.clone().json().then((j) => { if (j?.loggedOut) setEnded(true); }).catch(() => {});
      }
      return r;
    };
    window.fetch = watched;
    return () => { if (window.fetch === watched) window.fetch = real; };
  }, []);
  if (ended) return <span className="account-ended" role="alert">You are logged out: changes are not saved. <a href="/login">Log in</a></span>;
  if (!user) return null;
  return (
    <details className="account-menu">
      <summary title={`Logged in as ${user.login}`}>{user.name.split("@")[0]}</summary>
      <div>
        {user.role === "admin" ? <a href="/users">Users</a> : null}
        <a href="/login?change=1">Change password</a>
        <button type="button" onClick={() => { void fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "logout" }) }).finally(() => window.location.assign("/login")); }}>Log out</button>
      </div>
    </details>
  );
}
