import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  output: "standalone",
  experimental: {
    // A product search reads every Amazon results page (several minutes); the default 30 s proxy limit cut it off with HTTP 500.
    proxyTimeout: 20 * 60 * 1000,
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
