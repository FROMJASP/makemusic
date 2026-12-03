// Bedieningspanelen: Mackie Control (MCU, ook X-Touch, Icon, FaderPort in MCU-stand) en HUI.
// Alleen het protocol, zonder React en zonder motor: bytes erin worden handelingen, een stand
// eruit wordt bytes (alleen wat veranderde). De runtime (MidiControl.tsx) koppelt het aan de
// studio. Nagerekend in scripts/verify-midilearn.ts. Opzet in docs/midi.md, "Bedieningspanelen".

export type Protocol = "mcu" | "hui";

export type TransportKey =
  | "play" | "stop" | "record" | "rewind" | "ffwd" | "loop" | "click" | "undo" | "redo" | "save"
  | "toStart" | "toEnd" | "zoom" | "scrub" | "up" | "down" | "left" | "right" | "marker";

export type StripKey = "rec" | "solo" | "mute" | "select" | "vpot";

/** Wat het paneel doet. Strook 0..7 in de bank; 8 is de master. */
export type SurfaceIn =
  | { kind: "fader"; strip: number; norm: number }
  | { kind: "touch"; strip: number; on: boolean }
  | { kind: "vpot"; strip: number; delta: number }
  | { kind: "jog"; delta: number }
  | { kind: "strip"; strip: number; key: StripKey; down: boolean }
  | { kind: "transport"; key: TransportKey; down: boolean }
  | { kind: "bank"; delta: number }
  /** Wat de V-pots bedienen: pan of de sends (MCU "Pan"/"Send"). */
  | { kind: "assign"; what: "pan" | "send" }
  | { kind: "ping" };

/** Wat het paneel moet tonen. */
export interface StripView {
  name: string;
  /** Fader 0..1 (de fadercurve). */
  fader: number;
  /** -1..1 */
  vpot: number;
  rec: boolean;
  solo: boolean;
  mute: boolean;
  select: boolean;
  /** Een lege plek in de bank (minder sporen dan acht). */
  empty?: boolean;
}

export interface SurfaceView {
  strips: StripView[];
  master: number;
  playing: boolean;
  recording: boolean;
  loop: boolean;
  click: boolean;
  /** De tijd op het display, zoals "  1. 1. 1.000" (MCU, tot 10 tekens). */
  time: string;
  /** Wat de V-pots doen, voor het lampje "Pan" of "Send". */
  assign: "pan" | "send";
}

const EMPTY: StripView = { name: "", fader: 0, vpot: 0, rec: false, solo: false, mute: false, select: false, empty: true };

// ---------------------------------------------------------------- Mackie Control

const MCU_TRANSPORT: Record<number, TransportKey> = {
  0x5b: "rewind", 0x5c: "ffwd", 0x5d: "stop", 0x5e: "play", 0x5f: "record",
  0x56: "loop", 0x59: "click", 0x51: "undo", 0x50: "save", 0x54: "marker",
  0x60: "up", 0x61: "down", 0x62: "left", 0x63: "right", 0x64: "zoom", 0x65: "scrub",
};
const MCU_TRANSPORT_NOTE = Object.fromEntries(Object.entries(MCU_TRANSPORT).map(([k, v]) => [v, +k])) as Record<TransportKey, number>;
const MCU_STRIP: [StripKey, number][] = [["rec", 0x00], ["solo", 0x08], ["mute", 0x10], ["select", 0x18], ["vpot", 0x20]];

