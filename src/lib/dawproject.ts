// DAWproject (github.com/bitwig/dawproject, MIT, schema 1.0): het open formaat van Bitwig, dat ook
// Cubase en Studio One kennen. Een `.dawproject` is een zip met `project.xml`, `metadata.xml`, het
// geluid en de toestand van plug-ins. Hier alleen het rekenwerk, zonder React en zonder browser, zodat
// `scripts/verify-dawproject.ts` de rondgang kan narekenen. Lezen en schrijven van bestanden doet
// `dawprojectIO.ts`. Wat wel en niet meegaat: docs/dawproject.md.

import { notesToText, textToNotes } from "./notes";
import { unzipSync } from "fflate";
import type { Take } from "@/db/schema";
import { bars as emptyBars, tracksOf, type SongData, type TrackSpec } from "./song";
import { timeMap, type MeterPoint, type TempoPoint } from "./tempoMap";
import { plainTime, regionTime, regionEnd, type Region } from "./regions";
import { EFFECTS, type Effect, type EffectType, type PluginRef } from "./effects";
import { EQ_BANDS, EQ_TYPES, eqBands } from "./eq";
import { isAux } from "./sends";
import type { Send } from "./sends";
import type { AutoPoint, Automation } from "./automation";
import { instrumentOf, SYNTH_PRESETS, type Instrument, type MidiClip, type Note, type SynthPreset } from "./midi";
import { drumNotes, type DrumKit } from "./drums";
import { zipStore } from "./zip";
import { cleanMarkers, markerColor, sortMarkers, type Marker } from "./markers";

export const DAWPROJECT_VERSION = "1.0";
const VENDOR = "OhMyDAW";

// ------------------------------------------------------------------ XML

export interface El {
  tag: string;
  a: Record<string, string>;
  c: El[];
}

const ENT: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const unesc = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m),
  );
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Een kleine XML-lezer: elementen en attributen; tekst, commentaar en DOCTYPE vallen weg. */
export function parseXml(src: string): El {
  const root: El = { tag: "#root", a: {}, c: [] };
  const stack: El[] = [root];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt < 0) break;
    if (src.startsWith("<!--", lt)) {
      i = src.indexOf("-->", lt + 4);
      i = i < 0 ? n : i + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      i = src.indexOf("]]>", lt);
      i = i < 0 ? n : i + 3;
      continue;
    }
    if (src[lt + 1] === "?" || src[lt + 1] === "!") {
      i = src.indexOf(">", lt);
      i = i < 0 ? n : i + 1;
      continue;
    }
    if (src[lt + 1] === "/") {
      const gt = src.indexOf(">", lt);
      if (stack.length > 1) stack.pop();
      i = gt < 0 ? n : gt + 1;
      continue;
    }
    // Een begintag: naam, dan attributen tot > (aanhalingstekens kunnen een > bevatten).
    let j = lt + 1;
    while (j < n && !/[\s/>]/.test(src[j])) j++;
    const el: El = { tag: src.slice(lt + 1, j), a: {}, c: [] };
    let self = false;
    for (;;) {
      while (j < n && /\s/.test(src[j])) j++;
      if (j >= n) break;
      if (src[j] === ">") {
        j++;
        break;
      }
      if (src[j] === "/") {
        self = true;
        j++;
        continue;
      }
      let k = j;
      while (k < n && !/[\s=/>]/.test(src[k])) k++;
      const name = src.slice(j, k);
      while (k < n && /\s/.test(src[k])) k++;
      if (src[k] === "=") {
        k++;
        while (k < n && /\s/.test(src[k])) k++;
        const q = src[k];
        const end = src.indexOf(q, k + 1);
        el.a[name] = unesc(src.slice(k + 1, end < 0 ? n : end));
        j = end < 0 ? n : end + 1;
      } else {
        el.a[name] = "";
        j = k;
      }
    }
    stack[stack.length - 1].c.push(el);
    if (!self) stack.push(el);
    i = j;
  }
  return root.c[0] ?? root;
}

type Attrs = Record<string, string | number | boolean | null | undefined>;
const num = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 1e9) / 1e9) : v > 0 ? "inf" : "-inf");

/** Een element als tekst; attributen met null of undefined vallen weg. */
function x(tag: string, attrs: Attrs, kids: (string | null | false | undefined)[] = []): string {
  const at = Object.entries(attrs)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => ` ${k}="${esc(typeof v === "number" ? num(v) : String(v))}"`)
    .join("");
  const inner = kids.filter(Boolean).join("");
  return inner ? `<${tag}${at}>${inner}</${tag}>` : `<${tag}${at}/>`;
}

const kids = (e: El | undefined, tag?: string) => (e ? (tag ? e.c.filter((c) => c.tag === tag) : e.c) : []);
const kid = (e: El | undefined, tag: string) => e?.c.find((c) => c.tag === tag);
const f = (v: string | undefined, d = NaN) => {
  if (v === undefined || v === "") return d;
  if (v === "inf") return Infinity;
  if (v === "-inf") return -Infinity;
  const r = parseFloat(v);
  return Number.isFinite(r) ? r : d;
};

// ------------------------------------------------------------------ eenheden

const dbToLin = (db: number) => (db <= -150 ? 0 : Math.pow(10, db / 20));
const linToDb = (v: number) => (v <= 0 ? -150 : 20 * Math.log10(v));
/** Een id in XML moet met een letter beginnen; een uuid kan met een cijfer beginnen. */
const xid = (p: string, s: string) => `${p}${s.replace(/[^A-Za-z0-9_.-]/g, "_")}`;

const UNIT_OF: Record<string, string> = { dB: "decibel", Hz: "hertz", "%": "percent", s: "seconds", ms: "linear", ":1": "linear" };

/** Een volume- of panparameter lezen in de eenheid die erbij staat. */
function readVolume(p: El | undefined): number | undefined {
  if (!p || p.a.value === undefined) return undefined;
  const v = f(p.a.value);
  if (!Number.isFinite(v)) return undefined;
  return p.a.unit === "decibel" ? v : linToDb(v);
}
function readPan(p: El | undefined): number | undefined {
  if (!p || p.a.value === undefined) return undefined;
  const v = f(p.a.value);
  if (!Number.isFinite(v)) return undefined;
  if (p.a.unit === "normalized" || (f(p.a.min, 0) >= 0 && f(p.a.max, 1) <= 1)) return Math.max(-1, Math.min(1, v * 2 - 1));
  return Math.max(-1, Math.min(1, v));
}

// ------------------------------------------------------------------ toestand van plug-ins

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function bytesToB64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Onze VST3-toestand ("OMV3", component, controller) als .vstpreset (Steinberg: kop, data, lijst). */
export function omv3ToVstpreset(state: Uint8Array, classId: string): Uint8Array | null {
  if (state.length < 8 || String.fromCharCode(...state.subarray(0, 4)) !== "OMV3") return null;
  const dv = new DataView(state.buffer, state.byteOffset, state.byteLength);
  const na = dv.getUint32(4, true);
  const comp = state.subarray(8, 8 + na);
  const rest = state.subarray(8 + na);
  const cont = rest.length >= 4 ? rest.subarray(4, 4 + new DataView(rest.buffer, rest.byteOffset).getUint32(0, true)) : new Uint8Array();
  const head = 48;
  const listAt = head + comp.length + cont.length;
  const entries = cont.length ? 2 : 1;
  const out = new Uint8Array(listAt + 8 + entries * 20);
  const ov = new DataView(out.buffer);
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  ascii(0, "VST3");
  ov.setInt32(4, 1, true);
  ascii(8, classId.toUpperCase().padEnd(32, "0").slice(0, 32));
  ov.setBigInt64(40, BigInt(listAt), true);
  out.set(comp, head);
  out.set(cont, head + comp.length);
  ascii(listAt, "List");
  ov.setInt32(listAt + 4, entries, true);
  const entry = (k: number, id: string, off: number, size: number) => {
    const at = listAt + 8 + k * 20;
    ascii(at, id);
    ov.setBigInt64(at + 4, BigInt(off), true);
    ov.setBigInt64(at + 12, BigInt(size), true);
  };
  entry(0, "Comp", head, comp.length);
  if (cont.length) entry(1, "Cont", head + comp.length, cont.length);
  return out;
}

