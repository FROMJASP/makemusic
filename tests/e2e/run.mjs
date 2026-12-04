// Alle headless tests die een gerepareerde bug vasthouden, in Chromium en WebKit, één voor één.
// `pnpm test:e2e` tegen de statische build: `pnpm build:studio && node scripts/serve-studio.mjs 4097`.
// Een test hier toevoegen: een bestand in tests/e2e dat lib.mjs gebruikt, en zijn naam in TESTS.
import { spawn } from "node:child_process";

const TESTS = ["menus", "midireload", "tuner", "sweep"];
const ENGINES = (process.env.ENGINES ?? "chromium,webkit").split(",");
const LIMIT = 180_000;

const failed = [];
for (const engine of ENGINES) {
  for (const t of TESTS) {
    const start = Date.now();
    const code = await new Promise((res) => {
      const c = spawn("node", [`tests/e2e/${t}.mjs`], { env: { ...process.env, ENGINE: engine }, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      c.stdout.on("data", (d) => (out += d));
      c.stderr.on("data", (d) => (out += d));
      const kill = setTimeout(() => { out += `\nte lang (meer dan ${LIMIT / 1000} s)`; c.kill("SIGKILL"); }, LIMIT);
      c.on("exit", (code) => {
        clearTimeout(kill);
        if (code !== 0) console.log(out);
        res(code);
      });
    });
    console.log(`${code === 0 ? "OK  " : "FOUT"} ${engine} ${t} (${Math.round((Date.now() - start) / 1000)} s)`);
    if (code !== 0) failed.push(`${engine} ${t}`);
  }
}
if (failed.length) {
  console.log(`\nMislukt: ${failed.join(", ")}`);
  process.exit(1);
}
console.log("\nAlle headless tests geslaagd.");
