"use client";

// MIDI-bediening in de app (docs/midi.md, "Bediening"): haalt elke ~15 ms op wat de motor van
// de ingangen kreeg (engine_midi_poll), leert koppelingen in de MIDI-stand van de mapping,
// voert koppelingen uit (commando's en parameters, via dezelfde aanraak-weg als de muis zodat
// automation-schrijven meedoet), stuurt Mackie Control en HUI aan, volgt desgewenst een externe
// klok, en geeft de motor door wat hij moet inslikken en naar buiten sturen. Alleen in het
// hoofdvenster van de app; de studio meldt zich via controlHost.ts.

import { useEffect, useSyncExternalStore } from "react";
import { engine, hasEngine, type MidiOutPort, type MidiPort } from "@/lib/engine";
import { runCommand } from "@/lib/appMenu";
import { controlHost, type HostStrip } from "@/lib/controlHost";
import { setTouchProbe, splitId, touchEnd, touchMove, touchStart } from "@/lib/autoLive";
import { EFFECTS, type Effect, type ParamSpec } from "@/lib/effects";
import {
  applyEvent,
  Decoder,
  freshPickup,
  guessMode,
  learnSource,
  sameSource,
  swallowList,
  type MidiBinding,
  type MidiEvent,
  type MidiTarget,
  type ParamTarget,
  type Pickup,
} from "@/lib/midiLearn";
import { normOf, valueOf } from "@/lib/midiParams";
import { hasNoteListeners, noteIn } from "@/lib/noteInput";
import { activeSet, addBinding, readMidiMap, subscribeMidiMap, updateBinding, type MidiSet } from "@/lib/midiMap";
import { bbtText, HUI_PING, huiState, surfaceIn, surfaceOut, type HuiState, type SurfaceIn, type SurfaceView } from "@/lib/surface";
import type { CommandId } from "@/lib/hotkeys";

// ---------------------------------------------------------------- de leerstand (gedeeld met Hotkeys.tsx)

interface LearnState {
  /** De MIDI-stand van de mapping staat aan. */
  on: boolean;
  /** Waar de volgende beweging aan gaat hangen. */
  target: MidiTarget | null;
  /** Wat er net geleerd is (voor de balk onderin). */
  last: MidiBinding | null;
}
let learn: LearnState = { on: false, target: null, last: null };
const learnListeners = new Set<() => void>();
function setLearn(p: Partial<LearnState>) {
  learn = { ...learn, ...p };
  learnListeners.forEach((l) => l());
}
export const midiLearn = {
  get: () => learn,
  subscribe: (l: () => void) => {
    learnListeners.add(l);
    return () => void learnListeners.delete(l);
  },
  setOn: (on: boolean) => {
    if (typeof document !== "undefined") document.documentElement.classList.toggle("midimap", on);
    setLearn({ on, target: null, last: null });
  },
  listen: (target: MidiTarget | null) => setLearn({ target, last: null }),
};
export const useMidiLearn = () => useSyncExternalStore(midiLearn.subscribe, midiLearn.get, midiLearn.get);
export const useMidiMap = () => useSyncExternalStore(subscribeMidiMap, readMidiMap, readMidiMap);

// ---------------------------------------------------------------- ingangen en uitgangen (voor Setup)

export interface MidiStatus {
  inputs: MidiPort[];
  outputs: MidiOutPort[];
  clocks: [string, number][];
  mtc: [string, number][];
}
let status: MidiStatus = { inputs: [], outputs: [], clocks: [], mtc: [] };
const statusListeners = new Set<() => void>();
const setStatus = (s: Partial<MidiStatus>) => {
  status = { ...status, ...s };
  statusListeners.forEach((l) => l());
};
export const midiStatusNow = () => status;
export const useMidiStatus = () =>
  useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => void statusListeners.delete(l);
    },
    () => status,
    () => status,
  );

// ---------------------------------------------------------------- parameters vinden

/** Een parameter in de studio van nu: zijn id (zoals autoLive), waarde, schaal en hoe hij gezet wordt. */
interface Resolved {
  id: string | null;
  key: ParamTarget["key"];
  value: number;
  spec?: ParamSpec;
  set(v: number): void;
}

function stripOf(p: ParamTarget, strips: HostStrip[]): HostStrip | null {
  const h = controlHost();
  if (!h) return null;
  if (p.scope === "master") return h.master();
  if (p.scope === "sel") return strips.find((x) => x.selected) ?? null;
  return strips[p.pos ?? 0] ?? null;
}

