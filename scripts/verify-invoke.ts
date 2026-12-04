// Elk commando dat het scherm aan de app vraagt, moet de app ook kennen (bugjacht 4-12-2026).
// Een naam die niet in `tauri::generate_handler![...]` staat (een tikfout, een hernoemd of nog niet
// geregistreerd commando) geeft in de app pas een fout als je die knop gebruikt, en een scherm dat op
// het antwoord wacht blijft dan hangen. Deze controle leest de code als tekst:
// - de namen in generate_handler! in src-tauri/src/lib.rs, en of elk daarvan een #[tauri::command] is;
// - elke `call("...")` / `invoke("...")` in src/, en elke string die eruitziet als een commando van
//   de app (begint met een voorvoegsel dat geregistreerde commando's hebben, zoals `engine_`).
// Draait in `pnpm verify:native` (dus in CI).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(p, "utf8");
function walk(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (ext.test(n)) out.push(p);
  }
  return out;
}

// De geregistreerde commando's.
const lib = read("src-tauri/src/lib.rs");
const block = lib.match(/generate_handler!\[([\s\S]*?)\]\)/)?.[1];
if (!block) {
  console.error("verify-invoke: generate_handler![...] niet gevonden in src-tauri/src/lib.rs");
  process.exit(1);
}
const registered = new Set(
  block
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n")
    .split(",")
    .map((s) => s.trim().split("::").pop()!)
    .filter(Boolean),
);

// Welke functies een #[tauri::command] zijn.
const commands = new Set<string>();
for (const f of walk("src-tauri/src", /\.rs$/)) {
  const lines = read(f).split("\n");
  lines.forEach((l, i) => {
    if (!/^\s*#\[tauri::command/.test(l)) return;
    for (let j = i + 1; j < Math.min(lines.length, i + 30); j++) {
      const m = lines[j].match(/\bfn\s+([a-z0-9_]+)/);
      if (m) {
        commands.add(m[1]);
        break;
      }
    }
  });
}

const bad: string[] = [];
for (const name of registered) if (!commands.has(name)) bad.push(`generate_handler noemt "${name}", maar dat is geen #[tauri::command]`);

// Voorvoegsels van de geregistreerde commando's (engine_, project_, remote_, ...).
const prefixes = new Set([...registered].map((n) => n.split("_")[0] + "_"));
const files = walk("src", /\.(ts|tsx)$/);
let calls = 0;
for (const f of files) {
  const text = read(f);
  for (const m of text.matchAll(/\b(?:call|invoke)(?:<[^()]*>)?\(\s*["']([a-zA-Z0-9_:|-]+)["']/g)) {
    calls++;
    const name = m[1];
    // Tauri-commando's zijn snake_case; `call("play")` in EditWindow is doorsturen naar het hoofdvenster.
    if (name.startsWith("plugin:") || !/^[a-z]+(_[a-z0-9]+)+$/.test(name)) continue;
    if (!registered.has(name)) bad.push(`${f}: roept "${name}" aan, maar de app kent dat commando niet (generate_handler in src-tauri/src/lib.rs)`);
  }
  for (const m of text.matchAll(/["']([a-z]+_[a-z0-9_]+)["']/g)) {
    const name = m[1];
    const pre = name.split("_")[0] + "_";
    if (!prefixes.has(pre) || registered.has(name)) continue;
    // Alleen wat als een commando gebruikt wordt: in een aanroep, of als waarde naast andere commando's.
    const line = text.slice(text.lastIndexOf("\n", m.index) + 1, text.indexOf("\n", m.index));
    if (/\b(call|invoke)\b|cmd|command/i.test(line)) bad.push(`${f}: "${name}" lijkt een commando, maar de app kent het niet`);
  }
}

if (calls === 0) {
  console.error("verify-invoke: geen enkele call(\"...\") of invoke(\"...\") gevonden; klopt het patroon nog?");
  process.exit(1);
}
if (bad.length) {
  console.error(`verify-invoke: ${bad.length} probleem/problemen:`);
  for (const b of bad) console.error("  " + b);
  process.exit(1);
}
console.log(`verify-invoke: ${calls} aanroepen, alle ${registered.size} geregistreerde commando's bestaan en elk aangeroepen commando is geregistreerd`);
