// Scripts (docs/scripting.md), zoals ReaScript maar in JavaScript: een script krijgt een kopie van het project en een paar
// hulpjes, draait in een eigen worker zonder netwerk, en wat het veranderde gaat na een controle als één undo-stap op het
// project. Geen React: scripts/verify-scripting.ts draait dezelfde API-code (API_SRC) in Node.

import type { SongData } from "./song";

export interface UserScript {
  id: string;
  name: string;
  code: string;
  /** Een toets zoals de sneltoetsen hem schrijven ("Mod+Alt+1"). */
  key?: string;
  /** Rechten die de gebruiker dit script gaf (v2): alleen die komen in zijn API. */
  granted?: Perm[];
}

/** Rechten buiten het project (docs/scripting.md, v2). Een script vraagt ze met `// @allow transport, selection`. */
export type Perm = "transport" | "selection";
export const PERMS: Perm[] = ["transport", "selection"];

export interface ScriptContext {
  selection: { tracks: string[]; from: number | null; to: number | null; cursor: number };
  /** Rechten die dit script heeft. */
  perms?: Perm[];
  /** Met `transport`: waar het afspelen staat. */
  transport?: { playing: boolean; position: number; seconds: number; bpm: number; loop: { on: boolean; from: number; to: number } | null };
  /** Met `selection`: ook de gekozen regions en blokken (per spoor de id's). */
  selected?: { regions: Record<string, string[]>; clips: Record<string, string[]> };
}

/** Wat een script na afloop laat doen (in deze volgorde), alleen met het recht ervoor. */
export type ScriptAction =
  | { type: "play" }
  | { type: "stop" }
  | { type: "locate"; bar: number }
  | { type: "loop"; from: number; to: number }
  | { type: "loopOff" }
  | { type: "select"; tracks?: string[]; from?: number | null; to?: number | null; regions?: Record<string, string[]> };

export type ScriptResult = { ok: true; song: SongData; logs: string[]; actions: ScriptAction[] } | { ok: false; error: string; logs: string[] };

/** De rechten die een script bovenaan vraagt (`// @allow transport, selection`); onbekende namen apart. */
export function requestedPerms(code: string): { perms: Perm[]; unknown: string[] } {
  const perms = new Set<Perm>();
  const unknown: string[] = [];
  for (const m of code.matchAll(/^\s*\/\/\s*@allow\s+(.+)$/gm)) {
    for (const w of m[1].split(/[\s,]+/).filter(Boolean)) {
      if ((PERMS as string[]).includes(w)) perms.add(w as Perm);
      else if (!unknown.includes(w)) unknown.push(w);
    }
  }
  return { perms: PERMS.filter((p) => perms.has(p)), unknown };
}

/** Rechten die het script vraagt maar nog niet kreeg. */
export const missingPerms = (s: UserScript, code = s.code) => requestedPerms(code).perms.filter((p) => !s.granted?.includes(p));

/** De handelingen die een script teruggaf, gecontroleerd: alleen bekende soorten met getallen, en alleen met het recht. */
export function cleanActions(raw: unknown, perms: readonly Perm[]): ScriptAction[] {
  if (!Array.isArray(raw)) return [];
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const out: ScriptAction[] = [];
  for (const a of raw.slice(0, 100)) {
    if (!a || typeof a !== "object") continue;
    const t = (a as { type?: unknown }).type;
    if (perms.includes("transport")) {
      if (t === "play" || t === "stop" || t === "loopOff") out.push({ type: t });
      if (t === "locate" && num((a as { bar?: unknown }).bar) !== null) out.push({ type: "locate", bar: Math.max(0, num((a as { bar: number }).bar)!) });
      if (t === "loop") {
        const f = num((a as { from?: unknown }).from), to = num((a as { to?: unknown }).to);
        if (f !== null && to !== null && to > f && f >= 0) out.push({ type: "loop", from: f, to });
      }
    }
    if (perms.includes("selection") && t === "select") {
      const x = a as { tracks?: unknown; from?: unknown; to?: unknown; regions?: unknown };
      const tracks = Array.isArray(x.tracks) ? x.tracks.filter((s): s is string => typeof s === "string") : undefined;
      const f = x.from === null ? null : num(x.from), to = x.to === null ? null : num(x.to);
      const regions = x.regions && typeof x.regions === "object" && !Array.isArray(x.regions)
        ? Object.fromEntries(Object.entries(x.regions as Record<string, unknown>).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, (v as unknown[]).filter((s): s is string => typeof s === "string")]))
        : undefined;
      out.push({ type: "select", ...(tracks ? { tracks } : {}), ...(x.from !== undefined ? { from: f } : {}), ...(x.to !== undefined ? { to } : {}), ...(regions ? { regions } : {}) });
    }
  }
  return out;
}

