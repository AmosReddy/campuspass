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
};

export default nextConfig;
