// Exporteren (bounce): het stuk offline uitrekenen, sneller dan het duurt, met
// precies wat je bij afspelen hoort: de regions met hun fades en crossfades, per
// spoor het volume en de pan, demp en solo, en de master. De begeleiding en de
// klik gaan alleen mee als je dat kiest. Daarna een WAV, of een zip met de mix
// en elk spoor apart (stems).

import { trackCue } from "./cue";
import { withModulators } from "./modulators";
import type { Take } from "@/db/schema";
import { flatBars, tracksOf, type SongData } from "./song";
import { heardRegions, rateOf } from "./regions";
import { timeMap } from "./tempoMap";
import { decodedTake, scheduleRegion } from "./comp";
import { guideBar } from "./audio";
import { loadKitSamples, scheduleDrums } from "./drumPlay";
import { playsKit } from "./midi";
import { playedClips } from "./midiFx";
import { connectChain, keyInputs, type Effect } from "./effects";
import { loadKeyComp } from "./keyComp";
import { automateChannel, isActive, VOLUME, type Automation, type AutoWindow } from "./automation";
import { liveSends, routedInserts, routedKeys, sendersOf, type Send } from "./sends";
import { measureLoudness, type LoudTarget } from "./loudness";

export interface BounceOptions {
  song: SongData;
  takes: Take[];
  /** Van maat tot maat (de tweede telt niet mee). */
  from: number;
  to: number;
  sampleRate: number;
  /** Alleen voor de oude aanroepen; de export kiest het formaat zelf (exportJob.ts). */
  bits?: 16 | 24;
  chords: boolean;
  click: boolean;
  accent: boolean;
  /** Is dit kanaal te horen (demp en solo)? */
  audible(id: string): boolean;
  /** Seconden na het eind, zodat een uitklinkende noot niet afgekapt wordt. */
  tail: number;
  /** Een luidheidsdoel voor de mix: eerst meten, dan normaliseren (stems blijven zoals ze zijn). */
  loudness?: LoudTarget | null;
}

/** Wat het normaliseren deed: de luidheid en true peak van het bestand, en of het plafond het doel tegenhield. */
export interface LoudDone {
  lufs: number;
  truePeak: number;
  limited: boolean;
}

/**
 * Een limiter zonder vertraging (offline): de pieken onder `ceil` (lineair), met 5 ms
 * vooruitkijken en een zachte aanzet en loslating, zodat er geen tik komt.
 */
export function limitPeaks(ch: Float32Array[], sr: number, ceil: number) {
  const n = ch[0]?.length ?? 0;
  if (!n) return;
  const look = Math.max(1, Math.round(sr * 0.005));
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let p = 0;
    for (const c of ch) p = Math.max(p, Math.abs(c[i]));
    need[i] = p > ceil ? ceil / p : 1;
  }
  // Het minimum over [i - look, i + look] (wachtrij), daarna een gemiddelde over `look`:
  // zo begint het dempen vóór de piek en is het bij de piek zelf minstens zo diep.
  const mn = new Float32Array(n);
  const q: number[] = [];
  let head = 0;
  for (let j = 0; j < n + look; j++) {
    if (j < n) {
      while (q.length > head && need[q[q.length - 1]] >= need[j]) q.pop();
      q.push(j);
    }
    const i = j - look;
    if (i < 0) continue;
    while (q[head] < i - look) head++;
    mn[i] = need[q[head]];
  }
  const rel = Math.exp(-1 / (sr * 0.06));
  // Lopend gemiddelde over de laatste `look` waarden; vóór het begin telt 1 (niets dempen).
  let sum = look;
  let env = 1;
  for (let i = 0; i < n; i++) {
    sum += mn[i] - (i >= look ? mn[i - look] : 1);
    const avg = Math.min(mn[i], sum / look);
    env = Math.min(avg, env + (1 - env) * (1 - rel));
    for (const c of ch) c[i] *= env;
  }
}

