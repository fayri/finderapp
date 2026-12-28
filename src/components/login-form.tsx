"use client";
// Log in, and choose a new password (the first time, or from the menu at the top)
import { useEffect, useState } from "react";

const post = (body: unknown) => fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  .then((r) => r.json() as Promise<{ ok?: boolean; error?: string; mustChange?: boolean }>).catch(() => ({ ok: false, error: "No connection. Try again.", mustChange: false }));

export function LoginForm() {
  const [step, setStep] = useState<"login" | "change">("login");
  const [first, setFirst] = useState(false); // a password must be chosen before anything else
  const [login, setLogin] = useState(""), [password, setPassword] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState("");
  const [show, setShow] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    void fetch("/api/auth").then((r) => r.json()).then((j) => {
      if (!j?.user) return;
      setLogin(j.user.login);
      setStep("change");
      setFirst(!!j.user.mustChange);
    }).catch(() => {});
  }, []);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (step === "change" && next !== again) { setError("The two new passwords are not the same."); return; }
    setBusy(true);
    const j = await post(step === "login" ? { action: "login", login, password } : { action: "change-password", current: password, password: next });
    setBusy(false);
    if (!j.ok) { setError(j.error || "That did not work. Try again."); return; }
    if (step === "login" && j.mustChange) { setStep("change"); setFirst(true); return; } // the password just typed stays filled in
    window.location.assign("/offers");
  }
  const type = show ? "text" : "password";
  return (
    <main className="login-page">
      <form className="login-card" onSubmit={send}>
        <h1>finder<span>app</span></h1>
        <p>{step === "login" ? "Log in to continue." : first ? "Choose your own password. The first one works only for this." : "Change your password."}</p>
        {step === "login" ? (
          <label>User name or email<input name="username" autoComplete="username" autoCapitalize="none" autoFocus required value={login} onChange={(e) => setLogin(e.target.value)} /></label>
        ) : <input type="hidden" name="username" autoComplete="username" value={login} readOnly />}
        <label>{step === "login" ? "Password" : "Current password"}<input name="password" type={type} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {step === "change" ? (
          <>
            <label>New password (8 characters or more)<input name="new-password" type={type} autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} /></label>
            <label>New password again<input name="new-password-again" type={type} autoComplete="new-password" minLength={8} required value={again} onChange={(e) => setAgain(e.target.value)} /></label>
          </>
        ) : null}
        <label className="login-show"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password</label>
        {error ? <p className="login-error" role="alert">{error}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "One moment…" : step === "login" ? "Log in" : "Save password"}</button>
        {step === "change" && !first ? <a href="/offers">Back without changing</a> : null}
      </form>
    </main>
  );
}