/** Een bericht van een Mackie Control. */
export function mcuIn(b: number[]): SurfaceIn | null {
  const [st, d1 = 0, d2 = 0] = b;
  const type = st & 0xf0;
  if (type === 0xe0) {
    const strip = st & 0x0f;
    if (strip > 8) return null;
    return { kind: "fader", strip, norm: ((d2 << 7) | d1) / 16383 };
  }
  if (type === 0xb0) {
    // V-pot en jog: bit 6 is linksom, de rest het aantal tikken.
    const delta = d2 & 0x40 ? -(d2 & 0x3f) : d2 & 0x3f;
    if (d1 >= 0x10 && d1 <= 0x17) return { kind: "vpot", strip: d1 - 0x10, delta };
    if (d1 === 0x3c) return { kind: "jog", delta };
    return null;
  }
  if (type === 0x90 || type === 0x80) {
    const down = type === 0x90 && d2 > 0;
    if (d1 >= 0x68 && d1 <= 0x70) return { kind: "touch", strip: d1 - 0x68, on: down };
    for (const [key, base] of MCU_STRIP) if (d1 >= base && d1 < base + 8) return { kind: "strip", strip: d1 - base, key, down };
    if (d1 === 0x2e || d1 === 0x2f) return down ? { kind: "bank", delta: d1 === 0x2e ? -8 : 8 } : null;
    if (d1 === 0x30 || d1 === 0x31) return down ? { kind: "bank", delta: d1 === 0x30 ? -1 : 1 } : null;
    if (d1 === 0x2a || d1 === 0x29) return down ? { kind: "assign", what: d1 === 0x2a ? "pan" : "send" } : null;
    const t = MCU_TRANSPORT[d1];
    if (t) return { kind: "transport", key: t, down };
  }
  return null;
}

const fader14 = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 16383);
/** Een tekst op het display: precies `n` tekens, alleen wat het display kan. */
const fit = (s: string, n: number) => (s.replace(/[^\x20-\x7e]/g, "?") + " ".repeat(n)).slice(0, n);

/** Zeven tekens per strook: de naam zo kort dat hij past. */
export function shortName(name: string, n = 7): string {
  const t = name.trim();
  if (t.length <= n) return t;
  const noVowels = t.replace(/(?<=\S)[aeiouAEIOU]/g, "").replace(/\s+/g, "");
  return (noVowels.length <= n ? noVowels : noVowels.slice(0, n)).trim();
}

/** De bytes om het paneel van `prev` naar `next` te brengen (alles als `prev` null is). */
export function mcuOut(prev: SurfaceView | null, next: SurfaceView, touched: Set<number>): number[][] {
  const out: number[][] = [];
  const led = (note: number, on: boolean) => out.push([0x90, note, on ? 0x7f : 0]);
  for (let i = 0; i < 8; i++) {
    const a = prev ? (prev.strips[i] ?? EMPTY) : undefined;
    const s = next.strips[i] ?? EMPTY;
    // Een fader die je vasthoudt krijgt geen stand terug (de motor zou tegen je vinger duwen).
    if (!touched.has(i) && (!a || fader14(a.fader) !== fader14(s.fader))) {
      const v = s.empty ? 0 : fader14(s.fader);
      out.push([0xe0 | i, v & 0x7f, v >> 7]);
    }
    if (!a || a.rec !== s.rec) led(0x00 + i, s.rec);
    if (!a || a.solo !== s.solo) led(0x08 + i, s.solo);
    if (!a || a.mute !== s.mute) led(0x10 + i, s.mute);
    if (!a || a.select !== s.select) led(0x18 + i, s.select);
    if (!a || a.vpot !== s.vpot || a.empty !== s.empty) {
      // Ring: vorm 1 (vanuit het midden) met 11 standen, midden-lampje bij 0.
      const pos = Math.round(((s.vpot + 1) / 2) * 10) + 1;
      out.push([0xb0, 0x30 + i, s.empty ? 0 : (1 << 4) | pos | (Math.abs(s.vpot) < 0.01 ? 0x40 : 0)]);
    }
  }
  if (!touched.has(8) && (!prev || fader14(prev.master) !== fader14(next.master))) {
    const v = fader14(next.master);
    out.push([0xe8, v & 0x7f, v >> 7]);
  }
  const t = (k: TransportKey, on: boolean, was: boolean | undefined) => {
    if (prev === null || on !== was) led(MCU_TRANSPORT_NOTE[k], on);
  };
  t("play", next.playing, prev?.playing);
  t("stop", !next.playing, prev ? !prev.playing : undefined);
  t("record", next.recording, prev?.recording);
  t("loop", next.loop, prev?.loop);
  t("click", next.click, prev?.click);
  if (!prev || prev.assign !== next.assign) {
    led(0x2a, next.assign === "pan");
    led(0x29, next.assign === "send");
  }
  // Display: twee regels van 56 tekens, 7 per strook. Boven de naam, onder pan of send.
  const pad8 = (v: SurfaceView) => Array.from({ length: 8 }, (_, i) => v.strips[i] ?? EMPTY);
  const names = pad8(next).map((s) => fit(s.empty ? "" : shortName(s.name), 7)).join("").padEnd(56);
  const prevNames = prev ? pad8(prev).map((s) => fit(s.empty ? "" : shortName(s.name), 7)).join("").padEnd(56) : null;
  if (names !== prevNames) out.push([0xf0, 0, 0, 0x66, 0x14, 0x12, 0, ...[...names].map((c) => c.charCodeAt(0)), 0xf7]);
  const vals = pad8(next).map((s) => fit(s.empty ? "" : vpotText(s.vpot, next.assign), 7)).join("").padEnd(56);
  const prevVals = prev ? pad8(prev).map((s) => fit(s.empty ? "" : vpotText(s.vpot, prev.assign), 7)).join("").padEnd(56) : null;
  if (vals !== prevVals) out.push([0xf0, 0, 0, 0x66, 0x14, 0x12, 56, ...[...vals].map((c) => c.charCodeAt(0)), 0xf7]);
  // Tijd: tien tekens van rechts naar links op CC 0x40..0x49.
  const tc = next.time.padStart(10).slice(-10);
  const ptc = prev ? prev.time.padStart(10).slice(-10) : null;
  for (let i = 0; i < 10; i++) {
    const c = tc[9 - i];
    if (ptc && ptc[9 - i] === c) continue;
    out.push([0xb0, 0x40 + i, sevenSeg(c)]);
  }
  return out;
}

