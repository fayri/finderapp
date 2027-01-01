"use client";
import { useEffect, useState } from "react";
// A page that stays open keeps the old app after an update (owner, 1 Jan 2027: fees looked "still not built" on a page opened before
// it). Asked every 5 minutes and when you come back to the tab; it never reloads by itself, a search may be running
export function NewVersion({ commit }: { commit: string }) {
  const [old, setOld] = useState(false);
  useEffect(() => {
    if (commit === "development") return;
    let last = Date.now(), stop = false;
    const ask = () => { if (document.hidden || Date.now() - last < 60_000) return; last = Date.now(); void fetch("/api/version").then((r) => r.json()).then((d: { commit?: string }) => { if (!stop && d.commit && d.commit !== "development" && d.commit !== commit) setOld(true); }).catch(() => {}); };
    const t = window.setInterval(ask, 5 * 60_000);
    document.addEventListener("visibilitychange", ask);
    return () => { stop = true; window.clearInterval(t); document.removeEventListener("visibilitychange", ask); };
  }, [commit]);
  return old ? <button type="button" className="new-version" title="This page still runs the older version. If a search is running, let it finish first: reloading stops it." onClick={() => window.location.reload()}>New version · Reload</button> : null;
}
