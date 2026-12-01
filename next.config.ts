import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone-output: de Dockerfile kopieert alleen .next/standalone naar de
  // runner-laag, zodat het productie-image geen node_modules meesleept.
  output: "standalone",

  // De dev-server draait op de Mini maar wordt via Caddy op een eigen hostnaam
  // bediend. Zonder deze regel blokkeert Next de dev-chunks als cross-origin en
  // hydrateert er niets: de pagina ziet er goed uit maar reageert nergens op.
  allowedDevOrigins: ["mini.ohmydaw.com", "mini.makemusic.iam-studios.com"],

  // De app is een DAW geworden: alles begint bij het Dashboard van de studio.
  // De oude adressen sturen daarheen, ook /quests, waar de desktop-app tot en
  // met 0.2.0 mee opent.
  async redirects() {
    const toDashboard = ["/quests", "/stukken", "/toonsoorten", "/oefenen/:rest*", "/motor", "/instellingen", "/challenge/:rest*"];
    // De oude namen sturen door naar OhMyDAW, en www naar het kale domein.
    const hosts: [string, string][] = [
      ["makemusic.iam-studios.com", "https://ohmydaw.com"],
      ["www.ohmydaw.com", "https://ohmydaw.com"],
      ["dev.makemusic.iam-studios.com", "https://dev.ohmydaw.com"],
    ];
    return [
      ...hosts.map(([host, to]) => ({ source: "/:path*", has: [{ type: "host" as const, value: host }], destination: `${to}/:path*`, permanent: true })),
      ...toDashboard.map((source) => ({ source, destination: "/studio", permanent: false })),
      { source: "/song/:id", destination: "/studio/:id", permanent: false },
    ];
  },
};

export default nextConfig;
