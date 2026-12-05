// Uitleg per onderdeel (src/i18n/explain.ts, het uitlegvak van Explain.tsx). Draait in `pnpm verify:theory`.
// Elk commando en elk blok van de gereedschapsbalk heeft een uitleg (de compiler eist de sleutel, dit de inhoud):
// Engels, kort, een hele zin, geen em-dash, en de plek van elk blok bestaat echt in EditWindow.
import { readdirSync, readFileSync } from "node:fs";
import { COMMANDS } from "../src/lib/hotkeys";
import { TOOL_BLOCKS } from "../src/lib/layout";
import { BLOCK_SELECTOR, EXPLAIN_BLOCKS, EXPLAIN_CMDS, EXPLAIN_HEAD } from "../src/i18n/explain";

let failures = 0;
const fail = (m: string) => {
  failures++;
  console.log(`FOUT ${m}`);
};
const MAX = 160;
const DUTCH = /\b(het|een|de|niet|spoor|knop|opnemen|en|van|naar)\b/i;
function checkText(where: string, t: string | undefined) {
  if (!t || !t.trim()) return fail(`${where}: geen uitleg`);
  if (t.length > MAX) fail(`${where}: langer dan ${MAX} tekens (${t.length})`);
  if (/[—–]/.test(t)) fail(`${where}: em-dash of en-dash`);
  if (!/[.!?]$/.test(t)) fail(`${where}: geen hele zin (punt aan het eind)`);
  if (DUTCH.test(t)) fail(`${where}: lijkt Nederlands ("${t.match(DUTCH)?.[0]}")`);
}
for (const c of COMMANDS) checkText(`commando ${c.id}`, (EXPLAIN_CMDS as Record<string, string>)[c.id]);
for (const k of Object.keys(EXPLAIN_CMDS)) if (!COMMANDS.some((c) => c.id === k)) fail(`uitleg voor onbekend commando ${k}`);
for (const b of TOOL_BLOCKS) checkText(`blok ${b}`, EXPLAIN_BLOCKS[b]);
for (const [k, t] of Object.entries(EXPLAIN_HEAD)) checkText(`knop ${k}`, t);

// Elke klasse waarmee het vak een blok vindt, staat ook echt in de studio (EditWindow of een onderdeel ervan).
const dir = new URL("../src/components/studio/", import.meta.url);
const src = readdirSync(dir).filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
for (const b of TOOL_BLOCKS) {
  const classes = BLOCK_SELECTOR[b].split(",").map((x) => x.trim().split(".").filter(Boolean).pop()!);
  if (!classes.some((c) => new RegExp(`className=[{"\`][^>]*\\b${c}\\b`).test(src))) fail(`blok ${b}: klasse ${BLOCK_SELECTOR[b]} niet gevonden in de studio`);
}

if (failures) {
  console.log(`\n${failures} controle(s) mislukt.`);
  process.exit(1);
}
console.log(`Uitleg: ${COMMANDS.length} commando's en ${TOOL_BLOCKS.length} blokken, elk een korte Engelse zin.`);
