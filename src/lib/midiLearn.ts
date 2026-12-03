// MIDI learn: een knop of commando aan een bericht van een controller hangen, net zo
// makkelijk als een toets (docs/midi.md, "Bediening"). Geen browser en geen React hier, zodat
// het rekenwerk na te rekenen is (scripts/verify-midilearn.ts in verify:theory).
//
// - **Bronnen**: CC (7 bit), CC 14 bit (MSB 0-31 plus LSB 32-63), NRPN (CC 99/98 kiest, 6/38
//   zet, 96/97 een stap), pitch bend en noten. `Decoder` maakt van ruwe bytes gebeurtenissen.
// - **Modus**: absoluut, of relatief in de drie gangbare vormen van draaiknoppen zonder eind:
//   two's complement (1 = +1, 127 = -1), binary offset (65 = +1, 63 = -1) en sign magnitude
//   (1 = +1, 65 = -1). `guessMode` herkent het uit de eerste waarden (een fader of potmeter
//   stuurt nooit twee keer achter elkaar hetzelfde, een draaiknop zonder eind wel).
// - **Pickup** (soft takeover): een fader neemt een parameter pas over als hij erlangs komt.

export type MidiSource =
  | { kind: "cc"; ch: number; cc: number }
  | { kind: "cc14"; ch: number; cc: number }
  | { kind: "nrpn"; ch: number; param: number }
  | { kind: "pb"; ch: number }
  | { kind: "note"; ch: number; note: number };

export type MidiMode = "abs" | "rel2" | "relBin" | "relSign";

/** Wat een koppeling bedient: een commando, of een parameter (los van het project, zie ParamTarget). */
export type MidiTarget = { type: "cmd"; cmd: string } | { type: "param"; param: ParamTarget };

/**
 * Een parameter zonder spoor-id's, zodat een koppeling in elk project werkt: het geselecteerde
 * spoor, het spoor op plek `pos` (0 is het eerste), de master, of het stuk zelf (tempo).
 * `slot` is de send (key "send") of de insert (key "fx", met `param` de schuif van dat effect).
 */
export interface ParamTarget {
  scope: "sel" | "pos" | "master" | "song";
  pos?: number;
  key: "volume" | "pan" | "send" | "fx" | "tempo";
  slot?: number;
  param?: string;
}

export interface MidiBinding {
  id: string;
  /** De naam van de ingang (zo komt hij terug als je hem opnieuw aansluit). */
  port: string;
  src: MidiSource;
  mode: MidiMode;
  target: MidiTarget;
  /** Pickup voor absolute bronnen (standaard aan). */
  pickup?: boolean;
}

/** Een gebeurtenis van een controller. */
export type MidiEvent =
  | { kind: "value"; port: string; src: MidiSource; raw: number; bits: 7 | 14; t: number }
  /** NRPN-stap (96/97): +1 of -1. */
  | { kind: "step"; port: string; src: MidiSource; delta: number; t: number }
  | { kind: "note"; port: string; src: MidiSource; vel: number; t: number }
  | { kind: "transport"; port: string; what: "start" | "continue" | "stop"; t: number }
  /** MIDI Machine Control (sysex F0 7F .. 06 cmd F7): 1 stop, 2 play, 4 vooruit, 5 terug, 6 opnemen, 9 pauze. */
  | { kind: "mmc"; port: string; cmd: number; t: number };

export const sameSource = (a: MidiSource, b: MidiSource) => {
  if (a.kind !== b.kind || a.ch !== b.ch) return false;
  if (a.kind === "cc" || a.kind === "cc14") return a.cc === (b as typeof a).cc;
  if (a.kind === "nrpn") return a.param === (b as typeof a).param;
  if (a.kind === "note") return a.note === (b as typeof a).note;
  return true;
};

/** Hoe een bron er in een label uitziet: "CC 7", "CC 1/33", "NRPN 300", "PB", "C3". Kanaal 1 laten we weg. */
export function sourceLabel(s: MidiSource): string {
  const ch = s.ch ? ` ·${s.ch + 1}` : "";
  switch (s.kind) {
    case "cc":
      return `CC ${s.cc}${ch}`;
    case "cc14":
      return `CC ${s.cc}/${s.cc + 32}${ch}`;
    case "nrpn":
      return `NRPN ${s.param}${ch}`;
    case "pb":
      return `PB${ch}`;
    case "note":
      return `${noteName(s.note)}${ch}`;
  }
}

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** Middelste C (60) is C3, zoals de meeste DAW's het noemen. */
export const noteName = (n: number) => `${NAMES[n % 12]}${Math.floor(n / 12) - 2}`;