/** Zo lang mag een script duren. */
export const SCRIPT_MS = 5000;
/** Zo groot mag een project na een script zijn (als JSON). */
export const MAX_BYTES = 50_000_000;

/** Wat een worker niet meer heeft als het script begint. */
export const BLOCKED = ["fetch", "XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "importScripts", "Worker", "SharedWorker", "indexedDB", "caches", "BroadcastChannel", "navigator", "location"];

/**
 * De API van een script, als tekst: zo draait precies dezelfde code in de worker en in Node (verify-scripting.ts).
 * Gewoon JavaScript, geen imports.
 */
export const API_SRC = String.raw`
function freeze(o) {
  if (o && typeof o === "object") { Object.values(o).forEach(freeze); Object.freeze(o); }
  return o;
}
function makeApi(project, ctx, actions) {
  var uid = function () {
    return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "s" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  };
  var tracks = function () { return (project.tracks = project.tracks || []); };
  var api = {
    tracks: tracks,
    track: function (q) { return tracks().find(function (t) { return t.id === q || t.name === q; }) || null; },
    addTrack: function (name, opts) {
      var t = Object.assign({ id: uid(), name: String(name == null ? "Track" : name), channel: 0, armed: false }, opts || {});
      tracks().push(t);
      return t;
    },
    removeTrack: function (id) { project.tracks = tracks().filter(function (t) { return t.id !== id; }); },
    regions: function (id) { project.regions = project.regions || {}; return (project.regions[id] = project.regions[id] || []); },
    midiClips: function (id) { project.midiClips = project.midiClips || {}; return (project.midiClips[id] = project.midiClips[id] || []); },
    selection: freeze(JSON.parse(JSON.stringify(Object.assign({}, (ctx && ctx.selection) || {}, perm("selection") && ctx.selected ? ctx.selected : {})))),
    uid: uid,
  };
  function perm(p) { return !!(ctx && ctx.perms && ctx.perms.indexOf(p) >= 0); }
  // Rechten (v2): alleen wat het script mocht komt in zijn API. Handelingen gebeuren na afloop, in volgorde.
  if (perm("transport")) {
    api.transport = freeze(JSON.parse(JSON.stringify(ctx.transport || null)));
    api.play = function () { actions.push({ type: "play" }); };
    api.stop = function () { actions.push({ type: "stop" }); };
    api.locate = function (bar) { actions.push({ type: "locate", bar: Number(bar) }); };
    api.setLoop = function (from, to) { actions.push(to === undefined && from === null ? { type: "loopOff" } : { type: "loop", from: Number(from), to: Number(to) }); };
  }
  if (perm("selection")) {
    api.select = function (s) { actions.push(Object.assign({ type: "select" }, s || {})); };
  }
  return api;
}
function runUser(code, project, ctx) {
  var logs = [];
  var actions = [];
  var log = function () {
    if (logs.length >= 200) return;
    logs.push(Array.prototype.map.call(arguments, function (x) { return typeof x === "string" ? x : JSON.stringify(x); }).join(" "));
  };
  return Promise.resolve()
    .then(function () { return new Function("project", "ohmydaw", "log", '"use strict";\n' + code)(project, makeApi(project, ctx, actions), log); })
    .then(function () { return { ok: true, project: project, logs: logs, actions: actions }; }, function (e) { return { ok: false, error: String((e && e.message) || e), logs: logs }; });
}
`;

/** Code die van elders iets laadt, weigeren we meteen (een dynamische import gaat buiten de worker om). */
export function refused(code: string): string | null {
  return /\bimport\s*\(|\bimport\s+[\w{*]/.test(code) ? "import" : null;
}

/** Klopt wat het script teruggaf nog als project? Geeft een schone kopie (via JSON) of een fout. */
export function checkResult(before: SongData, after: unknown): { ok: true; song: SongData } | { ok: false; error: string } {
  if (!after || typeof after !== "object" || Array.isArray(after)) return { ok: false, error: "The script did not leave a project" };
  let text: string;
  try {
    text = JSON.stringify(after);
  } catch {
    return { ok: false, error: "The project can no longer be saved (a loop in the data?)" };
  }
  if (text.length > MAX_BYTES) return { ok: false, error: "The project became too large" };
  const song = JSON.parse(text) as SongData;
  if (!Array.isArray(song.tracks)) return { ok: false, error: "tracks must be a list" };
  const ids = new Set<string>();
  for (const t of song.tracks) {
    if (!t || typeof t !== "object" || typeof t.id !== "string" || !t.id) return { ok: false, error: "Every track needs an id" };
    if (ids.has(t.id)) return { ok: false, error: `Two tracks with the id ${t.id}` };
    ids.add(t.id);
    if (typeof t.name !== "string") return { ok: false, error: `Track ${t.id} needs a name` };
  }
  if (!Array.isArray(song.sections) || song.sections.some((s) => !s || !Array.isArray(s.bars))) return { ok: false, error: "sections must be a list with bars" };
  if ((before.bpm !== undefined || song.bpm !== undefined) && (typeof song.bpm !== "number" || !Number.isFinite(song.bpm) || song.bpm < 1 || song.bpm > 999)) return { ok: false, error: "bpm must be a number from 1 to 999" };
  if (before.key && (!song.key || typeof song.key !== "object")) return { ok: false, error: "The key is missing" };
  for (const field of ["regions", "midiClips", "drumClips"] as const) {
    const v = song[field];
    if (v === undefined) continue;
    if (!v || typeof v !== "object" || Array.isArray(v) || Object.values(v).some((l) => !Array.isArray(l))) return { ok: false, error: `${field} must hold a list per track` };
  }
  return { ok: true, song };
}

/** Het script hier uitvoeren (alleen voor verify-scripting.ts: geen sandbox). */
export async function runScriptHere(code: string, song: SongData, ctx: ScriptContext): Promise<ScriptResult> {
  if (refused(code)) return { ok: false, error: "Scripts cannot load code from elsewhere", logs: [] };
  const copy = JSON.parse(JSON.stringify(song)) as SongData;
  const runUser = new Function(`${API_SRC}; return runUser;`)() as (c: string, p: SongData, x: ScriptContext) => Promise<{ ok: boolean; project?: unknown; error?: string; logs: string[]; actions?: unknown }>;
  const r = await runUser(code, copy, ctx);
  if (!r.ok) return { ok: false, error: r.error ?? "Error", logs: r.logs };
  const c = checkResult(song, r.project);
  return c.ok ? { ok: true, song: c.song, logs: r.logs, actions: cleanActions(r.actions, ctx.perms ?? []) } : { ok: false, error: c.error, logs: r.logs };
}

/** De code van de worker: eerst alles weg waarmee het script naar buiten kan, dan de API. */
export function workerSource(): string {
  return `"use strict";
(function () {
  var names = ${JSON.stringify(BLOCKED)};
  for (var i = 0; i < names.length; i++) {
    var o = self;
    while (o) { try { delete o[names[i]]; } catch (e) {} o = Object.getPrototypeOf(o); }
    try { Object.defineProperty(self, names[i], { value: undefined, writable: false, configurable: false }); } catch (e) {}
  }
})();
${API_SRC}
var post = self.postMessage.bind(self);
var done = false;
self.onmessage = function (e) {
  if (done) return;
  done = true;
  runUser(e.data.code, e.data.project, e.data.ctx).then(function (r) { post(r); });
};
`;
}

/** Een script uitvoeren in een eigen worker zonder netwerk, met een tijdslimiet. Raakt het project zelf niet. */
export function runScript(code: string, song: SongData, ctx: ScriptContext, ms = SCRIPT_MS): Promise<ScriptResult> {
  if (refused(code)) return Promise.resolve({ ok: false, error: "Scripts cannot load code from elsewhere", logs: [] });
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([workerSource()], { type: "text/javascript" }));
    const w = new Worker(url);
    const end = (r: ScriptResult) => {
      clearTimeout(timer);
      w.terminate();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => end({ ok: false, error: `The script took longer than ${ms / 1000} s and was stopped`, logs: [] }), ms);
    w.onerror = (e) => {
      e.preventDefault();
      end({ ok: false, error: e.message || "Error", logs: [] });
    };
    w.onmessage = (e: MessageEvent<{ ok: boolean; project?: unknown; error?: string; logs?: string[]; actions?: unknown }>) => {
      const r = e.data;
      const logs = Array.isArray(r?.logs) ? r.logs.slice(0, 200).map(String) : [];
      if (!r?.ok) return end({ ok: false, error: String(r?.error ?? "Error"), logs });
      const c = checkResult(song, r.project);
      end(c.ok ? { ok: true, song: c.song, logs, actions: cleanActions(r.actions, ctx.perms ?? []) } : { ok: false, error: c.error, logs });
    };
    w.postMessage({ code, project: song, ctx });
  });
}

