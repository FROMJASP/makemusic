// De statische studio (.studio-out) lokaal serveren voor headless tests, met
// dezelfde terugval als Tauri: pad, pad.html, pad/index.html, anders index.html.
// `node scripts/serve-studio.mjs [poort]` (standaard 4097). De pagina praat met de
// server die in localStorage `ohmydaw-api-base` staat (bijvoorbeeld mini).
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(process.env.STUDIO_OUT || ".studio-out");
const port = Number(process.argv[2] || 4097);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".txt": "text/plain", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };

async function file(p) {
  try {
    return (await stat(p)).isFile() ? p : null;
  } catch {
    return null;
  }
}

createServer(async (req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+|\/+$/g, "");
  const base = path.join(root, rel);
  if (!base.startsWith(root)) return res.writeHead(403).end();
  const hit = (rel && (await file(base))) || (await file(`${base}.html`)) || (await file(path.join(base, "index.html"))) || path.join(root, "index.html");
  res.writeHead(200, { "content-type": types[path.extname(hit)] ?? "application/octet-stream" });
  res.end(await readFile(hit));
}).listen(port, () => console.log(`statische studio op http://localhost:${port}`));