// ---------------------------------------------------------------- decoderen

interface ChState {
  msb: Map<number, number>;
  lsb: Map<number, number>;
  /** Welke CC's een LSB-partner hebben gestuurd (dan zijn ze 14 bit). */
  paired: Set<number>;
  nrpn: number | null;
  nrpnMsb: number;
  dataMsb: number;
}

/** Per poort de stand die nodig is om 14 bit en NRPN te lezen. */
export class Decoder {
  private ch = new Map<string, ChState>();

  private st(port: string, ch: number): ChState {
    const k = `${port}\u0000${ch}`;
    let s = this.ch.get(k);
    if (!s) this.ch.set(k, (s = { msb: new Map(), lsb: new Map(), paired: new Set(), nrpn: null, nrpnMsb: 0, dataMsb: 0 }));
    return s;
  }

  /** Ruwe bytes van een poort naar gebeurtenissen (soms nul, soms twee: 7 en 14 bit tegelijk). */
  feed(port: string, b: number[], t = 0): MidiEvent[] {
    const [status, d1 = 0, d2 = 0] = b;
    if (status === 0xfa) return [{ kind: "transport", port, what: "start", t }];
    if (status === 0xfb) return [{ kind: "transport", port, what: "continue", t }];
    if (status === 0xfc) return [{ kind: "transport", port, what: "stop", t }];
    // De motor geeft MMC door als [F0, 06, commando].
    if (status === 0xf0 && d1 === 0x06) return [{ kind: "mmc", port, cmd: d2, t }];
    if (status >= 0xf0) return [];
    const type = status & 0xf0;
    const ch = status & 0x0f;
    if (type === 0x90 || type === 0x80) {
      return [{ kind: "note", port, src: { kind: "note", ch, note: d1 }, vel: type === 0x80 ? 0 : d2, t }];
    }
    if (type === 0xe0) return [{ kind: "value", port, src: { kind: "pb", ch }, raw: (d2 << 7) | d1, bits: 14, t }];
    if (type !== 0xb0) return [];
    const s = this.st(port, ch);
    const cc = d1;
    const v = d2;
    // NRPN: 99 kiest het hoge deel van de parameter, 98 het lage; 6 en 38 zetten, 96/97 een stap.
    if (cc === 99) {
      s.nrpnMsb = v;
      return [];
    }
    if (cc === 98) {
      s.nrpn = (s.nrpnMsb << 7) | v;
      return [];
    }
    if (cc === 101 || cc === 100) {
      // RPN: dan is het geen NRPN meer.
      s.nrpn = null;
      return [];
    }
    if (s.nrpn !== null && (cc === 6 || cc === 38 || cc === 96 || cc === 97)) {
      const src: MidiSource = { kind: "nrpn", ch, param: s.nrpn };
      if (cc === 96 || cc === 97) return [{ kind: "step", port, src, delta: cc === 96 ? 1 : -1, t }];
      if (cc === 6) {
        s.dataMsb = v;
        return [{ kind: "value", port, src, raw: v << 7, bits: 14, t }];
      }
      return [{ kind: "value", port, src, raw: (s.dataMsb << 7) | v, bits: 14, t }];
    }
    const out: MidiEvent[] = [];
    if (cc < 32) {
      s.msb.set(cc, v);
      out.push({ kind: "value", port, src: { kind: "cc", ch, cc }, raw: v, bits: 7, t });
      if (s.paired.has(cc)) out.push({ kind: "value", port, src: { kind: "cc14", ch, cc }, raw: (v << 7) | (s.lsb.get(cc) ?? 0), bits: 14, t });
    } else if (cc < 64 && s.msb.has(cc - 32)) {
      const m = cc - 32;
      s.lsb.set(m, v);
      s.paired.add(m);
      out.push({ kind: "value", port, src: { kind: "cc14", ch, cc: m }, raw: (s.msb.get(m)! << 7) | v, bits: 14, t });
    } else {
      out.push({ kind: "value", port, src: { kind: "cc", ch, cc }, raw: v, bits: 7, t });
    }
    return out;
  }
}

// ---------------------------------------------------------------- relatief