function vpotText(v: number, assign: "pan" | "send"): string {
  if (assign === "send") return v <= -1 ? " -inf" : ` ${Math.round(v * 100)}`;
  const p = Math.round(v * 100);
  return p === 0 ? "  <C>" : p < 0 ? ` L${-p}` : ` R${p}`;
}

function sevenSeg(c: string): number {
  const code = c.charCodeAt(0);
  return code >= 0x40 && code < 0x60 ? code - 0x40 : code >= 0x60 ? code - 0x60 : code & 0x3f;
}

// ---------------------------------------------------------------- HUI

/** HUI-schakelaars: zone en poort. Zone 0..7 zijn de stroken. */
const HUI_STRIP_PORT: Record<number, StripKey | "touch"> = { 0: "touch", 1: "select", 2: "mute", 3: "solo", 7: "rec" };
const HUI_ZONES: Record<number, Record<number, TransportKey | "bankL" | "bankR" | "chL" | "chR">> = {
  0x0a: { 0: "chL", 1: "bankL", 2: "chR", 3: "bankR" },
  0x0e: { 1: "rewind", 2: "ffwd", 3: "stop", 4: "play", 5: "record" },
  0x0f: { 0: "toStart", 1: "toEnd", 3: "loop" },
};

/** Per poort de stand van HUI: de gekozen zone en de helft van een fader. */
export interface HuiState {
  zone: number;
  faderHi: number[];
}
export const huiState = (): HuiState => ({ zone: 0, faderHi: Array(8).fill(0) });