/**
 * De mix op het luidheidsdoel zetten (in plaats): meten, versterken tot het doel, en
 * wat dan boven het plafond komt met een limiter eronder (zoals een podcastmaster).
 * Daarna opnieuw meten en zo nodig nog een keer bijstellen. Stilte of geen doel: null.
 */
export function applyLoudness(mix: AudioBuffer, t: LoudTarget | null | undefined): LoudDone | null {
  if (!t) return null;
  const ch = Array.from({ length: mix.numberOfChannels }, (_, c) => mix.getChannelData(c));
  const sr = mix.sampleRate;
  let m = measureLoudness(ch, sr);
  if (m.integrated == null) return null;
  // Iets onder het plafond limiteren: tussen de monsters kan de echte piek hoger liggen.
  let ceilDb = t.ceiling - 0.3;
  let limited = false;
  for (let round = 0; round < 4; round++) {
    const want = t.lufs - (m.integrated ?? t.lufs);
    if (Math.abs(want) > 0.05) {
      const k = Math.pow(10, want / 20);
      for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= k;
    }
    let mx = 0;
    for (const c of ch) for (let i = 0; i < c.length; i++) mx = Math.max(mx, Math.abs(c[i]));
    if (mx > Math.pow(10, ceilDb / 20)) {
      limitPeaks(ch, sr, Math.pow(10, ceilDb / 20));
      limited = true;
    }
    m = measureLoudness(ch, sr);
    const tp = m.truePeak ?? -100;
    // Echte piek nog boven het plafond: de limiter iets dieper en opnieuw.
    if (tp > t.ceiling) ceilDb -= tp - t.ceiling + 0.1;
    else if (m.integrated != null && Math.abs(m.integrated - t.lufs) < 0.3) break;
  }
  if (m.integrated == null) return null;
  return { lufs: m.integrated, truePeak: m.truePeak ?? -100, limited };
}

const gainOf = (db: number | undefined) => (db === undefined ? 1 : db <= -100 ? 0 : Math.pow(10, db / 20));

/** Met een volumelijn een eigen versterker na `from` (de fader is dan alleen fase); anders `from` zelf. */
function autoGainNode(ctx: BaseAudioContext, from: AudioNode, on: boolean): AudioNode {
  if (!on) return from;
  const a = ctx.createGain();
  from.connect(a);
  return a;
}

/** Een kanaal: ingang, de pre-tap (na inserts en fase), de post-tap (na de volumelijn) en de uitgang (na de pan). */
interface Strip {
  input: AudioNode;
  pre: AudioNode;
  post: AudioNode;
  out: AudioNode;
  /** Per send zijn versterker, voor de automation. */
  sends: Map<string, AudioParam>;
  /** De sleutel-ingangen van sidechains in de inserts. */
  keys: { from: string; pre: boolean; node: AudioNode }[];
}

/**
 * Een kanaal zoals in de mixer: ingang, inserts, fase, fader, de volumelijn,
 * pan; plus de sends (versterker en pan), nog niet verbonden met hun doel.
 * Met automation over `win`.
 */
function strip(
  ctx: BaseAudioContext,
  c: { db: number | undefined; pan: number | undefined; inserts?: Effect[]; invert?: boolean; lanes?: Automation; sends?: Send[] },
  win: AutoWindow,
): Strip & { sendOut: { send: Send; node: AudioNode }[] } {
  const input = ctx.createGain();
  const pre = ctx.createGain();
  pre.gain.value = c.invert ? -1 : 1;
  const g = ctx.createGain();
  const vol = isActive(c.lanes?.[VOLUME]);
  g.gain.value = vol ? 1 : gainOf(c.db);
  const built = connectChain(ctx, c.inserts ?? [], input, pre);
  pre.connect(g);
  const post = autoGainNode(ctx, g, vol);
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, c.pan ?? 0));
  post.connect(p);
  const sends = new Map<string, AudioParam>();
  const sendOut: { send: Send; node: AudioNode }[] = [];
  for (const x of c.sends ?? []) {
    const level = ctx.createGain();
    level.gain.value = gainOf(x.db ?? 0);
    const sp = ctx.createStereoPanner();
    sp.pan.value = Math.max(-1, Math.min(1, x.pan ?? 0));
    (x.pre ? pre : post).connect(level);
    level.connect(sp);
    sends.set(x.id, level.gain);
    sendOut.push({ send: x, node: sp });
  }
  automateChannel({ gain: vol ? (post as GainNode).gain : null, pan: p.pan, built, sends }, c.lanes, win);
  return { input, pre, post, out: p, sends, sendOut, keys: keyInputs(c.inserts ?? [], built) };
}

