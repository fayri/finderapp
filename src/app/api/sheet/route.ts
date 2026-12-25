// Google Sheet relay (owner, 3 Dec 2026 15:48: nobody should have to type the sheet link or PIN).
// The web app link is built in; the PIN lives only on the server (Render env SHEET_PIN) and is added here,
// so it never reaches the page. A PIN typed in Settings is used only when SHEET_PIN is not set.
export const maxDuration = 30;

const DEFAULT_SHEET_URL =
  // the 25 Dec 2026 script (add, update, remove, keys); the owner deployed it as a new web app
  "https://script.google.com/macros/s/AKfycbx2JNvN5J13jVlMxDg2YaG_zNXaII9XgI4243hvqJqM-kBMgtRKGHKBSLtRo8bwUE-KPw/exec";
const sheetUrl = () => (process.env.SHEET_URL || DEFAULT_SHEET_URL).trim();
const serverPin = () => (process.env.SHEET_PIN || "").trim();

export async function GET() {
  return Response.json({ ok: true, pinOnServer: Boolean(serverPin()) });
}

export async function POST(req: Request) {
  let body: { action?: string; rows?: unknown; pin?: string };
  try { body = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  // add, update, remove and keys (owner, 25 Dec 2026) need the sheet script of 25 Dec (sheets/finder-sheet-writer.gs)
  if (!["check", "append", "update", "remove", "keys"].includes(String(body.action))) return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 2000) : [];
  const pin = serverPin() || String(body.pin ?? "").trim();
  if (!pin) return Response.json({ ok: false, error: "No sheet PIN: add SHEET_PIN in Render, or type the PIN in Settings." });
  try {
    const r = await fetch(sheetUrl(), {
      method: "POST",
      headers: { "content-type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ pin, action: body.action, rows }),
      redirect: "follow",
      signal: AbortSignal.timeout(25_000),
    });
    const text = await r.text();
    try { return Response.json(JSON.parse(text)); }
    catch { return Response.json({ ok: false, error: `The sheet script did not answer properly (HTTP ${r.status}). Check it is deployed with access "Anyone".` }); }
  } catch (e) {
    return Response.json({ ok: false, error: `Could not reach the sheet: ${e instanceof Error ? e.message : String(e)}` });
  }
}
