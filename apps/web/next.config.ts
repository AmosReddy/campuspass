import path from "node:path";
import { config } from "dotenv";
import type { NextConfig } from "next";

// All apps share the single .env at the repo root (NEXT_PUBLIC_API_URL etc.).
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // our shared workspace package ships compiled ESM; let Next bundle it
  transpilePackages: ["@campuspass/shared"],
  turbopack: {
    root: path.resolve(import.meta.dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The old separate pages now live on one /auth page (query strings such as ?next= are kept).
  async redirects() {
    return [
      { source: "/login", destination: "/auth", permanent: true },
      { source: "/signup", destination: "/auth?mode=signup", permanent: true },
      { source: "/college/signup", destination: "/auth?mode=signup&type=institute", permanent: true },
    ];
  },
  /**
   * The browser calls /api/v1/* on the SAME site as the web app, and Next.js forwards it to the API.
   * Why: the refresh-token cookie is httpOnly + SameSite. If the browser called the API's own domain
   * (e.g. *.onrender.com from *.vercel.app) the cookie would be "third-party" and browsers block it.
   * Same setup locally and in production → no CORS, no cookie surprises.
   */
  async rewrites() {
    const apiOrigin = process.env.API_ORIGIN?.replace(/\/$/, "");
    return apiOrigin ? [{ source: "/api/v1/:path*", destination: `${apiOrigin}/api/v1/:path*` }] : [];
  },
};

export default nextConfig;