export function resolveParam(p: ParamTarget): Resolved | null {
  const h = controlHost();
  if (!h) return null;
  if (p.key === "tempo") return { id: null, key: "tempo", value: h.tempo(), set: (v) => h.setTempo(v) };
  const st = stripOf(p, h.strips());
  if (!st) return null;
  const owner = st.id;
  if (p.key === "volume") return { id: `${owner}|volume`, key: "volume", value: st.db, set: (v) => h.act({ kind: "db", id: owner, value: Math.round(v * 10) / 10 }) };
  if (p.key === "pan") {
    if (st.pan === null) return null;
    return { id: `${owner}|pan`, key: "pan", value: st.pan, set: (v) => h.act({ kind: "pan", id: owner, value: Math.round(v * 100) / 100 }) };
  }
  if (p.key === "send") {
    const x = st.sends?.[p.slot ?? 0];
    if (!x) return null;
    return { id: `${owner}|send:${x.id}`, key: "send", value: x.db, set: (v) => h.sendDb(owner, x.id, Math.round(v * 10) / 10) };
  }
  const fx = st.inserts?.[p.slot ?? 0];
  if (!fx || fx.type === "plugin") return null;
  const specs = EFFECTS[fx.type as keyof typeof EFFECTS] ?? [];
  const spec = specs.find((s) => s.key === p.param) ?? specs[0];
  if (!spec) return null;
  return {
    id: `${owner}|fx:${fx.id}:${spec.key}`,
    key: "fx",
    value: fx.params[spec.key] ?? spec.def,
    spec,
    set: (v) => h.act({ kind: "fxSet", id: owner, fx: fx.id, effect: { ...fx, params: { ...fx.params, [spec.key]: v } } as Effect }),
  };
}

/** Van het id van een knop (`<spoor>|volume`, `|pan`, `|send:<id>`, `|fx:<id>:<param>`) naar een parameter zonder spoor-id. */
export function paramFromId(id: string): ParamTarget | null {
  const h = controlHost();
  if (!h) return null;
  const [owner, key] = splitId(id);
  const strips = h.strips();
  const pos = strips.findIndex((x) => x.id === owner);
  const st = owner === "__master" ? h.master() : strips[pos];
  if (!st) return null;
  const where: Pick<ParamTarget, "scope" | "pos"> = owner === "__master" ? { scope: "master" } : { scope: "pos", pos };
  if (key === "volume" || key === "pan") return { ...where, key };
  if (key.startsWith("send:")) {
    const slot = st.sends?.findIndex((x) => x.id === key.slice(5)) ?? -1;
    return slot < 0 ? null : { ...where, key: "send", slot };
  }
  if (key.startsWith("fx:")) {
    const [, fxId, param] = key.split(":");
    const slot = st.inserts?.findIndex((x) => x.id === fxId) ?? -1;
    return slot < 0 ? null : { ...where, key: "fx", slot, param };
  }
  return null;
}

/** Het id van de knop waar een koppeling nu naar wijst (voor het label bij die knop). */
export function idOfTarget(t: MidiTarget): string | null {
  if (t.type === "cmd") return null;
  if (t.param.key === "tempo") return "__song|tempo";
  return resolveParam(t.param)?.id ?? null;
}

// ---------------------------------------------------------------- de runtime

/** Een parameter zetten zoals de muis: aanraken (automation), anders het project. Loslaten na een pauze. */
const touching = new Map<string, ReturnType<typeof setTimeout>>();
/** Faders van een paneel die vastgehouden worden: die laten we pas los bij loslaten. */
const held = new Set<string>();
function setParam(r: Resolved, v: number) {
  if (!r.id) return r.set(v);
  const id = r.id;
  if (!touching.has(id)) touchStart(id, r.value);
  clearTimeout(touching.get(id));
  touching.set(
    id,
    setTimeout(() => {
      if (held.has(id)) return;
      touching.delete(id);
      touchEnd(id);
    }, 300),
  );
  if (!touchMove(id, v)) r.set(v);
}

interface Live {
  dec: Decoder;
  states: Map<string, { pickup: Pickup; down: boolean; toggled: boolean }>;
  ports: Map<number, string>;
  /** Leren: de bron die we net hoorden en de waarden ervan, om de modus te raden. */
  learning: { binding: MidiBinding; values: number[]; until: number } | null;
  surfaces: Map<string, { prev: SurfaceView | null; hui: HuiState; touched: Set<number>; bank: number; outOpen: boolean; assign: "pan" | "send" }>;
}