/** De stap (in tikken) die een relatieve waarde betekent. */
export function relDelta(v: number, mode: MidiMode): number {
  switch (mode) {
    case "rel2":
      return v < 64 ? v : v - 128;
    case "relBin":
      return v - 64;
    case "relSign":
      return v & 0x40 ? -(v & 0x3f) : v & 0x3f;
    default:
      return 0;
  }
}

/**
 * De modus uit de eerste waarden van een CC. Twee keer achter elkaar dezelfde waarde komt van een
 * draaiknop zonder eind (die stuurt "+1, +1, +1"); een fader of potmeter stuurt dat nooit. Dan
 * kiest de plek van de waarden de vorm: rond 64 is binary offset, laag en rond 65 is sign
 * magnitude, laag en hoog (127) two's complement. Alleen rechtsom ("1, 1, 1") kan two's complement
 * of sign magnitude zijn: dan two's complement, de meest gebruikte.
 */
export function guessMode(values: number[]): MidiMode {
  if (values.length < 2) return "abs";
  let repeats = 0;
  for (let i = 1; i < values.length; i++) if (values[i] === values[i - 1]) repeats++;
  const near = (v: number, c: number, r: number) => Math.abs(v - c) <= r;
  const all = (f: (v: number) => boolean) => values.every(f);
  const small = 15;
  // Geen herhaling en een glijdende reeks: een fader.
  if (repeats === 0) {
    // Een knop die afwisselend +1 en -1 geeft herhaalt niet, maar springt ver.
    const jumpy = values.slice(1).every((v, i) => Math.abs(v - values[i]) > 40);
    if (!jumpy) return "abs";
  }
  if (all((v) => near(v, 64, small) && v !== 64)) return "relBin";
  if (all((v) => (v >= 1 && v <= small) || (v >= 65 && v <= 64 + small)) && values.some((v) => v >= 65)) return "relSign";
  if (all((v) => (v >= 1 && v <= small) || v >= 128 - small)) return "rel2";
  return "abs";
}

// ---------------------------------------------------------------- pickup

export interface Pickup {
  /** De controller heeft de parameter overgenomen. */
  picked: boolean;
  /** De vorige stand van de controller (0..1), om te zien of hij langs de waarde ging. */
  prev: number | null;
  /** Wat wij het laatst zetten: wijkt de parameter daarvan af, dan zette iets anders hem. */
  sent: number | null;
}

export const freshPickup = (): Pickup => ({ picked: false, prev: null, sent: null });

/**
 * Mag een absolute stand `ctl` (0..1) de parameter (nu `param`, 0..1) zetten? Pas als hij er
 * dichtbij is of er langs ging. Zet daarna iets anders de parameter (muis, automation, een
 * ander project), dan moet de controller hem opnieuw oppakken.
 */
export function pickupAllows(p: Pickup, ctl: number, param: number, tol = 0.02): boolean {
  if (p.sent !== null && Math.abs(param - p.sent) > tol) p.picked = false;
  if (!p.picked) {
    const crossed = p.prev !== null && (p.prev - param) * (ctl - param) <= 0;
    if (Math.abs(ctl - param) <= tol || crossed) p.picked = true;
  }
  p.prev = ctl;
  if (p.picked) p.sent = ctl;
  return p.picked;
}

// ---------------------------------------------------------------- toepassen

export type Apply =
  /** Een commando uitvoeren. */
  | { kind: "cmd"; cmd: string }
  /** Een parameter op een stand (0..1) zetten. */
  | { kind: "set"; param: ParamTarget; norm: number }
  /** Een parameter een stukje verzetten (0..1-schaal). */
  | { kind: "nudge"; param: ParamTarget; delta: number };

/** Hoe groot een tik van een draaiknop zonder eind is, op de 0..1-schaal. */
export const REL_STEP = 1 / 200;

/**
 * Wat een gebeurtenis met een koppeling doet. `state` per koppeling onthoudt pickup en of een
 * knop (CC als drukknop) al ingedrukt was. `current` geeft de stand van een parameter (0..1)
 * of null als hij er niet is.
 */
