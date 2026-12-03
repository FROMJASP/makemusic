// De studio als statische build voor de desktop-app (stap 2 van docs/zware-sessies.md).
// `node scripts/build-studio.mjs` maakt .studio-out/ (frontendDist in src-tauri/tauri.conf.json).
// STUDIO_API_BASE kiest de server (standaard https://ohmydaw.com).
// Raakt .next van de dev-server niet: eigen distDir en eigen pagina's (*.studio.tsx).
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";

const out = process.env.STUDIO_OUT || ".studio-out";
if (existsSync(out)) rmSync(out, { recursive: true, force: true });
const r = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["next", "build"], {
  stdio: "inherit",
  env: { ...process.env, STUDIO_EXPORT: "1", STUDIO_OUT: out, NEXT_TELEMETRY_DISABLED: "1" },
  shell: process.platform === "win32",
});
if (r.status !== 0) process.exit(r.status ?? 1);
// Wat alleen de site gebruikt hoeft niet in de app.
for (const f of ["devlog", "studio-edit.jpg", "studio-mix.jpg", "file.svg", "globe.svg", "next.svg", "vercel.svg", "window.svg"]) {
  rmSync(`${out}/${f}`, { recursive: true, force: true });
}