function runCmd(cmd: string) {
  // Zoals de menubalk: werkt in Edit en Mix, en de vensters van Tools en Setup.
  runCommand(`cmd:${cmd as CommandId}`);
}

function execute(e: MidiEvent, set: MidiSet, live: Live) {
  for (const b of set.bindings) {
    let st = live.states.get(b.id);
    if (!st) live.states.set(b.id, (st = { pickup: freshPickup(), down: false, toggled: false }));
    const r0 = b.target.type === "param" ? resolveParam(b.target.param) : null;
    const a = applyEvent(b, e, st, () => (r0 ? normOf(r0.key, r0.value, r0.spec) : null));
    if (!a) continue;
    if (a.kind === "cmd") runCmd(a.cmd);
    else {
      const r = r0;
      if (!r) continue;
      const norm = a.kind === "set" ? a.norm : normOf(r.key, r.value, r.spec) + a.delta;
      setParam(r, valueOf(r.key, norm, r.spec));
    }
  }
}

const MMC: Record<number, string> = { 1: "stop", 2: "play", 3: "play", 4: "toStart", 5: "toStart", 6: "record", 9: "stop" };

function surfaceView(live: Live["surfaces"] extends Map<string, infer S> ? S : never): SurfaceView | null {
  const h = controlHost();
  if (!h) return null;
  const strips = h.strips().slice(live.bank, live.bank + 8);
  const t = h.transport();
  const pos = h.bbt();
  const m = h.master();
  return {
    strips: strips.map((x) => ({
      name: x.name,
      fader: normOf("volume", x.db),
      vpot: live.assign === "send" ? (x.sends?.[0] ? normOf("send", x.sends[0].db) * 2 - 1 : -1) : (x.pan ?? 0),
      rec: !!x.armed,
      solo: x.soloed,
      mute: x.muted,
      select: !!x.selected,
    })),
    master: m ? normOf("volume", m.db) : 0,
    playing: t.playing,
    recording: t.recording,
    loop: t.loop,
    click: t.click,
    time: bbtText(pos.bar, pos.beat, 1, pos.tick),
    assign: live.assign,
  };
}

function onSurface(x: SurfaceIn, sf: Live["surfaces"] extends Map<string, infer S> ? S : never, input: string) {
  const h = controlHost();
  if (!h) return;
  const strips = h.strips();
  const stripAt = (i: number) => (i === 8 ? h.master() : strips[sf.bank + i]);
  switch (x.kind) {
    case "fader": {
      const st = stripAt(x.strip);
      if (!st) return;
      const r = resolveParam(x.strip === 8 ? { scope: "master", key: "volume" } : { scope: "pos", pos: sf.bank + x.strip, key: "volume" });
      if (r) setParam(r, valueOf("volume", x.norm));
      return;
    }
    case "touch": {
      const st = stripAt(x.strip);
      if (x.on) sf.touched.add(x.strip);
      else sf.touched.delete(x.strip);
      if (!st) return;
      const id = `${st.id}|volume`;
      if (x.on) {
        held.add(id);
        touchStart(id, st.db);
        touching.set(id, setTimeout(() => {}, 0));
      } else {
        held.delete(id);
        clearTimeout(touching.get(id));
        touching.delete(id);
        touchEnd(id);
        // Het paneel krijgt de stand van nu terug (ook als de lijn hem anders zet).
        sf.prev = sf.prev && { ...sf.prev, strips: sf.prev.strips.map((s, i) => (i === x.strip ? { ...s, fader: -1 } : s)) };
      }
      return;
    }
    case "vpot": {
      const pos = sf.bank + x.strip;
      const r = resolveParam(sf.assign === "send" ? { scope: "pos", pos, key: "send", slot: 0 } : { scope: "pos", pos, key: "pan" });
      if (r) setParam(r, valueOf(r.key, normOf(r.key, r.value) + x.delta / 64));
      return;
    }
    case "jog":
      runCmd(x.delta > 0 ? "zoomIn" : "zoomOut");
      return;
    case "strip": {
      if (!x.down) return;
      const st = stripAt(x.strip);
      if (!st) return;
      if (x.key === "mute") h.act({ kind: "mute", id: st.id });
      else if (x.key === "solo") h.act({ kind: "solo", id: st.id });
      else if (x.key === "rec") h.act({ kind: "arm", id: st.id });
      else if (x.key === "select") h.select(st.id);
      else if (x.key === "vpot" && sf.assign === "pan") h.act({ kind: "pan", id: st.id, value: 0 });
      return;
    }
    case "transport": {
      if (!x.down) return;
      const map: Partial<Record<string, string>> = {
        play: "play", stop: "stop", record: "record", loop: "loop", click: "click", undo: "undo", redo: "redo",
        rewind: "toStart", toStart: "toStart", zoom: "zoomIn", up: "zoomIn", down: "zoomOut",
      };
      if (x.key === "play") return h.play();
      if (x.key === "stop") return h.stop();
      const c = map[x.key];
      if (c) runCmd(c);
      return;
    }
    case "bank": {
      const n = h.strips().length;
      sf.bank = Math.max(0, Math.min(Math.max(0, n - 1), sf.bank + x.delta));
      return;
    }
    case "assign":
      sf.assign = x.what;
      return;
    case "ping":
      return;
  }
  void input;
}