export function applyEvent(
  b: MidiBinding,
  e: MidiEvent,
  state: { pickup: Pickup; down: boolean; toggled: boolean },
  current: (p: ParamTarget) => number | null,
): Apply | null {
  if (e.kind === "transport" || e.kind === "mmc" || (b.port !== "*" && e.port !== b.port) || !sameSource(b.src, e.src)) return null;
  const t = b.target;
  if (t.type === "cmd") {
    // Een noot of een CC als knop: bij indrukken (boven de helft), niet bij loslaten.
    const cmd: Apply = { kind: "cmd", cmd: t.cmd };
    if (e.kind === "step") return cmd;
    if (e.kind === "note") return e.vel > 0 ? cmd : null;
    // Een draaiknop zonder eind: elke tik (zoomen, door sporen stappen).
    if (b.mode !== "abs") return relDelta(e.raw, b.mode) !== 0 ? cmd : null;
    const down = e.raw >= (e.bits === 14 ? 8192 : 64);
    const was = state.down;
    state.down = down;
    return down && !was ? cmd : null;
  }
  const param = t.param;
  if (e.kind === "note") {
    // Een noot op een parameter: wisselt tussen boven en onder.
    if (e.vel === 0) return null;
    state.toggled = !state.toggled;
    return { kind: "set", param, norm: state.toggled ? 1 : 0 };
  }
  if (e.kind === "step") return { kind: "nudge", param, delta: e.delta * REL_STEP };
  if (b.mode !== "abs" && e.bits === 7) {
    const d = relDelta(e.raw, b.mode);
    return d ? { kind: "nudge", param, delta: d * REL_STEP } : null;
  }
  const norm = e.raw / (e.bits === 14 ? 16383 : 127);
  if (b.pickup !== false) {
    const now = current(param);
    if (now !== null && !pickupAllows(state.pickup, norm, now)) return null;
  }
  return { kind: "set", param, norm };
}

/** Een bron die je tijdens het leren hoort: een noot pas bij indrukken, NRPN, 14 bit boven 7 bit. */
export function learnSource(events: MidiEvent[]): { port: string; src: MidiSource } | null {
  let best: { port: string; src: MidiSource } | null = null;
  for (const e of events) {
    if (e.kind === "transport" || e.kind === "mmc") continue;
    if (e.kind === "note" && e.vel === 0) continue;
    const rank = (s: MidiSource) => (s.kind === "nrpn" ? 3 : s.kind === "cc14" ? 2 : 1);
    if (!best || rank(e.src) > rank(best.src)) best = { port: e.port, src: e.src };
  }
  return best;
}

// ---------------------------------------------------------------- labels

const KEY_SHORT: Record<ParamTarget["key"], string> = { volume: "Vol", pan: "Pan", send: "Send", fx: "FX", tempo: "Tempo" };

/** Een korte naam voor een doel, voor het label en de lijst: "T3 Vol", "Sel Pan", "Master Vol", "Tempo". */
export function targetLabel(t: MidiTarget, cmdName: (c: string) => string = (c) => c): string {
  if (t.type === "cmd") return cmdName(t.cmd);
  const p = t.param;
  if (p.key === "tempo") return "Tempo";
  const who = p.scope === "sel" ? "Sel" : p.scope === "master" ? "Master" : `T${(p.pos ?? 0) + 1}`;
  const what = p.key === "send" ? `Send ${(p.slot ?? 0) + 1}` : p.key === "fx" ? `FX ${(p.slot ?? 0) + 1} ${p.param ?? ""}`.trim() : KEY_SHORT[p.key];
  return `${who} ${what}`;
}

export const MODE_NAMES: Record<MidiMode, string> = {
  abs: "Absolute",
  rel2: "Relative (2's complement)",
  relBin: "Relative (binary offset)",
  relSign: "Relative (sign magnitude)",
};

/** Wat er niet naar instrumenten mag: noten en CC's die aan iets hangen. */
export function swallowList(bindings: MidiBinding[], portId: (name: string) => number | null) {
  const out: { port: number; kind: "note" | "cc"; channel: number; number: number }[] = [];
  for (const b of bindings) {
    const port = portId(b.port);
    if (port === null) continue;
    if (b.src.kind === "note") out.push({ port, kind: "note", channel: b.src.ch, number: b.src.note });
    else if (b.src.kind === "cc") out.push({ port, kind: "cc", channel: b.src.ch, number: b.src.cc });
    else if (b.src.kind === "cc14") {
      out.push({ port, kind: "cc", channel: b.src.ch, number: b.src.cc });
      out.push({ port, kind: "cc", channel: b.src.ch, number: b.src.cc + 32 });
    }
  }
  return out;
}