// Voorbeelden: staan in een nieuwe lijst, en zijn daarna gewone scripts (aanpassen, weggooien).
export const EXAMPLES: UserScript[] = [
  {
    id: "ex-number",
    name: "Number the tracks",
    code: `// "Guitar" becomes "1 Guitar", "2 Bass" ... (running it again renumbers)
ohmydaw.tracks().forEach((t, i) => {
  t.name = (i + 1) + " " + t.name.replace(/^\\d+ /, "");
});`,
  },
  {
    id: "ex-colors",
    name: "Color tracks by name",
    code: `const colors = { vox: "#e5484d", voc: "#e5484d", gtr: "#46a758", guit: "#46a758", bass: "#3e63dd", drum: "#f5d90a", key: "#8e4ec6", pad: "#8e4ec6" };
for (const t of ohmydaw.tracks()) {
  const hit = Object.keys(colors).find((k) => t.name.toLowerCase().includes(k));
  if (hit) t.color = colors[hit];
}`,
  },
  {
    id: "ex-short",
    name: "Mute short regions",
    code: `// Regions shorter than 0.2 s on the selected tracks (or all tracks)
const ids = ohmydaw.selection.tracks.length ? ohmydaw.selection.tracks : ohmydaw.tracks().map((t) => t.id);
let n = 0;
for (const id of ids) for (const r of ohmydaw.regions(id)) if (r.length < 0.2 && !r.mute) { r.mute = true; n++; }
log("Muted", n, "regions");`,
  },
  {
    id: "ex-loop",
    name: "Loop the selected region",
    code: `// @allow transport, selection
// Loops the first selected region (whole bars) and plays it.
const sel = ohmydaw.selection.regions || {};
const track = Object.keys(sel)[0];
const r = track && ohmydaw.regions(track).find((x) => x.id === sel[track][0]);
if (!r) { log("Select a region first"); }
else {
  const from = Math.floor(r.start);
  ohmydaw.setLoop(from, from + Math.max(1, Math.ceil(r.length * ohmydaw.transport.bpm / 240)));
  ohmydaw.locate(from);
  ohmydaw.play();
}`,
  },
  {
    id: "ex-octave",
    name: "MIDI up an octave",
    code: `// Every note in the MIDI clips of the selected tracks, one octave up
for (const id of ohmydaw.selection.tracks) {
  for (const c of ohmydaw.midiClips(id)) for (const n of c.notes) n.pitch = Math.min(127, n.pitch + 12);
}`,
  },
];