/** Een .vstpreset terug naar onze toestand ("OMV3"). Null als het geen vstpreset is. */
export function vstpresetToOmv3(b: Uint8Array): Uint8Array | null {
  if (b.length < 48 || String.fromCharCode(...b.subarray(0, 4)) !== "VST3") return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const listAt = Number(dv.getBigInt64(40, true));
  let comp: Uint8Array = new Uint8Array();
  let cont: Uint8Array = new Uint8Array();
  if (listAt + 8 <= b.length && String.fromCharCode(...b.subarray(listAt, listAt + 4)) === "List") {
    const count = dv.getInt32(listAt + 4, true);
    for (let k = 0; k < count; k++) {
      const at = listAt + 8 + k * 20;
      if (at + 20 > b.length) break;
      const id = String.fromCharCode(...b.subarray(at, at + 4));
      const off = Number(dv.getBigInt64(at + 4, true));
      const size = Number(dv.getBigInt64(at + 12, true));
      const part = b.subarray(off, off + size);
      if (id === "Comp") comp = part;
      if (id === "Cont") cont = part;
    }
  } else comp = b.subarray(48, listAt > 48 ? listAt : b.length);
  const out = new Uint8Array(12 + comp.length + cont.length);
  const ov = new DataView(out.buffer);
  out.set([79, 77, 86, 51]);
  ov.setUint32(4, comp.length, true);
  out.set(comp, 8);
  ov.setUint32(8 + comp.length, cont.length, true);
  out.set(cont, 12 + comp.length);
  return out;
}

/** De klasse-id uit de kop van een .vstpreset. */
export const vstpresetClass = (b: Uint8Array) => (b.length >= 40 ? String.fromCharCode(...b.subarray(8, 40)) : "");

// ------------------------------------------------------------------ wav

/** Kanalen, samplerate en lengte uit een wav-kop (ook WAVE_FORMAT_EXTENSIBLE en float). */
export function wavInfo(b: Uint8Array): { channels: number; sampleRate: number; seconds: number } | null {
  if (b.length < 12) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
  if ((tag(0) !== "RIFF" && tag(0) !== "RF64") || tag(8) !== "WAVE") return null;
  let at = 12;
  let ch = 0;
  let sr = 0;
  let align = 0;
  while (at + 8 <= b.length) {
    const id = tag(at);
    let size = dv.getUint32(at + 4, true);
    if (id === "fmt ") {
      ch = dv.getUint16(at + 10, true);
      sr = dv.getUint32(at + 12, true);
      align = dv.getUint16(at + 20, true);
    } else if (id === "data") {
      if (size === 0xffffffff || at + 8 + size > b.length) size = b.length - at - 8;
      return ch && sr && align ? { channels: ch, sampleRate: sr, seconds: size / align / sr } : null;
    }
    at += 8 + size + (size & 1);
  }
  return null;
}