export function huiIn(st: HuiState, b: number[]): SurfaceIn | null {
  const [s, d1 = 0, d2 = 0] = b;
  const type = s & 0xf0;
  if (type === 0x90 && d1 === 0 && d2 === 0x7f) return { kind: "ping" };
  if (type !== 0xb0) return null;
  if (d1 <= 0x07) {
    st.faderHi[d1] = d2;
    return null;
  }
  if (d1 >= 0x20 && d1 <= 0x27) {
    const i = d1 - 0x20;
    return { kind: "fader", strip: i, norm: Math.min(1, ((st.faderHi[i] << 7) | d2) / 16383) };
  }
  if (d1 >= 0x40 && d1 <= 0x47) {
    // V-pot: 0x40 + n is rechtsom, n linksom.
    const delta = d2 & 0x40 ? d2 & 0x3f : -(d2 & 0x3f);
    return { kind: "vpot", strip: d1 - 0x40, delta };
  }
  if (d1 === 0x0f) {
    st.zone = d2;
    return null;
  }
  if (d1 === 0x2f) {
    const port = d2 & 0x0f;
    const down = (d2 & 0x40) !== 0;
    if (st.zone <= 7) {
      const k = HUI_STRIP_PORT[port];
      if (!k) return null;
      if (k === "touch") return { kind: "touch", strip: st.zone, on: down };
      return { kind: "strip", strip: st.zone, key: k, down };
    }
    const k = HUI_ZONES[st.zone]?.[port];
    if (!k) return null;
    if (k === "bankL" || k === "bankR" || k === "chL" || k === "chR") {
      return down ? { kind: "bank", delta: (k.endsWith("L") ? -1 : 1) * (k.startsWith("bank") ? 8 : 1) } : null;
    }
    return { kind: "transport", key: k, down };
  }
  return null;
}

const HUI_LED: Record<string, [number, number]> = {
  play: [0x0e, 4], stop: [0x0e, 3], record: [0x0e, 5], loop: [0x0f, 3],
};

/** Een lampje op een HUI: zone kiezen, dan poort aan of uit. */
const huiLed = (zone: number, port: number, on: boolean) => [[0xb0, 0x0c, zone], [0xb0, 0x2c, port | (on ? 0x40 : 0)]];

export function huiOut(prev: SurfaceView | null, next: SurfaceView, touched: Set<number>): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < 8; i++) {
    const a = prev ? (prev.strips[i] ?? EMPTY) : undefined;
    const s = next.strips[i] ?? EMPTY;
    if (!touched.has(i) && (!a || fader14(a.fader) !== fader14(s.fader))) {
      const v = s.empty ? 0 : fader14(s.fader);
      out.push([0xb0, i, v >> 7], [0xb0, 0x20 + i, v & 0x7f]);
    }
    if (!a || a.select !== s.select) out.push(...huiLed(i, 1, s.select));
    if (!a || a.mute !== s.mute) out.push(...huiLed(i, 2, s.mute));
    if (!a || a.solo !== s.solo) out.push(...huiLed(i, 3, s.solo));
    if (!a || a.rec !== s.rec) out.push(...huiLed(i, 7, s.rec));
    const nm = fit(s.empty ? "" : shortName(s.name, 4), 4);
    const pnm = a ? fit(a.empty ? "" : shortName(a.name, 4), 4) : null;
    if (nm !== pnm) out.push([0xf0, 0, 0, 0x66, 0x05, 0x00, 0x10, i, ...[...nm].map((c) => c.charCodeAt(0)), 0xf7]);
  }
  const l = (k: string, on: boolean, was: boolean | undefined) => {
    if (prev === null || on !== was) out.push(...huiLed(HUI_LED[k][0], HUI_LED[k][1], on));
  };
  l("play", next.playing, prev?.playing);
  l("stop", !next.playing, prev ? !prev.playing : undefined);
  l("record", next.recording, prev?.recording);
  l("loop", next.loop, prev?.loop);
  return out;
}

/** HUI wil elke seconde een ping, anders gaat hij offline. */
export const HUI_PING = [0x90, 0x00, 0x00];

export function surfaceIn(p: Protocol, st: HuiState, b: number[]): SurfaceIn | null {
  return p === "mcu" ? mcuIn(b) : huiIn(st, b);
}
export function surfaceOut(p: Protocol, prev: SurfaceView | null, next: SurfaceView, touched: Set<number>): number[][] {
  return p === "mcu" ? mcuOut(prev, next, touched) : huiOut(prev, next, touched);
}

/** De tijd voor het MCU-display: maat, tel, sub en ticks (BBT), rechts uitgelijnd. */
export function bbtText(bar: number, beat: number, sub: number, ticks: number): string {
  const p = (n: number, w: number) => String(Math.max(0, Math.floor(n))).padStart(w, " ");
  return `${p(bar, 3)}${p(beat, 2)}${p(sub, 2)}${String(Math.floor(ticks)).padStart(3, "0")}`;
}