/** Hoort bij de studio: één keer in het hoofdvenster van de app (HotkeysProvider). */
export function MidiControl() {
  useEffect(() => {
    if (!hasEngine()) return;
    let alive = true;
    let main = true;
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => void (main = getCurrentWindow().label === "main"))
      .catch(() => {});
    const live: Live = { dec: new Decoder(), states: new Map(), ports: new Map(), learning: null, surfaces: new Map() };
    let lastControl = "";
    let lastOut = "";
    let tick = 0;
    let failing = 0;

    // Voor de headless proeven (.qa-out/site/midilearn.mjs): de studio zoals MIDI hem ziet.
    if (process.env.NODE_ENV !== "production") (window as unknown as { __midiHost: typeof controlHost }).__midiHost = controlHost;
    // MIDI learn: een knop aanraken in de MIDI-stand kiest hem.
    setTouchProbe((id) => {
      if (!learn.on) return false;
      const p = paramFromId(id);
      if (p) midiLearn.listen({ type: "param", param: p });
      return true;
    });

    const portId = (name: string) => {
      for (const [k, v] of live.ports) if (v === name) return k;
      return null;
    };

    const sync = () => {
      const set = activeSet();
      const control = JSON.stringify([
        swallowList(set.bindings.filter((b) => b.port !== "*"), portId),
        [...set.controlPorts, ...set.surfaces.map((x) => x.input)],
        learn.on && !!learn.target,
      ]);
      if (control !== lastControl) {
        lastControl = control;
        const [sw, cp, l] = JSON.parse(control);
        void engine.midiControl(sw, cp, l).catch(() => (lastControl = ""));
      }
      const out = JSON.stringify(set.out);
      if (out !== lastOut || tick % 200 === 0) {
        lastOut = out;
        void engine.midiOutConfig(set.out).catch(() => (lastOut = ""));
      }
    };

    const refreshPorts = async () => {
      try {
        const [inputs, outputs] = await Promise.all([engine.midiPorts(), engine.midiOutputs()]);
        live.ports = new Map(inputs.filter((p) => p.id !== undefined).map((p) => [p.id!, p.name]));
        // Een paneel waarvan de uitgang (weer) verschijnt krijgt alles opnieuw.
        for (const sf of activeSet().surfaces) {
          const st = live.surfaces.get(sf.input);
          const open = outputs.some((o) => o.name === sf.output && o.open);
          if (st && open && !st.outOpen) st.prev = null;
          if (st) st.outOpen = open;
        }
        setStatus({ inputs, outputs });
        failing = 0;
      } catch {
        failing++;
      }
    };

    const drive = () => {
      const set = activeSet();
      for (const cfg of set.surfaces) {
        let st = live.surfaces.get(cfg.input);
        if (!st) live.surfaces.set(cfg.input, (st = { prev: null, hui: huiState(), touched: new Set(), bank: 0, outOpen: true, assign: "pan" }));
        if (!st.outOpen) continue;
        const v = surfaceView(st);
        if (!v) continue;
        const msgs = surfaceOut(cfg.protocol, st.prev, v, st.touched);
        st.prev = v;
        for (const m of msgs) void engine.midiSend(cfg.output, m).catch(() => {});
        if (cfg.protocol === "hui" && tick % 60 === 0) void engine.midiSend(cfg.output, HUI_PING).catch(() => {});
      }
      for (const k of [...live.surfaces.keys()]) if (!set.surfaces.some((x) => x.input === k)) live.surfaces.delete(k);
    };

    const poll = async () => {
      if (!alive) return;
      tick++;
      if (!main) return void setTimeout(poll, 1000);
      try {
        if (tick % 60 === 1 || live.ports.size === 0) await refreshPorts();
        sync();
        const got = await engine.midiPoll();
        failing = 0;
        const set = activeSet();
        if (got.clocks.length || got.mtc.length || status.clocks.length || status.mtc.length) setStatus({ clocks: got.clocks, mtc: got.mtc });
        // Een externe klok volgen: het tempo.
        if (set.follow) {
          const c = got.clocks.find(([n]) => n === set.follow);
          const h = controlHost();
          if (c && h && Math.abs(h.tempo() - c[1]) > 0.3) h.setTempo(Math.round(c[1] * 10) / 10);
        }
        for (const raw of got.events) {
          const port = live.ports.get(raw.port) ?? (await engine.midiPorts().then((l) => l.find((p) => p.id === raw.port)?.name).catch(() => undefined)) ?? `#${raw.port}`;
          live.ports.set(raw.port, port);
          handle(port, raw.bytes, raw.ms, set);
        }
        if (live.learning && performance.now() > live.learning.until) live.learning = null;
        if (tick % 3 === 0) drive();
      } catch {
        failing++;
      }
      setTimeout(poll, failing ? Math.min(1000, 50 * failing) : 15);
    };

    const handle = (port: string, bytes: number[], ms: number, set: MidiSet) => {
      // Een aanslag voor de stapinvoer in de piano roll (noteInput.ts).
      if ((bytes[0] & 0xf0) === 0x90 && bytes[2] > 0 && hasNoteListeners()) noteIn(bytes[1], bytes[2], "midi");
      // Een bedieningspaneel: eerst het protocol.
      const sf = set.surfaces.find((x) => x.input === port);
      if (sf) {
        let st = live.surfaces.get(port);
        if (!st) live.surfaces.set(port, (st = { prev: null, hui: huiState(), touched: new Set(), bank: 0, outOpen: true, assign: "pan" }));
        const x = surfaceIn(sf.protocol, st.hui, bytes);
        if (x) onSurface(x, st, port);
        if (!learn.on) return;
      }
      const events = live.dec.feed(port, bytes, ms);
      for (const e of events) {
        // MMC (transportknoppen van veel keyboards) en de klok werken altijd.
        if (e.kind === "mmc") {
          const c = MMC[e.cmd];
          const h = controlHost();
          if (c === "play" && h) h.play();
          else if (c === "stop" && h) h.stop();
          else if (c) runCmd(c);
          continue;
        }
        if (e.kind === "transport") {
          if (set.follow === port) {
            const h = controlHost();
            if (e.what === "stop") h?.stop();
            else h?.play();
          }
          continue;
        }
        // Leren: de eerste beweging na het kiezen van een knop.
        if (learn.on && learn.target) {
          const src = learnSource([e]);
          if (!src) continue;
          const binding: MidiBinding = { id: crypto.randomUUID(), port: src.port, src: src.src, mode: "abs", target: learn.target };
          addBinding(binding);
          live.learning = { binding, values: [], until: performance.now() + 1500 };
          live.states.delete(binding.id);
          setLearn({ target: null, last: binding });
          if (e.kind === "value" && e.bits === 7) live.learning.values.push(e.raw);
          continue;
        }
        // Meteen na het leren: de modus raden uit de waarden die nog komen.
        const lb = live.learning;
        if (lb && learn.on && e.kind === "value" && e.port === lb.binding.port && sameSource(e.src, lb.binding.src)) {
          if (e.bits === 7 && lb.binding.target.type === "param") {
            lb.values.push(e.raw);
            const mode = guessMode(lb.values);
            if (mode !== lb.binding.mode) {
              lb.binding = { ...lb.binding, mode };
              updateBinding(lb.binding.id, { mode });
              setLearn({ last: lb.binding });
            }
          }
          continue;
        }
        if (learn.on) continue;
        execute(e, set, live);
      }
    };

    void poll();
    return () => {
      alive = false;
      setTouchProbe(null);
    };
  }, []);
  return null;
}
