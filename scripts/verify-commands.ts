// Geen enkel commando van de app mag op de hoofdthread draaien. Een gewoon
// `#[tauri::command] fn` doet dat wel, en als hij blijft hangen (een geluidskaart
// die niet antwoordt, een slot dat vastzit, een trage schijf) staat de hele app
// stil: zo liep Setup > Audio vast (4-12-2026). Elk commando is dus `async fn` of
// `#[tauri::command(async)]`. Draait in verify:native, dus in CI.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "src-tauri", "src");
const bad: string[] = [];
let total = 0;

for (const f of readdirSync(dir, { recursive: true }) as string[]) {
  if (!f.endsWith(".rs")) continue;
  const lines = readFileSync(join(dir, f), "utf8").split("\n");
  lines.forEach((l, i) => {
    const attr = l.trim().match(/^#\[tauri::command(\((.*)\))?\]$/);
    if (!attr) return;
    total++;
    // De eerstvolgende regel met `fn` (er kunnen doc-commentaar of andere attributen tussen staan).
    let j = i + 1;
    while (j < lines.length && !/\bfn\s/.test(lines[j])) j++;
    const isAsync = /\basync\s+fn\b/.test(lines[j] ?? "") || /\basync\b/.test(attr[2] ?? "");
    if (!isAsync) bad.push(`src-tauri/src/${f}:${j + 1}  ${(lines[j] ?? "").trim()}`);
  });
}

if (total === 0) {
  console.error("verify-commands: geen enkel #[tauri::command] gevonden; klopt het pad nog?");
  process.exit(1);
}
if (bad.length) {
  console.error(`verify-commands: ${bad.length} commando('s) draaien op de hoofdthread. Maak ze async fn of #[tauri::command(async)]:`);
  for (const b of bad) console.error("  " + b);
  process.exit(1);
}
console.log(`verify-commands: alle ${total} commando's draaien buiten de hoofdthread`);
