import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  output: "standalone",
  experimental: {
    proxyClientMaxBodySize: "60mb", // the login check (src/proxy.ts) must not cut off a large supplier file (default 10 MB)
    // A product search reads every Amazon results page (several minutes); the default 30 s proxy limit cut it off with HTTP 500.
    proxyTimeout: 20 * 60 * 1000,
  },
  // The word list and price lists: kept by the browser instead of asked for on every visit (Render bandwidth, 28 Dec 2026)
  async headers() {
    return ["/english-words.txt", "/regal_sheet.json", "/regal_costs.json"].map((source) => ({ source,
      headers: [{ key: "Cache-Control", value: `private, max-age=${source.endsWith(".txt") ? 2592000 : 86400}` }] }));
  },
  // The site opens on Supplier offers: the Regal lookup (now /regal) and Amazon matching are hidden (owner, 28 Dec 2026)
  async redirects() {
    return [{ source: "/", destination: "/offers", permanent: false }];
  },
  async rewrites() {
    // BACKEND_URL is set in the Docker image (FastAPI matcher + MCP on 127.0.0.1:8001).
    const backend =
      process.env.BACKEND_URL ??
      (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8001" : "");
    if (!backend) return { beforeFiles: [] };
    // beforeFiles: these must win over the old Next.js route at src/app/api/amazon/match.
    return { beforeFiles: [
      { source: "/api/amazon/match", destination: `${backend}/api/amazon/match` },
      { source: "/api/amazon/offer", destination: `${backend}/api/amazon/offer` },
      { source: "/api/health", destination: `${backend}/health` },
      { source: "/mcp/:path*", destination: `${backend}/mcp/:path*` },
    ] };
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