/** Een kanaal zonder sends, meteen naar `dest`. Geeft de ingang terug. */
function channelIn(
  ctx: BaseAudioContext,
  c: { db: number | undefined; pan: number | undefined; inserts?: Effect[]; invert?: boolean; lanes?: Automation },
  dest: AudioNode,
  win: AutoWindow,
): AudioNode {
  const st = strip(ctx, c, win);
  st.out.connect(dest);
  return st.input;
}

/** Eén weergave: de hele mix, of alleen het kanaal `only` (voor een stem). */
async function render(input: BounceOptions, only?: string): Promise<AudioBuffer> {
  // Modulatoren (modulators.ts) als automation, net als in de motor (buildSpec).
  const o = { ...input, song: withModulators(input.song) };
  const map = timeMap(o.song);
  const seconds = map.secBetween(o.from, o.to) + o.tail;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(seconds * o.sampleRate)), o.sampleRate);
  // De compressor met sidechain is een worklet: eerst in deze context.
  await loadKeyComp(ctx);
  // Dezelfde weg als in de mixer: kanalen, inserts van de master, masterfader.
  // Automation loopt door tot in de staart: daar geldt de waarde van na het eind.
  const win: AutoWindow = { startAt: 0, originBar: o.from, map, from: o.from, to: map.barAfter(o.to, o.tail) };
  const masterIn = ctx.createGain();
  const master = ctx.createGain();
  const mAuto = o.song.mix?.masterAutomation;
  const masterBuilt = connectChain(ctx, o.song.mix?.masterInserts ?? [], masterIn, master);
  master.gain.value = isActive(mAuto?.[VOLUME]) ? 1 : gainOf(o.song.mix?.masterDb);
  const masterOut = autoGainNode(ctx, master, isActive(mAuto?.[VOLUME]));
  masterOut.connect(ctx.destination);
  automateChannel({ gain: masterOut === master ? null : (masterOut as GainNode).gain, pan: null, built: masterBuilt }, mAuto, win);

  const channel = (db: number | undefined, pan: number | undefined, inserts: Effect[] = [], invert = false, dest: AudioNode = masterIn, lanes?: Automation) =>
    channelIn(ctx, { db, pan, inserts, invert, lanes }, dest, win);
  const tracks = tracksOf(o.song);
  const first = tracks[0].id;
  const speed = rateOf(o.song, o.takes);
  const sends = liveSends(tracks);
  const inserts = routedInserts(tracks);
  const keys = routedKeys(tracks);
  // Groepen: een kanaal waar hun leden in spelen, en dat naar de master gaat.
  const groupOfTrack = (id: string) => {
    const g = tracks.find((t) => t.id === id)?.group;
    return g && tracks.some((t) => t.id === g && t.kind === "group") ? g : null;
  };
  // Een stem: het spoor met wat erin speelt (leden, sends, ook verder terug), en zijn weg
  // naar de master (zijn groep). Wat er alleen in speelt gaat niet zelf naar de master.
  const down = new Set<string>();
  const up = new Set<string>();
  if (only) {
    down.add(only);
    const g = groupOfTrack(only);
    if (g) down.add(g);
    const feeds = (id: string) => [...(groupOfTrack(id) ? [groupOfTrack(id)!] : []), ...(sends.get(id) ?? []).map((x) => x.to)];
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of tracks) {
        if (up.has(t.id) || down.has(t.id)) continue;
        if (feeds(t.id).some((x) => x === only || up.has(x))) {
          up.add(t.id);
          grew = true;
        }
      }
    }
  }
  // Sidechains in een stem: de sleutelsporen (en wat erin speelt) rekenen mee, maar zijn
  // niet te horen; ze gaan alleen naar sleutels en naar elkaar.
  const side = new Set<string>();
  if (only) {
    const need = (id: string) => down.has(id) || up.has(id) || side.has(id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of tracks) {
        if (need(t.id)) continue;
        const keysSomething = [...keys].some(([id, list]) => need(id) && list.includes(t.id));
        const feedsSide = (sends.get(t.id) ?? []).some((x) => side.has(x.to)) || (!!groupOfTrack(t.id) && side.has(groupOfTrack(t.id)!));
        if (keysSomething || feedsSide) {
          side.add(t.id);
          grew = true;
        }
      }
    }
  }
  const sideOnly = (id: string) => side.has(id);
  const wants = (id: string) =>
    only ? down.has(id) || up.has(id) || side.has(id) : o.audible(id) && (!groupOfTrack(id) || o.audible(groupOfTrack(id)!));
  // Eerst alle kanalen, dan verbinden: zo bestaat elk doel al.
  const strips = new Map<string, ReturnType<typeof strip>>();
  for (const tr of tracks) {
    if (!wants(tr.id)) continue;
    strips.set(tr.id, strip(ctx, { db: tr.volumeDb, pan: tr.pan, inserts: inserts.get(tr.id), invert: !!tr.phase, lanes: tr.automation, sends: sends.get(tr.id) }, win));
  }
  for (const [id, st] of strips) {
    const g = groupOfTrack(id);
    // Een spoor dat in een cue-mix speelt (docs/cue.md) zit niet in de export, net als in de motor.
    const cue = trackCue(tracks.find((t) => t.id === id)!, !!g) !== null;
    const dest = g ? strips.get(g)?.input : cue ? undefined : masterIn;
    if (sideOnly(id)) {
      // Alleen voor een sleutel: naar zijn groep of sends als die ook alleen sleutel zijn.
      if (g && sideOnly(g)) st.out.connect(strips.get(g)!.input);
      for (const x of st.sendOut) if (sideOnly(x.send.to)) x.node.connect(strips.get(x.send.to)!.input);
    } else {
      // In een stem: alleen verbinden als het doel ook bij de stem hoort (niet de master voor wat er alleen in speelt).
      if (dest && (!only || !up.has(id) || (g && (up.has(g) || down.has(g))))) st.out.connect(dest);
      for (const x of st.sendOut) {
        const to = strips.get(x.send.to);
        if (to && !sideOnly(x.send.to)) x.node.connect(to.input);
      }
    }
    // Sidechains: de tap van het sleutelspoor in de tweede ingang van de compressor.
    for (const k of st.keys) {
      const src = strips.get(k.from);
      if (src) (k.pre ? src.pre : src.post).connect(k.node, 0, 1);
    }
  }
  for (const tr of tracks) {
    if (tr.kind === "group" || !wants(tr.id)) continue;
    const ch = strips.get(tr.id)!.input;
    // De eigen drumkit: patroonblokken en MIDI-blokken (GM-map); de regions van het spoor klinken erbij.
    if (playsKit(tr, o.song) && tr.drums) {
      await loadKitSamples(tr.drums, decodedTake);
      scheduleDrums(ctx, tr.drums, o.song.drumClips?.[tr.id] ?? [], { startAt: 0, originBar: o.from, from: o.from, to: o.to, map, now: 0, notes: playedClips(o.song, tr, map) }, ch);
    }
    for (const r of heardRegions(o.song, o.takes, tr.id, first)) {
      const rate = speed(r);
      if (r.start >= o.to || map.barAfter(r.start, r.length / rate) <= o.from) continue;
      const buffer = await decodedTake(r.takeId);
      if (buffer) scheduleRegion(ctx, buffer, r, { startAt: 0, originBar: o.from, map, from: o.from, to: o.to, now: 0, rate }, ch);
    }
  }

  // De begeleiding en de klik, precies zoals bij afspelen (0,9 is hun eigen niveau daar).
  const bars = flatBars(o.song);
  const guide = (id: "__chords" | "__click", part: "chords" | "click") => {
    if (!wants(id) || (!only && !o[part])) return;
    const mix = o.song.mix?.[part];
    const ch = channel(mix?.volumeDb, mix?.pan);
    const level = ctx.createGain();
    level.gain.value = 0.9;
    level.connect(ch);
    for (let i = Math.floor(o.from); i < Math.min(o.to, bars.length); i++) {
      guideBar(ctx, bars[i], map.secBetween(o.from, i), {
        beats: 4,
        beat: map.barSeconds(i) / 4,
        ...(map.changes ? { times: map.beatsIn(i).map((b) => map.secBetween(o.from, b)) } : {}),
        metronome: part === "click",
        chords: part === "chords",
        accent: o.accent,
        chordsOut: level,
        clickOut: level,
      });
    }
  };
  guide("__chords", "chords");
  guide("__click", "click");

  return ctx.startRendering();
}