const MIME_OF: Record<string, string> = { wav: "audio/wav", wave: "audio/wav", aif: "audio/aiff", aiff: "audio/aiff", flac: "audio/flac", mp3: "audio/mpeg", ogg: "audio/ogg", m4a: "audio/mp4", webm: "audio/webm" };
export const audioMime = (ext: string) => MIME_OF[ext.toLowerCase()] ?? "application/octet-stream";
const EXT_OF: Record<string, string> = { "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/aiff": "aif", "audio/flac": "flac", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/webm": "webm" };

// ------------------------------------------------------------------ export

export interface ExportAudio {
  bytes: Uint8Array;
  /** Mime of extensie van het bestand. */
  mime: string;
}

export interface ExportInput {
  title: string;
  data: SongData;
  takes: readonly Take[];
  /** Het geluid per take (al ingelezen); ontbreekt het, dan staat de take als ontbrekend in de notities. */
  audio: ReadonlyMap<string, ExportAudio>;
  appVersion: string;
}

export interface ExportResult {
  bytes: Uint8Array;
  /** Wat niet (of niet helemaal) meeging, in korte regels. */
  notes: string[];
}

type FxKind = "Equalizer" | "Compressor" | "NoiseGate" | "Limiter" | "Device";
/** Onze bandsoorten (eq.ts) als het `type` van een DAWproject-band. */
const DAW_BAND: Record<(typeof EQ_TYPES)[number], string> = { bell: "bell", lowShelf: "lowShelf", highShelf: "highShelf", lowCut: "highPass", highCut: "lowPass", notch: "notch" };
const FX_ELEMENT: Partial<Record<EffectType, FxKind>> = { eq: "Equalizer", comp: "Compressor", gate: "NoiseGate", limiter: "Limiter" };
const FX_NAME: Record<string, string> = { eq: "EQ", comp: "Compressor", reverb: "Reverb", delay: "Delay", limiter: "Limiter", deesser: "De-esser", gate: "Gate", denoise: "Noise reduction" };
const PLUGIN_ELEMENT: Record<string, string> = { clap: "ClapPlugin", vst3: "Vst3Plugin", au: "AuPlugin" };
const STATE_EXT: Record<string, string> = { clap: "clap-preset", vst3: "vstpreset", au: "aupreset" };

const real = (tag: string, id: string | null, unit: string, value: number, extra: Attrs = {}) => x(tag, { ...extra, id, unit, value });

export function writeDawproject(inp: ExportInput): ExportResult {
  const { data } = inp;
  const notes = new Set<string>();
  const files: { name: string; data: Uint8Array }[] = [];
  const enc = new TextEncoder();
  const map = timeMap(data);
  const rt = regionTime(data, inp.takes);
  const tracks = tracksOf(data);
  const known = new Set(tracks.map((t) => t.id));
  const mute = data.studio?.mute ?? {};
  const solo = data.studio?.solo ?? {};
  const q = (bar: number) => map.qAt(bar);

  // Geluid: één bestand per take die ergens gebruikt wordt.
  const audioPath = new Map<string, { path: string; channels: number; sampleRate: number; seconds: number }>();
  const used = new Set(Object.values(data.regions ?? {}).flatMap((rs) => rs.map((r) => r.takeId)));
  const names = new Set<string>();
  for (const t of inp.takes) {
    if (!used.has(t.id)) continue;
    const a = inp.audio.get(t.id);
    if (!a) {
      notes.add(`Missing audio: ${data.clipNames?.[t.id] ?? t.name}`);
      continue;
    }
    const ext = EXT_OF[a.mime] ?? (/^[a-z0-9]{2,5}$/.test(a.mime) ? a.mime : "wav");
    const base = (data.clipNames?.[t.id] ?? t.name ?? "take").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60) || "take";
    let name = `${base}.${ext}`;
    for (let k = 2; names.has(name.toLowerCase()); k++) name = `${base} ${k}.${ext}`;
    names.add(name.toLowerCase());
    const info = wavInfo(a.bytes) ?? { channels: 2, sampleRate: data.sampleRate ?? 48000, seconds: t.durationMs / 1000 };
    const path = `audio/${name}`;
    files.push({ name: path, data: a.bytes });
    audioPath.set(t.id, { path, ...info });
  }

  /** Waar automation heen wijst: sleutel van onze lijn naar het id van de parameter en een omzetting. */
  const autoTarget = (owner: string, key: string, effects: Effect[]): { id: string; unit: string; conv: (v: number) => number } | null => {
    if (key === "volume") return { id: xid("vol-", owner), unit: "linear", conv: dbToLin };
    if (key === "pan") return { id: xid("pan-", owner), unit: "normalized", conv: (v) => (v + 1) / 2 };
    if (key.startsWith("send:")) return { id: xid("sv-", key.slice(5)), unit: "linear", conv: dbToLin };
    if (key.startsWith("fx:")) {
      const [, eid, p] = key.split(":");
      const e = effects.find((x) => x.id === eid);
      const spec = e && e.type !== "plugin" ? EFFECTS[e.type].find((s) => s.key === p) : null;
      if (!spec) return null;
      return { id: xid("p-", `${eid}-${p}`), unit: UNIT_OF[spec.unit ?? ""] ?? "linear", conv: (v) => v };
    }
    return null;
  };

  const device = (e: Effect, role: "audioFX" | "instrument"): string | null => {
    const enabled = x("Enabled", { id: xid("en-", e.id), name: "On/Off", value: !e.bypass });
    if (e.type === "plugin") {
      const p = e.plugin;
      if (!p || !PLUGIN_ELEMENT[p.format]) {
        notes.add(`Plug-in skipped: ${p?.name ?? "?"}`);
        return null;
      }
      let state: Uint8Array | null = e.state ? b64ToBytes(e.state) : null;
      if (state && p.format === "vst3") state = omv3ToVstpreset(state, p.id);
      const path = state ? `plugins/${xid("", e.id)}.${STATE_EXT[p.format]}` : null;
      if (state && path) files.push({ name: path, data: state });
      if (e.sidechain) notes.add(`Sidechain not kept: ${p.name}`);
      return x(PLUGIN_ELEMENT[p.format], { id: xid("dev-", e.id), name: p.name, deviceID: p.id, deviceName: p.name, deviceRole: role, deviceVendor: p.vendor || null, loaded: true, pluginVersion: p.version ?? null }, [
        enabled,
        path && x("State", { path }),
      ]);
    }
    const specs = EFFECTS[e.type] ?? [];
    const val = (k: string) => e.params[k] ?? specs.find((s) => s.key === k)?.def ?? 0;
    const plist = specs.map((s) =>
      x("RealParameter", { id: xid("p-", `${e.id}-${s.key}`), name: s.key, parameterID: null, unit: UNIT_OF[s.unit ?? ""] ?? "linear", min: s.min, max: s.max, value: val(s.key) }),
    );
    // De hele insert (ook sidechain en ruisprofiel) als json: zo komt hij bij ons precies terug.
    const statePath = `plugins/${xid("", e.id)}.ohmydaw.json`;
    files.push({ name: statePath, data: enc.encode(JSON.stringify(e)) });
    const kind = FX_ELEMENT[e.type] ?? "Device";
    const comment = `${VENDOR} ${FX_NAME[e.type] ?? e.type}: ${specs.map((s) => `${s.key} ${val(s.key)}${s.unit ?? ""}`).join(", ")}`;
    const generic: string[] = [];
    if (e.type === "comp") {
      generic.push(
        real("Attack", null, "seconds", val("attack") / 1000),
        x("AutoMakeup", { value: false }),
        real("OutputGain", null, "decibel", val("makeup")),
        real("Ratio", null, "linear", val("ratio")),
        real("Release", null, "seconds", val("release") / 1000),
        real("Threshold", null, "decibel", val("threshold")),
      );
    } else if (e.type === "gate") {
      generic.push(
        real("Attack", null, "seconds", val("attack") / 1000),
        real("Range", null, "decibel", -val("range")),
        real("Ratio", null, "linear", val("ratio")),
        real("Release", null, "seconds", val("release") / 1000),
        real("Threshold", null, "decibel", val("threshold")),
      );
    } else if (e.type === "limiter") {
      generic.push(real("InputGain", null, "decibel", val("gain")), real("Threshold", null, "decibel", val("ceiling")));
    } else if (e.type === "eq") {
      // Elke band die aan staat; een cut met zijn orde (12 dB per octaaf is orde 2).
      for (const b of eqBands(e.params)) {
        if (!b.on) continue;
        const cut = b.type === "lowCut" || b.type === "highCut";
        const gain = b.type === "bell" || b.type === "lowShelf" || b.type === "highShelf";
        generic.push(x("Band", { type: DAW_BAND[b.type], ...(cut ? { order: String(b.slope / 6) } : {}) }, [real("Freq", null, "hertz", b.freq), gain && real("Gain", null, "decibel", b.gain), real("Q", null, "linear", b.q)]));
      }
      if (val("out") !== 0) generic.push(real("OutputGain", null, "decibel", val("out")));
    } else notes.add(`${FX_NAME[e.type] ?? e.type} kept as a note for other DAWs`);
    return x(kind, { id: xid("dev-", e.id), name: FX_NAME[e.type] ?? e.type, comment, deviceID: `ohmydaw.${e.type}`, deviceName: FX_NAME[e.type] ?? e.type, deviceRole: role, deviceVendor: VENDOR, loaded: true }, [
      x("Parameters", {}, plist),
      enabled,
      x("State", { path: statePath }),
      ...generic,
    ]);
  };

  const instrumentDevice = (tr: TrackSpec): string | null => {
    const inst = instrumentOf(tr, data);
    if (!inst) return null;
    if (inst.type === "plugin") {
      return device({ id: `inst-${tr.id}`, type: "plugin", params: {}, plugin: { ...inst.plugin, vendor: inst.plugin.vendor ?? "" }, state: inst.state }, "instrument");
    }
    if (inst.type === "synth") {
      return x("Device", { id: xid("inst-", tr.id), name: `${VENDOR} ${inst.preset}`, comment: `${VENDOR} synth, preset ${inst.preset}`, deviceID: `ohmydaw.synth.${inst.preset}`, deviceName: `${VENDOR} Synth`, deviceRole: "instrument", deviceVendor: VENDOR, loaded: true });
    }
    if (inst.type === "drums") {
      const path = `plugins/${xid("kit-", tr.id)}.ohmydaw.json`;
      files.push({ name: path, data: enc.encode(JSON.stringify(tr.drums ?? null)) });
      if (data.drumClips?.[tr.id]?.length) notes.add(`Drum patterns exported as MIDI notes: ${tr.name}`);
      return x("Device", { id: xid("inst-", tr.id), name: `${VENDOR} Drums`, comment: `${VENDOR} drum kit (GM notes)`, deviceID: "ohmydaw.drums", deviceName: `${VENDOR} Drums`, deviceRole: "instrument", deviceVendor: VENDOR, loaded: true }, [x("State", { path })]);
    }
    notes.add(`External MIDI instrument not kept: ${tr.name}`);
    return null;
  };

  const sendXml = (s: Send) =>
    known.has(s.to)
      ? x("Send", { id: xid("snd-", s.id), name: "Send", destination: xid("ch-", s.to), type: s.pre ? "pre" : "post" }, [
          x("Enable", { id: xid("se-", s.id), name: "Enable", value: !s.off }),
          real("Pan", xid("sp-", s.id), "normalized", ((s.pan ?? 0) + 1) / 2, { name: "Pan", min: 0, max: 1 }),
          real("Volume", xid("sv-", s.id), "linear", dbToLin(s.db ?? 0), { name: "Volume", min: 0, max: 2 }),
        ])
      : null;

  const groups = new Set(tracks.filter((t) => t.kind === "group").map((t) => t.id));
  const channel = (opts: { id: string; name: string; role: string; dest: string | null; devices: string[]; volumeDb: number; pan: number; muted: boolean; soloed: boolean; sends: string[]; channels: number }) =>
    x("Channel", { id: xid("ch-", opts.id), name: opts.name, audioChannels: opts.channels, destination: opts.dest, role: opts.role, solo: opts.soloed }, [
      opts.devices.length ? x("Devices", {}, opts.devices) : null,
      x("Mute", { id: xid("mute-", opts.id), name: "Mute", value: opts.muted }),
      real("Pan", xid("pan-", opts.id), "normalized", (opts.pan + 1) / 2, { name: "Pan", min: 0, max: 1 }),
      opts.sends.length ? x("Sends", {}, opts.sends) : null,
      real("Volume", xid("vol-", opts.id), "linear", dbToLin(opts.volumeDb), { name: "Volume", min: 0, max: 2 }),
    ]);

  const hasNotes = (tr: TrackSpec) => !!data.midiClips?.[tr.id]?.length || !!data.drumClips?.[tr.id]?.length || !!instrumentOf(tr, data);
  const trackXml = (tr: TrackSpec, members: string[]): string => {
    const group = tr.kind === "group";
    const content = group ? "tracks" : [data.regions?.[tr.id]?.length ? "audio" : null, hasNotes(tr) ? "notes" : null].filter(Boolean).join(" ") || "audio";
    const devs = [group ? null : instrumentDevice(tr), ...(tr.inserts ?? []).map((e) => device(e, "audioFX"))].filter((d): d is string => !!d);
    const dest = tr.group && groups.has(tr.group) && !group ? xid("ch-", tr.group) : "ch-master";
    const color = tr.color && /^#[0-9a-f]{6}$/i.test(tr.color) ? tr.color : null;
    return x("Track", { id: xid("trk-", tr.id), name: tr.name, color, contentType: content, loaded: true }, [
      channel({
        id: tr.id,
        name: tr.name,
        role: group ? "submix" : isAux(data, tr) ? "effect" : "regular",
        dest,
        devices: devs,
        volumeDb: tr.volumeDb ?? 0,
        pan: tr.pan ?? 0,
        muted: !!mute[tr.id],
        soloed: !!solo[tr.id],
        sends: (tr.sends ?? []).map(sendXml).filter((s): s is string => !!s),
        channels: tr.stereo || group ? 2 : 1,
      }),
      ...members,
    ]);
  };
  for (const tr of tracks) {
    if (tr.phase) notes.add(`Phase invert not kept: ${tr.name}`);
    if (tr.freeze) notes.add(`Frozen track exported live: ${tr.name}`);
  }

  const structure: string[] = [];
  for (const tr of tracks) {
    // Een map (docs/folders.md) heeft geen kanaal: zijn leden gaan los mee.
    if (tr.kind === "folder" || tr.kind === "vca") continue;
    if (tr.kind !== "group" && tr.group && groups.has(tr.group)) continue;
    const members = tr.kind === "group" ? tracks.filter((m) => m.kind !== "group" && m.group === tr.id).map((m) => trackXml(m, [])) : [];
    structure.push(trackXml(tr, members));
  }
  const mix = data.mix ?? {};
  structure.push(
    x("Track", { id: "trk-master", name: "Master", contentType: "audio", loaded: true }, [
      channel({ id: "master", name: "Master", role: "master", dest: null, devices: (mix.masterInserts ?? []).map((e) => device(e, "audioFX")).filter((d): d is string => !!d), volumeDb: mix.masterDb ?? 0, pan: 0, muted: false, soloed: false, sends: [], channels: 2 }),
    ]),
  );

  // ---- de tijdlijn
  let clipN = 0;
  const pointsXml = (owner: string, auto: Automation | undefined, effects: Effect[]) =>
    Object.entries(auto ?? {})
      .filter(([, pts]) => pts.length)
      .map(([key, pts]) => {
        const t = autoTarget(owner, key, effects);
        if (!t) {
          notes.add(`Automation not kept: ${key}`);
          return null;
        }
        return x("Points", { id: `auto-${++clipN}`, unit: t.unit }, [
          x("Target", { parameter: t.id }),
          ...[...pts].sort((a, b) => a.at - b.at).map((p) => x("RealPoint", { time: q(p.at), value: t.conv(p.v), interpolation: "linear" })),
        ]);
      });

  const regionClip = (r: Region): string | null => {
    const a = audioPath.get(r.takeId);
    if (!a) return null;
    const t0 = q(r.start);
    const t1 = q(regionEnd(r, rt));
    const audio = x("Audio", { id: `audio-${++clipN}`, channels: a.channels, sampleRate: a.sampleRate, duration: a.seconds, timeUnit: "seconds", algorithm: r.elastic ? (r.elastic.mode === "rhythmic" ? "rhythmic" : "polyphonic") : null }, [x("File", { path: a.path })]);
    const rate = rt.rate(r);
    const warped = !!r.elastic || Math.abs(rate - 1) > 1e-9;
    if (r.pitch) notes.add("Transpose on regions not kept");
    if (r.locked) notes.add("Region lock not kept");
    if (!r.elastic && warped) notes.add("Tape mode exported as warp markers");
    // Seconden van het bestand per tel: elastisch het eigen tempo, tape-stand het tempo op het begin maal de snelheid.
    const secPerQ = r.elastic ? 60 / r.elastic.bpm : (60 / map.bpmAt(r.start)) * rate;
    const content = warped
      ? x("Warps", { id: `warps-${++clipN}`, contentTimeUnit: "seconds", timeUnit: "beats" }, [audio, x("Warp", { time: 0, contentTime: 0 }), x("Warp", { time: a.seconds / secPerQ, contentTime: a.seconds })])
      : audio;
    const gain = r.gainDb ? x("Points", { id: `gain-${++clipN}`, unit: "linear" }, [x("Target", { expression: "gain" }), x("RealPoint", { time: 0, value: dbToLin(r.gainDb), interpolation: "hold" })]) : null;
    return x(
      "Clip",
      {
        time: t0,
        duration: t1 - t0,
        name: data.clipNames?.[r.takeId] ?? null,
        color: r.color ?? null,
        enable: r.mute ? false : null,
        contentTimeUnit: warped ? "beats" : "seconds",
        playStart: warped ? r.offset / secPerQ : r.offset,
        playStop: warped ? (r.offset + r.length) / secPerQ : r.offset + r.length,
        fadeTimeUnit: "seconds",
        fadeInTime: r.fadeIn,
        fadeOutTime: r.fadeOut,
      },
      [gain ? x("Lanes", { id: `cl-${++clipN}` }, [content, gain]) : content],
    );
  };

  const noteXml = (n: { start: number; length: number; pitch: number; vel: number }) =>
    x("Note", { time: n.start, duration: n.length, channel: 0, key: n.pitch, vel: Math.max(0, Math.min(1, n.vel / 127)), rel: 0.5 });
  const midiClip = (c: MidiClip) => {
    const t0 = q(c.start);
    return x("Clip", { time: t0, duration: q(c.start + c.bars) - t0, contentTimeUnit: "beats", playStart: (c.offset ?? 0) * 4 }, [
      x("Notes", { id: `notes-${++clipN}` }, [...c.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch).map(noteXml)),
    ]);
  };
  const drumClips = (tr: TrackSpec): string[] => {
    const kit = tr.drums as DrumKit | undefined;
    const list = data.drumClips?.[tr.id] ?? [];
    if (!kit || !list.length) return [];
    const all = drumNotes(kit, list, map).map((n) => ({ ...n, q: map.qOfSec(n.start), qe: map.qOfSec(n.start + n.length) }));
    return list.map((c) => {
      const t0 = q(c.start);
      const t1 = q(c.start + c.bars);
      const inside = all.filter((n) => n.q >= t0 - 1e-9 && n.q < t1 - 1e-9).map((n) => ({ start: n.q - t0, length: n.qe - n.q, pitch: n.pitch, vel: n.vel }));
      return x("Clip", { time: t0, duration: t1 - t0, contentTimeUnit: "beats" }, [x("Notes", { id: `notes-${++clipN}` }, inside.map(noteXml))]);
    });
  };

  const lanes: string[] = [];
  for (const tr of tracks) {
    const clips = [...(data.regions?.[tr.id] ?? []).map(regionClip), ...(data.midiClips?.[tr.id] ?? []).map(midiClip), ...drumClips(tr)].filter((c): c is string => !!c);
    const autos = pointsXml(tr.id, tr.automation, tr.inserts ?? []).filter((p): p is string => !!p);
    if (!clips.length && !autos.length) continue;
    lanes.push(x("Lanes", { id: xid("lanes-", tr.id), track: xid("trk-", tr.id) }, [clips.length ? x("Clips", { id: xid("clips-", tr.id) }, clips) : null, ...autos]));
  }
  const masterAutos = pointsXml("master", mix.masterAutomation, mix.masterInserts ?? []).filter((p): p is string => !!p);
  if (masterAutos.length) lanes.push(x("Lanes", { id: "lanes-master", track: "trk-master" }, masterAutos));

  // Delen als markers.
  let at = 0;
  const markers = data.sections.map((s) => {
    // De lengte van het deel in de opmerking, zodat het laatste deel bij ons even lang terugkomt.
    const m = x("Marker", { time: q(at), name: s.name, comment: `${s.bars.length} bars` });
    at += s.bars.length;
    return m;
  });
  // Echte markers (markers.ts) los van de delen: plek, naam, kleur en hun nummer in de opmerking.
  for (const m of sortMarkers(data.markers ?? [])) markers.push(x("Marker", { time: q(m.at), name: m.name, color: markerColor(m), comment: `marker ${m.num}` }));

  // Tempo en maatsoort: punt op 0 en de wisselingen. Een ramp loopt vanaf het vorige punt (lineair).
  const tempos: TempoPoint[] = [{ bar: 0, bpm: data.bpm ?? 120 }, ...(data.tempos ?? [])].sort((a, b) => a.bar - b.bar);
  const tempoPts = tempos.map((t, i) => x("RealPoint", { time: q(t.bar), value: t.bpm, interpolation: tempos[i + 1]?.ramp ? "linear" : "hold" }));
  const meters: MeterPoint[] = [...(data.meters ?? [])].sort((a, b) => a.bar - b.bar);
  const meter0 = meters.find((m) => m.bar === 0) ?? { bar: 0, num: 4, den: 4 };
  if (data.video) notes.add("Video track not kept");

  const project = x("Project", { version: DAWPROJECT_VERSION }, [
    x("Application", { name: VENDOR, version: inp.appVersion }),
    x("Transport", {}, [
      real("Tempo", "tempo", "bpm", data.bpm ?? 120, { name: "Tempo", min: 20, max: 999 }),
      x("TimeSignature", { id: "ts", name: "Time signature", numerator: meter0.num, denominator: meter0.den }),
    ]),
    x("Structure", {}, structure),
    x("Arrangement", { id: "arrangement" }, [
      x("Lanes", { id: "lanes", timeUnit: "beats" }, lanes),
      markers.length ? x("Markers", { id: "markers" }, markers) : null,
      tempos.length > 1 ? x("TempoAutomation", { id: "tempo-auto", unit: "bpm" }, [x("Target", { parameter: "tempo" }), ...tempoPts]) : null,
      meters.length ? x("TimeSignatureAutomation", { id: "ts-auto" }, [x("Target", { parameter: "ts" }), ...meters.map((m) => x("TimeSignaturePoint", { time: q(m.bar), numerator: m.num, denominator: m.den }))]) : null,
    ]),
  ]);
  // Notities (lyrics, script) als tekst in Comment, na de regel met het programma (docs/notes.md).
  const noteText = notesToText(inp.data.notes ?? []);
  const comment = `Exported from ${VENDOR} ${inp.appVersion}` + (noteText ? `\n\n${noteText}` : "");
  const meta = x("MetaData", {}, [x("Title", {}, [esc(inp.title)]), x("Comment", {}, [esc(comment)])]);
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  files.unshift({ name: "project.xml", data: enc.encode(head + project) }, { name: "metadata.xml", data: enc.encode(head + meta) });
  return { bytes: zipStore(files), notes: [...notes] };
}

