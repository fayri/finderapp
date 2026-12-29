// The Google Sheet's web app (sheets/finder-sheet-writer.gs), server only: the link is built in, the PIN is Render's SHEET_PIN
const DEFAULT_SHEET_URL =
  // the 25 Dec 2026 script (add, update, remove, keys); the owner deployed it as a new web app
  "https://script.google.com/macros/s/AKfycbx2JNvN5J13jVlMxDg2YaG_zNXaII9XgI4243hvqJqM-kBMgtRKGHKBSLtRo8bwUE-KPw/exec";
const sheetUrl = () => (process.env.SHEET_URL || DEFAULT_SHEET_URL).trim();
export const serverPin = () => (process.env.SHEET_PIN || "").trim();

export type SheetAnswer = { ok: boolean; error?: string; duplicates?: number[][]; added?: number; removed?: number };
export async function callSheet(action: string, rows: unknown[], typedPin = ""): Promise<SheetAnswer> {
  const pin = serverPin() || typedPin.trim();
  if (!pin) return { ok: false, error: "No sheet PIN: add SHEET_PIN in Render, or type the PIN in Settings." };
  try {
    const r = await fetch(sheetUrl(), {
      method: "POST",
      headers: { "content-type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ pin, action, rows }),
      redirect: "follow",
      signal: AbortSignal.timeout(25_000),
    });
    const text = await r.text();
    try { return JSON.parse(text) as SheetAnswer; }
    catch { return { ok: false, error: `The sheet script did not answer properly (HTTP ${r.status}). Check it is deployed with access "Anyone".` }; }
  } catch (e) {
    return { ok: false, error: `Could not reach the sheet: ${e instanceof Error ? e.message : String(e)}` };
  }
}
