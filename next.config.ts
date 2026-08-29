import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone-output: de Dockerfile kopieert alleen .next/standalone naar de
  // runner-laag, zodat het productie-image geen node_modules meesleept.
  output: "standalone",
};

export default nextConfig;
