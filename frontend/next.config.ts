import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Standalone output keeps the production Docker image small (step 4).
  // Off by default so `next start` works for local runs and end-to-end tests.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // Trace files from the repo root so the shared contracts package is included.
  outputFileTracingRoot: path.resolve(process.cwd(), ".."),
  // The shared contracts package ships TypeScript source.
  transpilePackages: ["@hivemind/contracts"],
  images: {
    // 75 is the default; the marketing screenshots use 95 so their small text stays crisp.
    qualities: [75, 95],
    formats: ["image/avif", "image/webp"],
  },
};

export default nextConfig;