/** De hele mix als AudioBuffer, zonder er een bestand van te maken (voor de vergelijking met de motor). */
export const renderMix = (o: BounceOptions) => render(o);

/** Hoe hard het hardste monster is, in dB. Boven nul vervormt het. */
export function peakDb(buffer: AudioBuffer): number {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const v = d[i] < 0 ? -d[i] : d[i];
      if (v > peak) peak = v;
    }
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

/** Eén weergave als losse kanalen: de hele mix, of alleen `only` (een stem, door zijn groep). */
export async function renderChannels(o: BounceOptions, only?: string): Promise<Float32Array[]> {
  const buf = await render(o, only);
  return [buf.getChannelData(0), buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0)];
}

/**
 * Welke stems: sporen of groepen waar in dit bereik iets klinkt (een lege stem is ruis in
 * je map), die niet gedempt zijn. Per spoor: elk spoor dat geen groep is. Per groep: de
 * groepen en de sporen zonder groep. Een aux (ontvangt sends) telt als er iets in gaat.
 */
export function stemParts(o: Pick<BounceOptions, "song" | "takes" | "from" | "to" | "audible">, by: "tracks" | "groups"): { id: string; name: string }[] {
  const map = timeMap(o.song);
  const tracks = tracksOf(o.song);
  const speed = rateOf(o.song, o.takes);
  const senders = sendersOf(tracks);
  const isGroup = (id: string | undefined) => !!id && tracks.some((t) => t.id === id && t.kind === "group");
  const seen = new Set<string>();
  const hasSound = (t: (typeof tracks)[number]): boolean => {
    if (seen.has(t.id)) return false;
    seen.add(t.id);
    try {
      return (
        (senders.get(t.id) ?? []).some((id) => hasSound(tracks.find((x) => x.id === id)!)) ||
        (t.kind === "group"
          ? tracks.some((m) => m.group === t.id && m.kind !== "group" && hasSound(m))
          : (playsKit(t, o.song) && [...(o.song.drumClips?.[t.id] ?? []), ...(o.song.midiClips?.[t.id] ?? [])].some((c) => c.start < o.to && c.start + c.bars > o.from)) ||
            ([...(o.song.midiClips?.[t.id] ?? [])].some((c) => c.notes.length > 0 && c.start < o.to && c.start + c.bars > o.from) && !!t.instrument) ||
            heardRegions(o.song, o.takes, t.id, tracks[0].id).some((r) => r.start < o.to && map.barAfter(r.start, r.length / speed(r)) > o.from))
      );
    } finally {
      seen.delete(t.id);
    }
  };
  return tracks
    .filter((t) => (by === "tracks" ? t.kind !== "group" : t.kind === "group" || !isGroup(t.group)))
    .filter((t) => o.audible(t.id) && hasSound(t))
    .map((t) => ({ id: t.id, name: t.name }));
}

