import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Isolate the mock-auth integration build from the running developer app.
  distDir: process.env.FRAMEDECK_TEST_DIST_DIR || ".next",
  // Allow only explicitly configured LAN hosts to load dev assets.
  allowedDevOrigins: process.env.FRAMEDECK_DEV_HOSTS?.split(",")
    .map((host) => host.trim())
    .filter(Boolean),
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