// Opslag per computer, zoals de muis en de sneltoetsen.
const STORE = "ohmydaw-scripts";
const listeners = new Set<() => void>();
let cache: UserScript[] | null = null;

export function cleanScripts(v: unknown): UserScript[] {
  if (!Array.isArray(v)) return EXAMPLES.map((x) => ({ ...x }));
  return v
    .filter((x): x is UserScript => !!x && typeof x === "object" && typeof x.id === "string" && typeof x.name === "string" && typeof x.code === "string")
    .map((x) => {
      const granted = Array.isArray(x.granted) ? PERMS.filter((p) => (x.granted as unknown[]).includes(p)) : [];
      return { id: x.id, name: x.name, code: x.code, ...(typeof x.key === "string" && x.key ? { key: x.key } : {}), ...(granted.length ? { granted } : {}) };
    });
}

export function userScripts(): UserScript[] {
  if (cache) return cache;
  let raw: unknown;
  try {
    const s = typeof localStorage !== "undefined" ? localStorage.getItem(STORE) : null;
    raw = s === null ? undefined : JSON.parse(s);
  } catch {
    raw = undefined;
  }
  cache = cleanScripts(raw);
  return cache;
}
export function setUserScripts(list: UserScript[]) {
  cache = cleanScripts(list);
  try {
    localStorage.setItem(STORE, JSON.stringify(cache));
  } catch {
    // vol of geen opslag: blijft voor deze sessie
  }
  listeners.forEach((f) => f());
}
export function onUserScripts(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
/** Een toets aan een script geven; een ander script met die toets raakt hem kwijt. Null haalt hem weg. */
export function withKey(list: UserScript[], id: string, key: string | null): UserScript[] {
  return list.map((s) => {
    if (s.id === id) {
      const { key: _old, ...rest } = s;
      return key ? { ...rest, key } : rest;
    }
    if (key && s.key === key) {
      const { key: _gone, ...rest } = s;
      return rest;
    }
    return s;
  });
}

// Het Edit-venster meldt zich als de plek waar een script op het project draait.
type Host = (s: UserScript) => void;
let host: Host | null = null;
const hostListeners = new Set<() => void>();
export function setScriptHost(h: Host | null) {
  host = h;
  hostListeners.forEach((f) => f());
}
export const scriptHost = () => host;
export function onScriptHost(f: () => void) {
  hostListeners.add(f);
  return () => void hostListeners.delete(f);
}