// ------------------------------------------------------------------ import

export interface ImportedTake {
  take: Omit<Take, "createdAt" | "songId">;
  /** Het bestand uit de zip. */
  bytes: Uint8Array;
  ext: string;
}

export interface ImportResult {
  title: string;
  data: SongData;
  takes: ImportedTake[];
  report: {
    /** Namen van de sporen die erin kwamen. */
    tracks: string[];
    /** Wat overgeslagen is (soorten, met hoe vaak). */
    skipped: string[];
    /** Geluid dat niet in het bestand zat. */
    missing: string[];
    /** Plug-ins die op deze computer niet gevonden zijn (ze staan er wel in, zonder pad). */
    plugins: string[];
    /** Van welke DAW het komt. */
    from: string;
  };
}

/** Een plug-in op deze computer vinden (pad); null als hij er niet is. */
export type PluginFinder = (format: string, id: string, name: string) => string | null;

export function readDawproject(zip: Uint8Array, opts: { newId?: () => string; findPlugin?: PluginFinder; title?: string } = {}): ImportResult {
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const files = unzipSync(zip);
  const fileOf = (path: string) => files[path] ?? files[path.replace(/^\.?\//, "")] ?? null;
  const projectBytes = fileOf("project.xml");
  if (!projectBytes) throw new Error("No project.xml in this file");
  const dec = new TextDecoder();
  const root = parseXml(dec.decode(projectBytes));
  if (root.tag !== "Project") throw new Error("Not a DAWproject");
  let title = opts.title ?? "";
  const metaBytes = fileOf("metadata.xml");
  if (metaBytes && !title) {
    // De lezer bewaart geen tekst; de titel is de enige tekst die we nodig hebben.
    const raw = dec.decode(metaBytes).match(/<Title>([^<]*)<\/Title>/);
    if (raw) title = unesc(raw[1]).trim().slice(0, 120);
  }
  // Notities uit Comment (de eerste regel "Exported from ..." is van het programma, niet van de gebruiker).
  const commentRaw = metaBytes ? dec.decode(metaBytes).match(/<Comment>([^<]*)<\/Comment>/) : null;
  const importedNotes = commentRaw ? textToNotes(unesc(commentRaw[1]).replace(/^Exported from [^\n]*\n*/, "")) : [];

  const skipped = new Map<string, number>();
  const skip = (what: string) => skipped.set(what, (skipped.get(what) ?? 0) + 1);
  const missing: string[] = [];
  const pluginsMissing = new Set<string>();
  const app = kid(root, "Application");

  // ---- tempo en maatsoort eerst: daarmee rekenen we tellen naar maten.
  const transport = kid(root, "Transport");
  const arrangement = kid(root, "Arrangement");
  const bpm0 = f(kid(transport, "Tempo")?.a.value, 120);
  const ts = kid(transport, "TimeSignature");
  const meters: MeterPoint[] = [];
  const num0 = Math.round(f(ts?.a.numerator, 4));
  const den0 = Math.round(f(ts?.a.denominator, 4));
  if (num0 !== 4 || den0 !== 4) meters.push({ bar: 0, num: num0, den: den0 });
  // Maatsoortpunten liggen in tellen; de maat volgt uit de maatsoorten ervoor.
  const tsPts = kids(kid(arrangement, "TimeSignatureAutomation"), "TimeSignaturePoint")
    .map((p) => ({ q: f(p.a.time, 0), num: Math.round(f(p.a.numerator, 4)), den: Math.round(f(p.a.denominator, 4)) }))
    .sort((a, b) => a.q - b.q);
  for (const p of tsPts) {
    const m = timeMap({ bpm: bpm0, meters: [...meters] });
    const bar = Math.max(0, Math.round(m.barOfQ(p.q)));
    const i = meters.findIndex((x) => x.bar === bar);
    const pt = { bar, num: p.num, den: p.den };
    if (i >= 0) meters[i] = pt;
    else meters.push(pt);
    meters.sort((a, b) => a.bar - b.bar);
  }
  const meterMap = timeMap({ bpm: bpm0, meters });
  const tempoEl = kid(arrangement, "TempoAutomation");
  const tpts = kids(tempoEl)
    .filter((p) => p.tag === "RealPoint")
    .map((p) => ({ q: f(p.a.time, 0), bpm: f(p.a.value, bpm0), interp: p.a.interpolation ?? "linear" }))
    .filter((p) => Number.isFinite(p.bpm) && p.bpm > 0)
    .sort((a, b) => a.q - b.q);
  let bpm = bpm0;
  const tempos: TempoPoint[] = [];
  tpts.forEach((p, i) => {
    const bar = meterMap.barOfQ(p.q);
    const ramp = i > 0 && tpts[i - 1].interp === "linear" && Math.abs(tpts[i - 1].bpm - p.bpm) > 1e-9;
    if (bar <= 1e-9) bpm = p.bpm;
    else if (!(tempos.length === 0 && !ramp && Math.abs(p.bpm - bpm) < 1e-9)) tempos.push({ bar: Math.round(bar * 1e9) / 1e9, bpm: p.bpm, ...(ramp ? { ramp: true } : {}) });
  });
  const songBase = { bpm, tempos: tempos.length ? tempos : undefined, meters: meters.length ? meters : undefined };
  const map = timeMap(songBase);

  // ---- structuur: sporen, kanalen, groepen.
  interface Tr {
    spec: TrackSpec;
    chId: string | null;
    dest: string | null;
    parent: string | null;
    el: El;
  }
  const trs: Tr[] = [];
  const byTrackXid = new Map<string, Tr>();
  const byChannel = new Map<string, Tr>();
  /** Parameter-id naar spoor en onze sleutel. */
  const params = new Map<string, { owner: string; key: string; conv: (v: number) => number; unit?: string }>();
  let masterEl: El | null = null;
  const takeMeta = new Map<string, { path: string; seconds: number; channels: number; sampleRate: number }>();

  const readDevices = (ch: El | undefined, owner: string): { inserts: Effect[]; instrument?: Instrument; drums?: DrumKit } => {
    const inserts: Effect[] = [];
    let instrument: Instrument | undefined;
    let drums: DrumKit | undefined;
    for (const d of kids(kid(ch, "Devices"))) {
      const role = d.a.deviceRole ?? "audioFX";
      const on = kid(d, "Enabled")?.a.value !== "false";
      const statePath = kid(d, "State")?.a.path;
      const state = statePath ? fileOf(statePath) : null;
      const name = d.a.deviceName || d.a.name || d.tag;
      if (d.a.deviceVendor === VENDOR) {
        const id = d.a.deviceID ?? "";
        if (id.startsWith("ohmydaw.synth.")) {
          const preset = id.slice(14) as SynthPreset;
          instrument = { type: "synth", preset: SYNTH_PRESETS.includes(preset) ? preset : "keys" };
          continue;
        }
        if (id === "ohmydaw.drums") {
          instrument = { type: "drums" };
          try {
            drums = state ? (JSON.parse(dec.decode(state)) as DrumKit) ?? undefined : undefined;
          } catch {}
          continue;
        }
        let e: Effect | null = null;
        try {
          e = state ? (JSON.parse(dec.decode(state)) as Effect) : null;
        } catch {}
        const type = id.replace(/^ohmydaw\./, "") as EffectType;
        if (!e && EFFECTS[type]) {
          e = { id: newId(), type, params: {} };
          for (const p of kids(kid(d, "Parameters"), "RealParameter")) if (p.a.name) e.params[p.a.name] = f(p.a.value, 0);
        }
        if (e && EFFECTS[e.type]) {
          const eid = newId();
          for (const p of kids(kid(d, "Parameters"), "RealParameter")) if (p.a.id && p.a.name) params.set(p.a.id, { owner, key: `fx:${eid}:${p.a.name}`, conv: (v) => v });
          inserts.push({ ...e, id: eid, bypass: !on || undefined, sidechain: undefined });
          if (e.sidechain) skip("sidechain");
          continue;
        }
      }
      const format = d.tag === "ClapPlugin" ? ("clap" as const) : d.tag === "Vst3Plugin" ? ("vst3" as const) : d.tag === "AuPlugin" ? ("au" as const) : null;
      if (format) {
        let raw: Uint8Array | null = state;
        if (raw && format === "vst3") raw = vstpresetToOmv3(raw) ?? raw;
        const pid = d.a.deviceID || (format === "vst3" && state ? vstpresetClass(state) : "");
        const path = opts.findPlugin?.(format, pid, name) ?? null;
        if (!path) pluginsMissing.add(`${name} (${format.toUpperCase()})`);
        const plugin: PluginRef = { format, path: path ?? "", id: pid, name, vendor: d.a.deviceVendor ?? "", ...(d.a.pluginVersion ? { version: d.a.pluginVersion } : {}) };
        if (statePath && !state) skip("plug-in state");
        if (role === "instrument") instrument = { type: "plugin", plugin: { ...plugin, format }, ...(raw ? { state: bytesToB64(raw) } : {}) };
        else inserts.push({ id: newId(), type: "plugin", params: {}, plugin, ...(raw ? { state: bytesToB64(raw) } : {}), ...(on ? {} : { bypass: true }) });
        continue;
      }
      // Generieke ingebouwde effecten van een andere DAW: zo goed als het gaat.
      const rp = (tag: string) => {
        const p = kid(d, tag);
        return p ? f(p.a.value) : NaN;
      };
      const put = (type: EffectType, vals: Record<string, number>) => {
        const e: Effect = { id: newId(), type, params: {}, ...(on ? {} : { bypass: true }) };
        for (const s of EFFECTS[type]) {
          const v = vals[s.key];
          e.params[s.key] = Number.isFinite(v) ? Math.max(s.min, Math.min(s.max, v)) : s.def;
        }
        inserts.push(e);
      };
      if (d.tag === "Compressor") put("comp", { threshold: rp("Threshold"), ratio: rp("Ratio"), attack: rp("Attack") * 1000, release: rp("Release") * 1000, makeup: rp("OutputGain") });
      else if (d.tag === "NoiseGate") put("gate", { threshold: rp("Threshold"), range: Math.abs(rp("Range")), ratio: rp("Ratio"), attack: rp("Attack") * 1000, release: rp("Release") * 1000 });
      else if (d.tag === "Limiter") put("limiter", { ceiling: rp("Threshold"), gain: rp("InputGain") });
      else if (d.tag === "Equalizer") {
        // De banden op volgorde in b1 tot b8; wat er niet in past of geen soort van ons is valt weg.
        const v: Record<string, number> = { out: rp("OutputGain") };
        for (let n = 1; n <= EQ_BANDS; n++) v[`b${n}on`] = 0;
        let n = 0;
        for (const b of kids(d, "Band")) {
          const ty = (Object.keys(DAW_BAND) as (typeof EQ_TYPES)[number][]).find((k) => DAW_BAND[k] === b.a.type);
          if (!ty || n >= EQ_BANDS) {
            skip("EQ band");
            continue;
          }
          n++;
          const on = kid(b, "Enabled")?.a.value;
          Object.assign(v, {
            [`b${n}on`]: on === "false" ? 0 : 1,
            [`b${n}type`]: EQ_TYPES.indexOf(ty),
            [`b${n}freq`]: f(kid(b, "Freq")?.a.value),
            [`b${n}gain`]: f(kid(b, "Gain")?.a.value),
            [`b${n}q`]: f(kid(b, "Q")?.a.value),
            [`b${n}slope`]: Math.max(12, Math.min(48, Math.round(f(b.a.order, 2) / 2) * 12)),
          });
        }
        put("eq", v);
      } else skip(role === "instrument" ? `instrument "${name}"` : `effect "${name}"`);
    }
    return { inserts, ...(instrument ? { instrument } : {}), ...(drums ? { drums } : {}) };
  };

  const readChannel = (ch: El | undefined, owner: string) => {
    if (!ch) return {};
    const vol = kid(ch, "Volume");
    const pan = kid(ch, "Pan");
    if (vol?.a.id) params.set(vol.a.id, { owner, key: "volume", conv: vol.a.unit === "decibel" ? (v) => v : linToDb });
    if (pan?.a.id) params.set(pan.a.id, { owner, key: "pan", conv: (v) => (pan.a.unit === "normalized" || f(pan.a.min, 0) >= 0 ? v * 2 - 1 : v) });
    return { volumeDb: readVolume(vol), pan: readPan(pan), muted: kid(ch, "Mute")?.a.value === "true", soloed: ch.a.solo === "true" };
  };

  const walk = (el: El, parent: string | null) => {
    if (el.tag === "Channel") {
      // Een los kanaal in de structuur (een effectbus of de master zonder spoor).
      if (el.a.role === "master") masterEl = el;
      else walk({ tag: "Track", a: { id: `x-${el.a.id ?? newId()}`, name: el.a.name ?? "Bus", contentType: "audio" }, c: [el] }, parent);
      return;
    }
    if (el.tag !== "Track") return;
    const ch = kid(el, "Channel");
    if (ch?.a.role === "master") {
      masterEl = ch;
      return;
    }
    const sub = kids(el, "Track");
    const isGroup = sub.length > 0 || ch?.a.role === "submix" || (el.a.contentType ?? "").split(/\s+/).includes("tracks");
    const spec: TrackSpec = { id: newId(), name: (el.a.name || "Track").slice(0, 60), channel: 0, armed: false };
    if (el.a.color && /^#[0-9a-f]{6}$/i.test(el.a.color)) spec.color = el.a.color;
    if (isGroup) spec.kind = "group";
    if (ch && f(ch.a.audioChannels, 1) >= 2 && !isGroup) spec.stereo = true;
    const t: Tr = { spec, chId: ch?.a.id ?? null, dest: ch?.a.destination ?? null, parent, el };
    trs.push(t);
    if (el.a.id) byTrackXid.set(el.a.id, t);
    if (ch?.a.id) byChannel.set(ch.a.id, t);
    for (const s of sub) walk(s, spec.id);
  };
  for (const el of kids(kid(root, "Structure"))) walk(el, null);

  const mute: Record<string, boolean> = {};
  const solo: Record<string, boolean> = {};
  for (const t of trs) {
    const ch = kid(t.el, "Channel");
    const c = readChannel(ch, t.spec.id);
    if (c.volumeDb !== undefined && Math.abs(c.volumeDb) > 1e-6) t.spec.volumeDb = Math.round(c.volumeDb * 1e6) / 1e6;
    if (c.pan !== undefined && Math.abs(c.pan) > 1e-6) t.spec.pan = Math.round(c.pan * 1e6) / 1e6;
    if (c.muted) mute[t.spec.id] = true;
    if (c.soloed) solo[t.spec.id] = true;
    const dv = readDevices(ch, t.spec.id);
    if (dv.inserts.length) t.spec.inserts = dv.inserts;
    if (dv.instrument && t.spec.kind !== "group") t.spec.instrument = dv.instrument;
    if (dv.drums) t.spec.drums = dv.drums;
  }
  // Groepen: een spoor in een spoor, of een kanaal dat naar het kanaal van een ander spoor gaat.
  const groupOf = (t: Tr): Tr | null => {
    const byParent = t.parent ? trs.find((x) => x.spec.id === t.parent) ?? null : null;
    const byDest = t.dest ? byChannel.get(t.dest) ?? null : null;
    return byParent ?? byDest;
  };
  for (const t of trs) {
    let g = groupOf(t);
    if (!g || t.spec.kind === "group") {
      if (g && t.spec.kind === "group") skip("nested group");
      continue;
    }
    // Onze groepen nesten niet: een spoor in een groep in een groep gaat naar de bovenste.
    let hops = 0;
    while (g && groupOf(g) && hops++ < 16) {
      g = groupOf(g)!;
      skip("nested group");
    }
    if (g) {
      g.spec.kind = "group";
      delete g.spec.instrument;
      delete g.spec.stereo;
      t.spec.group = g.spec.id;
    }
  }
  // Sends (na de sporen: het doel moet bestaan).
  for (const t of trs) {
    const ch = kid(t.el, "Channel");
    const sends: Send[] = [];
    for (const s of kids(kid(ch, "Sends"), "Send")) {
      const to = s.a.destination ? byChannel.get(s.a.destination) : undefined;
      if (!to || to === t) {
        skip("send");
        continue;
      }
      const sid = newId();
      const vol = kid(s, "Volume");
      const db = readVolume(vol) ?? 0;
      const pan = readPan(kid(s, "Pan")) ?? 0;
      if (vol?.a.id) params.set(vol.a.id, { owner: t.spec.id, key: `send:${sid}`, conv: vol.a.unit === "decibel" ? (v) => v : linToDb });
      sends.push({ id: sid, to: to.spec.id, ...(Math.abs(db) > 1e-6 ? { db: Math.round(db * 1e6) / 1e6 } : {}), ...(Math.abs(pan) > 1e-6 ? { pan } : {}), ...(s.a.type === "pre" ? { pre: true } : {}), ...(kid(s, "Enable")?.a.value === "false" ? { off: true } : {}) });
    }
    if (sends.length) t.spec.sends = sends.slice(0, 10);
  }
  // De master.
  const masterMix: NonNullable<SongData["mix"]> = {};
  if (masterEl) {
    const c = readChannel(masterEl, "__master");
    if (c.volumeDb !== undefined && Math.abs(c.volumeDb) > 1e-6) masterMix.masterDb = Math.round(c.volumeDb * 1e6) / 1e6;
    const dv = readDevices(masterEl, "__master");
    if (dv.inserts.length) masterMix.masterInserts = dv.inserts;
  }

  // ---- de tijdlijn
  const regions: Record<string, Region[]> = {};
  const midiClips: Record<string, MidiClip[]> = {};
  const autos: Record<string, Automation> = {};
  const takes = new Map<string, ImportedTake>();
  const takeByPath = new Map<string, string>();
  let maxBar = 0;
  const toBar = (time: number, unit: string) => (unit === "seconds" ? map.bar(time) : map.barOfQ(time));

  const takeFor = (audio: El, track: TrackSpec): string | null => {
    const file = kid(audio, "File");
    const path = file?.a.path ?? "";
    if (takeByPath.has(path)) return takeByPath.get(path)!;
    const bytes = file?.a.external === "true" ? null : fileOf(path);
    const name = (path.split(/[\\/]/).pop() ?? "audio").replace(/\.[^.]+$/, "");
    if (!bytes) {
      missing.push(path.split(/[\\/]/).pop() ?? path);
      takeByPath.set(path, "");
      return null;
    }
    const ext = (path.match(/\.([a-z0-9]+)$/i)?.[1] ?? "wav").toLowerCase();
    const seconds = f(audio.a.duration, wavInfo(bytes)?.seconds ?? 0);
    const id = newId();
    takes.set(id, {
      take: { id, name: name.slice(0, 80), storage: "folder", file: "", mime: audioMime(ext), durationMs: Math.round(seconds * 1000), offsetMs: 0, startBar: 0, barCount: 0, bpm: Math.round(bpm), lap: 0, trackId: track.id },
      bytes,
      ext,
    });
    takeMeta.set(id, { path, seconds, channels: f(audio.a.channels, 2), sampleRate: f(audio.a.sampleRate, 48000) });
    takeByPath.set(path, id);
    return id;
  };

  /** Een clip (of geneste clips) op een spoor zetten. `base` is de plek van de buitenste inhoud in tellen of seconden. */
  const placeClip = (clip: El, unit: string, track: TrackSpec, shift: number, limit: [number, number] | null, muted = false) => {
    // Uitgezet (enable="false"): een audioclip wordt een gedempte region (Region.mute), al het andere valt weg.
    const off = muted || clip.a.enable === "false";
    const color = /^#[0-9a-f]{6}$/i.test(clip.a.color ?? "") ? clip.a.color.toLowerCase() : undefined;
    let time = f(clip.a.time, 0) + shift;
    let duration = f(clip.a.duration, NaN);
    if (clip.a.loopStart !== undefined || clip.a.loopEnd !== undefined) skip("looped clip (first pass kept)");
    if (limit) {
      const end = Number.isFinite(duration) ? time + duration : limit[1];
      const a = Math.max(time, limit[0]);
      const b = Math.min(end, limit[1]);
      if (b <= a) return;
      duration = b - a;
      time = a;
    }
    const cunit = clip.a.contentTimeUnit ?? unit;
    const startBar = toBar(time, unit);
    const endBar = Number.isFinite(duration) ? toBar(time + duration, unit) : NaN;
    let content = clip.c.find((c) => c.tag !== "Points") ?? null;
    let gainDb = 0;
    if (content?.tag === "Lanes") {
      const g = kids(content, "Points").find((p) => kid(p, "Target")?.a.expression === "gain");
      const gv = g ? f(kids(g)[1]?.a.value) : NaN;
      if (Number.isFinite(gv)) gainDb = g?.a.unit === "decibel" ? gv : linToDb(gv);
      content = content.c.find((c) => c.tag === "Audio" || c.tag === "Warps" || c.tag === "Notes" || c.tag === "Clips") ?? null;
    }
    if (!content) return;
    const playStart = f(clip.a.playStart, 0);
    if (content.tag === "Clips") {
      // Clips in een clip: hun tijd telt vanaf het begin van de inhoud.
      const inner = content.a.timeUnit ?? cunit;
      for (const c of kids(content, "Clip")) placeClip(c, inner, track, time - playStart, [time, Number.isFinite(duration) ? time + duration : Infinity], off);
      return;
    }
    if (content.tag === "Notes") {
      if (off) return skip("disabled clip");
      if (cunit === "seconds") return skip("notes in seconds");
      const bars = Number.isFinite(endBar) ? endBar - startBar : NaN;
      const notes: Note[] = kids(content, "Note").map((n) => {
        const vel = f(n.a.vel, 0.8);
        return { id: newId(), pitch: Math.max(0, Math.min(127, Math.round(f(n.a.key, 60)))), start: f(n.a.time, 0), length: Math.max(1 / 64, f(n.a.duration, 0.25)), vel: Math.max(1, Math.min(127, Math.round((vel > 1 ? vel / 127 : vel) * 127))) };
      });
      const end = notes.reduce((m, n) => Math.max(m, n.start + n.length), 0);
      const len = Number.isFinite(bars) && bars > 0 ? bars : Math.max(1, map.barOfQ(map.qAt(startBar) + end - playStart) - startBar);
      (midiClips[track.id] ??= []).push({ id: newId(), start: startBar, bars: len, ...(playStart ? { offset: playStart / 4 } : {}), notes });
      maxBar = Math.max(maxBar, startBar + len);
      return;
    }
    let audio = content;
    let warpPts: { t: number; c: number }[] = [];
    if (content.tag === "Warps") {
      audio = content.c.find((c) => c.tag === "Audio") ?? content;
      warpPts = kids(content, "Warp")
        .map((w) => ({ t: f(w.a.time, 0), c: f(w.a.contentTime, 0) }))
        .sort((a, b) => a.t - b.t);
      if (content.a.contentTimeUnit === "beats") return skip("warp in beats");
      if (warpPts.length > 2) skip("warp markers (simplified)");
    }
    if (audio.tag !== "Audio") return skip(audio.tag.toLowerCase());
    const takeId = takeFor(audio, track);
    if (!takeId) return;
    const meta = takeMeta.get(takeId)!;
    const r: Region = { id: newId(), takeId, start: startBar, offset: 0, length: 0, fadeIn: 0, fadeOut: 0 };
    if (warpPts.length >= 2 && cunit === "beats") {
      const a = warpPts[0];
      const b = warpPts[warpPts.length - 1];
      const secPerQ = (b.c - a.c) / (b.t - a.t || 1);
      const fileBpm = 60 / secPerQ;
      const plain = !audio.a.algorithm && map.constant && Math.abs(fileBpm - map.bpmAt(startBar)) < 1e-6;
      r.offset = a.c + (playStart - a.t) * secPerQ;
      const stop = clip.a.playStop !== undefined ? f(clip.a.playStop) : playStart + (Number.isFinite(duration) ? duration : 0);
      r.length = (stop - playStart) * secPerQ;
      if (!plain) r.elastic = { bpm: Math.round(fileBpm * 1e6) / 1e6, ...(audio.a.algorithm === "rhythmic" ? { mode: "rhythmic" as const } : {}) };
    } else {
      // Ruw: de inhoud in seconden; anders (tellen zonder warps) tellen in het tempo van het begin.
      const secPer = cunit === "seconds" ? 1 : 60 / map.bpmAt(startBar);
      r.offset = playStart * secPer;
      const span = Number.isFinite(endBar) ? map.secBetween(startBar, endBar) : meta.seconds - r.offset;
      const stop = clip.a.playStop !== undefined ? f(clip.a.playStop) * secPer : Infinity;
      r.length = Math.min(span, stop - r.offset);
    }
    r.length = Math.max(0.05, Math.min(r.length, meta.seconds - r.offset || r.length));
    const fadeSec = (v: number) => (clip.a.fadeTimeUnit === "beats" ? (v * 60) / map.bpmAt(startBar) : v);
    r.fadeIn = Math.max(0, fadeSec(f(clip.a.fadeInTime, 0)));
    r.fadeOut = Math.max(0, fadeSec(f(clip.a.fadeOutTime, 0)));
    if (Math.abs(gainDb) > 1e-6) r.gainDb = Math.round(gainDb * 1e6) / 1e6;
    if (off) r.mute = true;
    if (color) r.color = color;
    (regions[track.id] ??= []).push(r);
    maxBar = Math.max(maxBar, regionEnd(r, plainTime(map)));
  };

  const readPoints = (p: El, unit: string) => {
    const target = kid(p, "Target");
    const prm = target?.a.parameter ? params.get(target.a.parameter) : undefined;
    if (!prm) {
      if (target?.a.parameter !== "tempo" && target?.a.parameter !== "ts") skip(target?.a.expression ? `${target.a.expression} automation` : "automation");
      return;
    }
    const raw = kids(p)
      .filter((c) => c.tag === "RealPoint")
      .map((c) => ({ at: toBar(f(c.a.time, 0), unit), v: prm.conv(f(c.a.value, 0)), hold: c.a.interpolation === "hold" }))
      .filter((c) => Number.isFinite(c.v))
      .sort((a, b) => a.at - b.at);
    const pts: AutoPoint[] = [];
    raw.forEach((c, i) => {
      pts.push({ at: c.at, v: Math.round(c.v * 1e6) / 1e6 });
      // Vasthouden tot het volgende punt: een sprong (twee punten op dezelfde plek).
      const next = raw[i + 1];
      if (c.hold && next && Math.abs(next.v - c.v) > 1e-9) pts.push({ at: next.at, v: Math.round(c.v * 1e6) / 1e6 });
    });
    if (pts.length) (autos[prm.owner] ??= {})[prm.key] = pts;
  };

  // Automation hoort bij de parameter waar hij naar wijst, niet bij de baan waar hij staat.
  const walkLanes = (el: El, unit: string, track: TrackSpec | null) => {
    const u = el.a.timeUnit ?? unit;
    const t = el.a.track ? byTrackXid.get(el.a.track) : undefined;
    const tr = t?.spec ?? track;
    for (const c of el.c) {
      const cu = c.a.timeUnit ?? u;
      const ct = c.a.track ? byTrackXid.get(c.a.track)?.spec ?? null : tr;
      if (c.tag === "Lanes") walkLanes(c, u, tr);
      else if (c.tag === "Points") readPoints(c, cu);
      else if (!ct) {
        if (c.tag !== "markers") skip("lane without track");
      } else if (c.tag === "Clips") for (const clip of kids(c, "Clip")) placeClip(clip, cu, ct, 0, null);
      else if (c.tag === "Notes") placeClip({ tag: "Clip", a: { time: "0", contentTimeUnit: "beats" }, c: [c] }, cu, ct, 0, null);
      else if (c.tag === "Audio" || c.tag === "Warps") placeClip({ tag: "Clip", a: { time: "0" }, c: [c] }, cu, ct, 0, null);
      else if (c.tag === "ClipSlot") skip("clip launcher slot");
      else if (c.tag === "Video") skip("video");
    }
  };
  const arrLanes = kid(arrangement, "Lanes");
  if (arrLanes) walkLanes(arrLanes, arrLanes.a.timeUnit ?? "beats", null);
  if (kids(kid(root, "Scenes")).length) skip("scenes (clip launcher)");

  // Automation per spoor (en master) neerzetten.
  for (const t of trs) if (autos[t.spec.id]) t.spec.automation = autos[t.spec.id];
  if (autos.__master) masterMix.masterAutomation = autos.__master;

  // Sporen in onze volgorde: een groep na zijn leden staat in orderOf goed; leden direct na de groep is ook goed.
  const tracks = trs.map((t) => t.spec);

  // Delen uit onze deel-markers ("n bars"), anders één deel over alles. Alle andere markers (van ons met "marker n", of
  // uit een ander programma) worden echte markers.
  const markerUnit = arrangement?.c.find((c) => c.tag === "Markers")?.a.timeUnit ?? "beats";
  const allMarks = kids(kid(arrangement, "Markers"), "Marker");
  const isPart = (m: El) => /^\d+ bars$/.test(m.a.comment ?? "");
  const cues: Marker[] = [];
  for (const m of allMarks.filter((m) => !isPart(m))) {
    const num = Number(m.a.comment?.match(/^marker (\d+)$/)?.[1] ?? 0);
    const at = Math.max(0, Math.round(toBar(f(m.a.time, 0), markerUnit) * 1e6) / 1e6);
    cues.push({ id: newId(), num: num >= 1 && !cues.some((c) => c.num === num) ? num : 0, at, name: (m.a.name || "Marker").slice(0, 60), ...(/^#[0-9a-f]{6}$/i.test(m.a.color ?? "") ? { color: m.a.color!.toLowerCase() } : {}) });
  }
  const marks = allMarks.filter(isPart)
    .map((m) => ({ bar: Math.max(0, Math.round(toBar(f(m.a.time, 0), arrangement?.c.find((c) => c.tag === "Markers")?.a.timeUnit ?? "beats"))), name: (m.a.name || "Part").slice(0, 40), len: Number(m.a.comment?.match(/^(\d+) bars$/)?.[1] ?? 0) }))
    .sort((a, b) => a.bar - b.bar)
    .filter((m, i, a) => i === 0 || m.bar > a[i - 1].bar);
  // Het laatste deel: zijn eigen lengte (van ons), anders vier maten, en nooit korter dan wat erop staat.
  const last = marks.at(-1);
  // Zonder onze delen telt een marker mee voor de lengte: vier maten na de laatste, zoals een deel zonder eigen lengte.
  const lastCue = cues.reduce((m, c) => Math.max(m, c.at), -1);
  const total = Math.max(4, Math.ceil(maxBar - 1e-6), last ? last.bar + (last.len || 4) : 0, !last && lastCue >= 0 ? Math.floor(lastCue) + 4 : 0);
  const sections: SongData["sections"] = [];
  if (!marks.length || marks[0].bar > 0) marks.unshift({ bar: 0, name: marks.length ? "Intro" : "Song", len: 0 });
  marks.forEach((m, i) => {
    const end = marks[i + 1]?.bar ?? total;
    if (end > m.bar) sections.push({ id: newId().slice(0, 8), name: m.name, bars: emptyBars(end - m.bar) });
  });

  const data: SongData = {
    key: { tonic: "C", mode: "major" },
    ...songBase,
    sections,
    tracks: tracks.length ? tracks : [{ id: newId(), name: "Audio", channel: 0, armed: false }],
    regions,
    ...(Object.keys(midiClips).length ? { midiClips } : {}),
    ...(Object.keys(masterMix).length ? { mix: masterMix } : {}),
    ...(Object.keys(mute).length || Object.keys(solo).length ? { studio: { mute, solo } as SongData["studio"] } : {}),
  };
  if (!data.tempos) delete data.tempos;
  if (!data.meters) delete data.meters;
  // Samplerate: die van het meeste geluid, als het een projectrate is.
  const rates = [...takeMeta.values()].map((m) => m.sampleRate);
  const rate = rates.sort((a, b) => rates.filter((r) => r === b).length - rates.filter((r) => r === a).length)[0];
  if (rate === 44100 || rate === 48000 || rate === 88200 || rate === 96000) data.sampleRate = rate;

  if (importedNotes.length) data.notes = importedNotes;
  if (cues.length) data.markers = cleanMarkers(cues);
  const appName = app ? `${app.a.name ?? ""} ${app.a.version ?? ""}`.trim() : "";
  return {
    title: title || "Imported project",
    data,
    takes: [...takes.values()],
    report: {
      tracks: tracks.map((t) => t.name),
      skipped: [...skipped].map(([k, n]) => (n > 1 ? `${k} (${n}x)` : k)),
      missing,
      plugins: [...pluginsMissing],
      from: appName,
    },
  };
}
