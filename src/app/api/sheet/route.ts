// Google Sheet relay (owner, 3 Dec 2026 15:48: nobody should have to type the sheet link or PIN).
// The web app link is built in; the PIN lives only on the server (Render env SHEET_PIN) and is added here,
// so it never reaches the page. A PIN typed in Settings is used only when SHEET_PIN is not set.
export const maxDuration = 30;

import { callSheet, serverPin } from "@/lib/sheet";

export async function GET() {
  return Response.json({ ok: true, pinOnServer: Boolean(serverPin()) });
}

export async function POST(req: Request) {
  let body: { action?: string; rows?: unknown; pin?: string };
  try { body = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  // add, update, remove and keys (owner, 25 Dec 2026) need the sheet script of 25 Dec (sheets/finder-sheet-writer.gs)
  if (!["check", "append", "update", "remove", "keys"].includes(String(body.action))) return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 2000) : [];
  return Response.json(await callSheet(String(body.action), rows, String(body.pin ?? "")));
}
