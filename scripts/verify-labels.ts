// Eén handeling, één naam, één plek (5-12-2026, Jasper: "Mix in own window" en "New Mix window" deden
// hetzelfde, "zorgen dat dit niet gebeurt"). Draait in `pnpm verify:theory`.
// 1. Elk commando een eigen naam (Engels, want de app is Engels); hoofdletters, leestekens en "…" tellen niet.
// 2. Namen die bijna gelijk zijn (hooguit twee tekens verschil bij 8 tekens of meer, of gelijk zonder vulwoorden als "own", "its",
//    "new", "the") zijn verdacht, tenzij ze alleen in cijfers of tegenstellingen verschillen (marker 2 en 3, Undo en
//    Redo); anders alleen toegestaan in ALLOW, met de reden waarom het echt twee handelingen zijn.
// 3. Het macOS-menu (AppMenu.tsx): geen id twee keer, en een item dat geen commando is heet niet zoals een commando
//    (dan hoort het dat commando te zijn).
import { readFileSync } from "node:fs";
import { COMMANDS } from "../src/lib/hotkeys";
import { STUDIO } from "../src/i18n/studio";

const s = STUDIO.en;
let failures = 0;
const fail = (m: string) => { failures++; console.log(`FOUT ${m}`); };

const norm = (t: string) => t.toLowerCase().replace(/…|\.\.\./g, "").replace(/[^a-z0-9+ ]/g, " ").replace(/\s+/g, " ").trim();
const FILL = new Set(["in", "its", "own", "the", "a", "an", "new", "open", "show", "to", "of", "window"]);
const core = (t: string) => norm(t).split(" ").filter((w) => !FILL.has(w)).join(" ");
function lev(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** Woordparen die een tegenovergestelde handeling noemen: zo'n verschil is nooit dezelfde handeling. */
const OPPOSITE = [["undo", "redo"], ["left", "right"], ["up", "down"], ["in", "out"], ["start", "end"], ["next", "previous"], ["prev", "next"], ["on", "off"], ["show", "hide"], ["zoom in", "zoom out"], ["before", "after"], ["insert", "remove"], ["copy", "paste"], ["cut", "copy"], ["edit", "mix"]];
/** Verschillen ze alleen in cijfers of in tegenstellingen (Go to marker 2 en 3, Nudge left en right)? */
function differsByDesign(a: string, b: string): boolean {
  const x = a.split(" "), y = b.split(" ");
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    if (x[i] === y[i]) continue;
    if (/^\d+$/.test(x[i]) && /^\d+$/.test(y[i])) continue;
    if (OPPOSITE.some(([p, q]) => (x[i] === p && y[i] === q) || (x[i] === q && y[i] === p))) continue;
    return false;
  }
  return true;
}

/** Paren die op elkaar lijken maar echt iets anders doen. Sleutel: de twee ids op alfabet, met "|". */
const ALLOW: Record<string, string> = {
  "newEditWindow|showEdit": "een nieuw venster tegenover dit venster op Edit zetten",
  "newMixWindow|showMix": "een nieuw venster tegenover dit venster op Mix zetten",
};

const cmds = COMMANDS.map((c) => ({ id: c.id as string, label: (s.cmds as Record<string, string>)[c.id] ?? "" }));
for (const c of cmds) if (!c.label) fail(`commando ${c.id} heeft geen naam in s.cmds`);
const named = cmds.filter((c) => c.label);
const seen = new Map<string, string>();
for (const c of named) {
  const k = norm(c.label);
  if (seen.has(k)) fail(`twee commando's heten "${c.label}": ${seen.get(k)} en ${c.id}`);
  else seen.set(k, c.id);
}
for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) {
  const a = named[i], b = named[j];
  const na = norm(a.label), nb = norm(b.label);
  if (na === nb) continue;
  const near = (Math.min(na.length, nb.length) >= 8 && lev(na, nb) <= 2) || (core(a.label) !== "" && core(a.label) === core(b.label));
  if (!near || differsByDesign(na, nb)) continue;
  const key = [a.id, b.id].sort().join("|");
  if (!ALLOW[key]) fail(`bijna dezelfde naam: ${a.id} "${a.label}" en ${b.id} "${b.label}" (zelfde handeling? anders in ALLOW met de reden)`);
}
for (const key of Object.keys(ALLOW)) {
  const [x, y] = key.split("|");
  if (!named.some((c) => c.id === x) || !named.some((c) => c.id === y)) fail(`ALLOW noemt een commando dat niet bestaat: ${key}`);
}

// 3. Het macOS-menu.
const src = readFileSync(new URL("../src/components/studio/AppMenu.tsx", import.meta.url), "utf8");
const ids = [
  ...[...src.matchAll(/\bc\("(\w+)"/g)].map((m) => `cmd:${m[1]}`),
  ...[...src.matchAll(/\bid: "([\w:-]+)"/g)].map((m) => m[1]),
];
const count = new Map<string, number>();
for (const id of ids) count.set(id, (count.get(id) ?? 0) + 1);
// Items die per keuze herhaald worden (workspaces) bouwt de code met een template, dus die vangt dit niet.
for (const [id, n] of count) if (n > 1) fail(`het macOS-menu heeft ${id} ${n} keer`);
const labelOf = new Map(named.map((c) => [norm(c.label), c.id]));
const coreOf = new Map(named.filter((c) => core(c.label)).map((c) => [core(c.label), c.id]));
for (const m of src.matchAll(/\{ id: "([\w:-]+)", text: (s|M)\.(\w+)(?:\.(\w+))?/g)) {
  const [, id, root, k1, k2] = m;
  const base = (root === "s" ? s : s.appMenu) as unknown as Record<string, unknown>;
  const v = k2 ? (base[k1] as Record<string, unknown> | undefined)?.[k2] : base[k1];
  if (typeof v !== "string") continue;
  if (id.startsWith("cmd:")) continue;
  const cmd = labelOf.get(norm(v)) ?? coreOf.get(core(v));
  if (cmd) fail(`menu-item ${id} heet "${v}", net als commando ${cmd} "${(s.cmds as Record<string, string>)[cmd]}": gebruik dat commando`);
}

console.log(failures ? `\n${failures} FOUT-regels in de namen` : `Namen: ${named.length} commando's, elk een eigen naam; macOS-menu ${count.size} items, geen dubbele.`);
process.exit(failures ? 1 : 0);
