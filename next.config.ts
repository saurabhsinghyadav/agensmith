import { createRequire } from "node:module";
import type { NextConfig } from "next";

const requireFromConfig = createRequire(import.meta.url);

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: "security",
  },
  // Pi's native ESM/WASM runtime must be loaded by Node, not transformed by Turbopack.
  serverExternalPackages: ["@ai-sdk/harness-pi"],
  // The database driver reads this CA at runtime from the private server filesystem.
  outputFileTracingIncludes: { "/*": ["./infra/certs/supabase-ca.crt"] },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }, {
      source: "/auth/:path*",
      headers: [
        // Callback URLs can contain one-time tokens; never send them as referrers.
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      // Only the global stylesheet needs Tailwind. Preserve CSS Module exports.
      "globals.css": {
        // Give generated workers an absolute path instead of resolving from .next.
        loaders: [requireFromConfig.resolve("@tailwindcss/turbopack")],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
