// Every page and every API answer needs a login (owner, 28 Dec 2026). Open: the login page and its API, the health check
// Render uses, the page's own scripts and styles, and /mcp (it has its own secret link). See src/lib/auth.ts.
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, userOf, type User } from "@/lib/auth";
import { dbUrl } from "@/lib/db";

export const config = { matcher: ["/((?!_next/|favicon\\.ico$|mcp/|api/health$|api/auth$).*)"] };

// a login is looked up at most once a minute, not for every request of a page
const seen = new Map<string, { user: User; at: number }>();

// Behind Render the server knows itself only as 0.0.0.0: the address the browser used is in the headers
const to = (req: NextRequest, path: string) => NextResponse.redirect(`${req.headers.get("x-forwarded-proto")?.split(",")[0] || req.nextUrl.protocol.replace(":", "")}://${req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host}${path}`);

export async function proxy(req: NextRequest) {
  if (!dbUrl()) return NextResponse.next();
  const { pathname, search } = req.nextUrl, api = pathname.startsWith("/api/"), token = req.cookies.get(COOKIE)?.value;
  const hit = token ? seen.get(token) : undefined;
  let user = hit && Date.now() - hit.at < 60_000 && !hit.user.mustChange ? hit.user : null;
  if (!user && token) {
    try { user = await userOf(token); } catch {
      return api ? NextResponse.json({ ok: false, error: "The database did not answer. Try again." }, { status: 503 }) : new NextResponse("The database did not answer. Reload this page in a minute.", { status: 503 });
    }
    if (seen.size > 500) seen.clear();
    if (user) seen.set(token, { user, at: Date.now() }); else seen.delete(token);
  }
  if (pathname === "/login") return user && !user.mustChange && !search.includes("change") ? to(req, "/offers") : NextResponse.next();
  if (user && !user.mustChange) return NextResponse.next();
  if (api) return NextResponse.json({ ok: false, login: false, loggedOut: true, error: "Please log in." }, { status: 401 });
  return to(req, user ? "/login?change=1" : "/login");
}