/** Een bestand aan de gebruiker geven om op te slaan. */
export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Eén spoor offline uitgerekend vóór zijn fader en pan: de regions of de drums,
 * door de inserts van het spoor. Of de akkoordbegeleiding (`__chords`). Voor de
 * eigen motor van de app: die speelt dit af en doet fader, pan, dempen en solo
 * zelf, zodat het precies klinkt als hier en in de browser. Met `dry` zonder de
 * inserts: die rekent een motor vanaf app 0.24.0 zelf.
 */
export async function renderStem(raw: SongData, takes: Take[], id: string, sampleRate: number, tail = 2, members: string[] = [], dry = false): Promise<AudioBuffer> {
  const song = withModulators(raw);
  const map = timeMap(song);
  const bars = flatBars(song);
  const total = bars.length;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil((map.sec(total) + tail) * sampleRate)), sampleRate);
  if (id === "__chords") {
    const level = ctx.createGain();
    level.gain.value = 0.9;
    level.connect(ctx.destination);
    for (let i = 0; i < total; i++) {
      guideBar(ctx, bars[i], map.sec(i), { beats: 4, beat: map.barSeconds(i) / 4, metronome: false, chords: true, accent: false, chordsOut: level, clickOut: level });
    }
    return ctx.startRendering();
  }
  const tracks = tracksOf(song);
  const tr = tracks.find((t) => t.id === id);
  if (!tr) return ctx.startRendering();
  const speed = rateOf(song, takes);
  const win: AutoWindow = { startAt: 0, originBar: 0, map, from: 0, to: map.barAfter(total, tail) };
  const input = ctx.createGain();
  const out = ctx.createGain();
  const built = connectChain(ctx, dry ? [] : (tr.inserts ?? []), input, out);
  out.connect(ctx.destination);
  // Volume en pan van dit spoor doet de motor; de lijnen van zijn effecten horen in de stem.
  if (!dry) automateChannel({ gain: null, pan: null, built }, tr.automation, win);
  if (tr.kind === "group") {
    // Een groep met effecten: elk lid door zijn eigen inserts, fader, fase en pan
    // (met hun automation), samen door de inserts van de groep, vóór de
    // groepsfader (die doet de motor).
    for (const m of tracks.filter((t) => members.includes(t.id))) {
      const min = channelIn(ctx, { db: m.volumeDb, pan: m.pan, inserts: m.inserts, invert: !!m.phase, lanes: m.automation }, input, win);
      if (playsKit(m, song) && m.drums) {
        await loadKitSamples(m.drums, decodedTake);
        scheduleDrums(ctx, m.drums, song.drumClips?.[m.id] ?? [], { startAt: 0, originBar: 0, from: 0, to: total, map, now: 0, notes: playedClips(song, m, map) }, min);
      }
      for (const r of heardRegions(song, takes, m.id, tracks[0].id)) {
        const buffer = await decodedTake(r.takeId);
        if (buffer) scheduleRegion(ctx, buffer, r, { startAt: 0, originBar: 0, map, from: 0, to: total, now: 0, rate: speed(r) }, min);
      }
    }
    return ctx.startRendering();
  }
  // De drumkit: de drums. Een droge stem (de motor rekent regions en inserts zelf) heeft alleen die;
  // anders (een oudere app, het hele spoor als stem) ook de regions.
  const kit = playsKit(tr, song) && !!tr.drums;
  if (kit) {
    await loadKitSamples(tr.drums!, decodedTake);
    scheduleDrums(ctx, tr.drums!, song.drumClips?.[tr.id] ?? [], { startAt: 0, originBar: 0, from: 0, to: total, map, now: 0, notes: playedClips(song, tr, map) }, input);
  }
  if (!kit || !dry) {
    for (const r of heardRegions(song, takes, tr.id, tracks[0].id)) {
      const buffer = await decodedTake(r.takeId);
      if (buffer) scheduleRegion(ctx, buffer, r, { startAt: 0, originBar: 0, map, from: 0, to: total, now: 0, rate: speed(r) }, input);
    }
  }
  return ctx.startRendering();
}
