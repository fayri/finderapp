import { getBuildVersion } from "@/lib/build-version";
// Which build the server runs: an open page asks now and then and says when it is an older one (src/components/new-version.tsx)
export function GET() { return Response.json({ commit: getBuildVersion().split("|")[0] }, { headers: { "cache-control": "no-store" } }); }
