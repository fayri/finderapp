// Regal lookups already done, in one request for a whole file (owner, 7 Dec 2026).
//   POST {action:"get", eans:[...]}         -> {ok, results:[LookupResult]}  (EANs checked before; no Regal request)
//   POST {action:"listed", eans:[...]}      -> {ok, found, missing, old}  (EANs on regalsales.co.uk or not, as last seen)
//   POST {action:"put", results:[...]}      -> {ok}  (results the page built from the Regal price sheet)
import { cleanLookup, readListed, readLookups, saveLookups } from "@/lib/regal-cache";
import type { LookupResult } from "@/lib/types";

export const maxDuration = 30;

export async function POST(req: Request) {
  let body: { action?: string; eans?: unknown; results?: unknown };
  try { body = await req.json(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  if (body.action === "get") {
    const eans = (Array.isArray(body.eans) ? body.eans : []).map(String).filter((e) => /^\d{8,14}$/.test(e)).slice(0, 5000);
    const found = await readLookups(eans);
    return Response.json({ ok: true, results: [...found.values()] });
  }
  if (body.action === "listed") {
    const eans = (Array.isArray(body.eans) ? body.eans : []).map(String).filter((e) => /^\d{8,14}$/.test(e)).slice(0, 5000);
    try { return Response.json({ ok: true, ...(await readListed(eans)) }); }
    catch { return Response.json({ ok: false, error: "The database did not answer." }, { status: 503 }); }
  }
  if (body.action === "put") {
    const list = (Array.isArray(body.results) ? body.results : []).slice(0, 2000) as Partial<LookupResult>[];
    await saveLookups(list.map(cleanLookup).filter((r): r is LookupResult => !!r));
    return Response.json({ ok: true });
  }
  return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
}
