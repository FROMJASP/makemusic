// Sends en aux-sporen (plan in docs/sends.md). Geen aparte soort "aux": elk spoor
// kan sends ontvangen, en een audiospoor zonder regions dat iets ontvangt is in
// feite een aux. Hier staan de rekenregels die mixer, export, motor en scherm
// delen: de graaf (leden naar hun groep, sends naar hun doel), kringen weigeren,
// de volgorde van rekenen, solo en het snel maken van een aux.

import { tracksOf, type SongData, type TrackSpec } from "./song";
import { EFFECTS, takesKey, type Effect } from "./effects";
import { folderOf, isSilentBox, withFolders } from "./folders";
import { vcaChain } from "./vca";

export interface Send {
  id: string;
  /** Het spoor dat ontvangt. */
  to: string;
  /** Niveau in dB; zonder: 0. */
  db?: number;
  /** -1 tot 1; zonder: midden. */
  pan?: number;
  /** Pre fader: na de inserts, vóór fader en volumelijn. Zonder: post fader. */
  pre?: boolean;
  /** Uitgezet: bewaard, maar stuurt niets. */
  off?: boolean;
}

/** Zoveel sends per spoor (het Mix-venster toont vakken A tot J, zoals de inserts). */
export const MAX_SENDS = 10;

/** De automationsleutel van het niveau van een send. */
export const sendKey = (sendId: string) => `send:${sendId}`;
export function parseSendKey(key: string): string | null {
  const m = /^send:(.+)$/.exec(key);
  return m ? m[1] : null;
}

/** De groep van een spoor als die bestaat (een groep zit nooit in een groep). */
function groupId(tracks: TrackSpec[], tr: TrackSpec): string | null {
  if (!tr.group || tr.kind === "group") return null;
  return tracks.some((t) => t.id === tr.group && t.kind === "group") ? tr.group : null;
}

/**
 * De sends die echt routen, per spoor: het doel bestaat, het is niet het spoor
 * zelf, en de send sluit geen kring. Kringen in oude of handgemaakte data: wie
 * eerst komt (spoorvolgorde, dan sendvolgorde) wint, de rest telt niet. Een
 * uitgezette send telt mee voor de vorm van de graaf (aanzetten verandert dus
 * niets aan wat mag), maar niet in wat er klinkt (`off` blijft staan).
 */
export function routedSends(tracks: TrackSpec[]): Map<string, Send[]> {
  return routing(tracks).sends;
}

/**
 * De sidechains die gelden, per spoor: de sporen waarvan een compressor of plug-in
 * op dit spoor de sleutel neemt. Een sleutel is een rand in de graaf (van het
 * sleutelspoor naar dit spoor), net als een send: geen kring, het sleutelspoor rekent
 * eerst. Uitgezette (bypass) inserts tellen niet, zoals in de motor.
 */
export function routedKeys(tracks: TrackSpec[]): Map<string, string[]> {
  return routing(tracks).keys;
}

/** De sleutelsporen van een spoor zoals een insert ze vraagt (alleen die een compressor of plug-in kunnen hebben). */
function keysAsked(t: TrackSpec): string[] {
  return (t.inserts ?? []).filter((e) => !e.bypass && takesKey(e) && e.sidechain?.from).map((e) => e.sidechain!.from);
}

/** De graaf: eerst leden naar hun groep, dan sidechains, dan sends; wat een kring sluit telt niet. */
function routing(tracks: TrackSpec[]): { sends: Map<string, Send[]>; keys: Map<string, string[]> } {
  const ids = new Set(tracks.map((t) => t.id));
  const out = new Map<string, string[]>();
  for (const t of tracks) {
    const g = groupId(tracks, t);
    out.set(t.id, g ? [g] : []);
  }
  const reaches = (from: string, to: string) => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length) {
      const x = stack.pop()!;
      if (x === to) return true;
      if (seen.has(x)) continue;
      seen.add(x);
      for (const y of out.get(x) ?? []) stack.push(y);
    }
    return false;
  };
  const keys = new Map<string, string[]>();
  for (const t of tracks) {
    const list: string[] = [];
    for (const from of keysAsked(t)) {
      if (list.includes(from) || !ids.has(from) || from === t.id || reaches(t.id, from)) continue;
      out.get(from)!.push(t.id);
      list.push(from);
    }
    keys.set(t.id, list);
  }
  const res = new Map<string, Send[]>();
  for (const t of tracks) {
    const list: Send[] = [];
    for (const s of t.sends ?? []) {
      if (!ids.has(s.to) || s.to === t.id || reaches(s.to, t.id)) continue;
      out.get(t.id)!.push(s.to);
      list.push(s);
    }
    res.set(t.id, list);
  }
  return { sends: res, keys };
}

/**
 * De inserts per spoor zoals ze klinken: een sidechain die niet geldt (kring, spoor
 * weg) gaat eraf, dan luistert die compressor naar zichzelf, net als in de motor.
 */
export function routedInserts(tracks: TrackSpec[]): Map<string, Effect[]> {
  const keys = routedKeys(tracks);
  return new Map(
    tracks.map((t) => [
      t.id,
      (t.inserts ?? []).map((e) => {
        if (!e.sidechain) return e;
        if (takesKey(e) && keys.get(t.id)?.includes(e.sidechain.from)) return e;
        const rest = { ...e };
        delete rest.sidechain;
        return rest;
      }),
    ]),
  );
}

/** Mag spoor `id` zijn sleutel van `from` nemen? Niet van zichzelf, niet in een kring. */
export function canKey(song: SongData, id: string, from: string): boolean {
  const tracks = tracksOf(song);
  // Een map (docs/folders.md) heeft geen geluid: geen sleutel van of naar een map.
  if (id === from || !tracks.some((t) => t.id === from && !isSilentBox(t)) || !tracks.some((t) => t.id === id && !isSilentBox(t))) return false;
  // Eerst de sleutels die er al zijn, dan deze: een nieuwe mag geen bestaande verdringen.
  const probe = tracks.map((t) => (t.id === id ? { ...t, inserts: [...(t.inserts ?? []), { id: "__probe", type: "comp" as const, params: {}, sidechain: { from } }] } : t));
  const before = routing(tracks);
  const after = routing(probe);
  // Sleutels gaan voor sends in de graaf: een sleutel die een bestaande send of sleutel zou
  // verdringen mag dus ook niet.
  const count = (r: ReturnType<typeof routing>) => [...r.sends.values(), ...r.keys.values()].reduce((n, l) => n + l.length, 0);
  return !!after.keys.get(id)?.includes(from) && count(after) === count(before) + (before.keys.get(id)?.includes(from) ? 0 : 1);
}

/** De sends die klinken (gerout en niet uitgezet), per spoor. */
export function liveSends(tracks: TrackSpec[]): Map<string, Send[]> {
  const r = routedSends(tracks);
  for (const [k, v] of r) r.set(k, v.filter((s) => !s.off));
  return r;
}

/**
 * Wat de graaf bepaalt, één keer per vorm uitgerekend (bugjacht 4-12-2026): het scherm vroeg bij elke
 * render voor elke strook `canSend` naar elk ander spoor (N² volledige routings, bij 150 sporen een
 * halve seconde per klik) en `isAux` een paar keer per spoor. De handtekening bevat alles waar `routing`
 * naar kijkt, dus data die ter plekke verandert geeft gewoon een nieuwe uitkomst.
 */
let shape: { sig: string; targets: Map<string, Set<string>>; receivers: Set<string> } | null = null;
function shapeOf(tracks: TrackSpec[]) {
  const sig = tracks.map((t) => `${t.id}\u0001${t.kind ?? ""}\u0001${t.group ?? ""}\u0001${(t.sends ?? []).map((x) => x.to).join("\u0002")}\u0001${keysAsked(t).join("\u0002")}`).join("\u0003");
  if (shape?.sig !== sig) {
    const receivers = new Set<string>();
    for (const list of routing(tracks).sends.values()) for (const x of list) receivers.add(x.to);
    shape = { sig, targets: sendTargetsOf(tracks), receivers };
  }
  return shape;
}

/**
 * Per spoor de sporen waar een nieuwe send naartoe mag: precies wat `routing` met een send achteraan de
 * eigen lijst zou doen. Die send wordt bekeken nadat de sporen ervoor en de eigen sends gerout zijn; hij
 * telt als het doel dan nog geen weg terug naar dit spoor heeft. Dus: na de sends van elk spoor één keer
 * terugzoeken wie dat spoor bereikt.
 */
export function sendTargetsOf(tracks: TrackSpec[]): Map<string, Set<string>> {
  const ids = new Set(tracks.map((t) => t.id));
  const groups = new Set(tracks.filter((t) => t.kind === "group").map((t) => t.id));
  // Een map (docs/folders.md) is geen bus: geen send erheen.
  const folders = new Set(tracks.filter((t) => isSilentBox(t)).map((t) => t.id));
  const into = new Map<string, string[]>(tracks.map((t) => [t.id, []]));
  const out = new Map<string, string[]>(tracks.map((t) => [t.id, []]));
  const edge = (a: string, b: string) => {
    out.get(a)!.push(b);
    into.get(b)!.push(a);
  };
  const reaches = (from: string, to: string) => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length) {
      const x = stack.pop()!;
      if (x === to) return true;
      if (seen.has(x)) continue;
      seen.add(x);
      for (const y of out.get(x) ?? []) stack.push(y);
    }
    return false;
  };
  for (const t of tracks) if (t.group && t.kind !== "group" && groups.has(t.group)) edge(t.id, t.group);
  for (const t of tracks) {
    const list: string[] = [];
    for (const from of keysAsked(t)) {
      if (list.includes(from) || !ids.has(from) || from === t.id || reaches(t.id, from)) continue;
      edge(from, t.id);
      list.push(from);
    }
  }
  const res = new Map<string, Set<string>>();
  for (const t of tracks) {
    for (const x of t.sends ?? []) {
      if (!ids.has(x.to) || x.to === t.id || reaches(x.to, t.id)) continue;
      edge(t.id, x.to);
    }
    // Wie bereikt dit spoor nu? Daarheen mag geen send.
    const back = new Set<string>([t.id]);
    const stack = [t.id];
    while (stack.length) for (const y of into.get(stack.pop()!) ?? []) if (!back.has(y)) (back.add(y), stack.push(y));
    res.set(t.id, new Set([...ids].filter((id) => !back.has(id) && !folders.has(id))));
  }
  return res;
}

/** Alle sporen waar `from` een nieuwe send naartoe mag (één vraag per strook in plaats van per paar). */
export function sendTargetSet(song: SongData, from: string): ReadonlySet<string> {
  return shapeOf(tracksOf(song)).targets.get(from) ?? new Set();
}

/** Mag spoor `from` een send naar `to` krijgen? Niet naar zichzelf, niet in een kring. */
export function canSend(song: SongData, from: string, to: string): boolean {
  const tracks = tracksOf(song);
  if (from === to) return false;
  return !!shapeOf(tracks).targets.get(from)?.has(to);
}

/** Wie er naar elk spoor stuurt (alleen sends die klinken). */
export function sendersOf(tracks: TrackSpec[]): Map<string, string[]> {
  const res = new Map<string, string[]>();
  for (const [from, list] of liveSends(tracks)) {
    for (const s of list) res.set(s.to, [...(res.get(s.to) ?? []), from]);
  }
  return res;
}

/** Of een spoor een bus is: het ontvangt leden (groep) of sends (ook uitgezette, de vorm blijft gelijk). */
export function receivesAnything(tracks: TrackSpec[], id: string): boolean {
  if (tracks.some((t) => t.id === id && t.kind === "group")) return true;
  for (const list of routedSends(tracks).values()) if (list.some((s) => s.to === id)) return true;
  return false;
}

/** Of een spoor geluid van zichzelf heeft: regions, een keuze per maat, drums of MIDI. */
function hasOwnSound(song: SongData, tr: TrackSpec): boolean {
  // Een instrument (ook de drumkit) is eigen geluid, net als een drumspoor van voor 0.55.0.
  if (tr.kind === "drums" || tr.kind === "midi" || tr.kind === "group" || tr.instrument) return true;
  return (song.regions?.[tr.id]?.length ?? 0) > 0 || (song.drumClips?.[tr.id]?.length ?? 0) > 0 || (song.midiClips?.[tr.id]?.length ?? 0) > 0 || Object.keys(song.compByTrack?.[tr.id] ?? {}).length > 0;
}

/**
 * Een aux: een audiospoor zonder eigen geluid dat sends ontvangt. Geen soort,
 * maar wat je ermee doet (zoals in REAPER). Het scherm laat dan opnemen, ingang
 * en takes weg.
 */
export function isAux(song: SongData, tr: TrackSpec): boolean {
  if ((tr.kind ?? "audio") !== "audio" || hasOwnSound(song, tr)) return false;
  return shapeOf(tracksOf(song)).receivers.has(tr.id);
}

/**
 * De volgorde van rekenen: elk spoor pas als alles wat erin speelt klaar is.
 * Bij gelijke stand de volgorde van de sporen. `level` is de laag: 0 voor wat
 * niets ontvangt, anders 1 plus de hoogste laag van wat erin speelt. Alles in
 * één laag kan tegelijk (de bundel van plug-ins in de motor).
 */
export function routeOrder(tracks: TrackSpec[]): { id: string; level: number }[] {
  const inputs = new Map<string, string[]>(tracks.map((t) => [t.id, []]));
  for (const t of tracks) {
    const g = groupId(tracks, t);
    if (g) inputs.get(g)!.push(t.id);
  }
  const r = routing(tracks);
  for (const [from, list] of r.sends) for (const s of list) inputs.get(s.to)!.push(from);
  for (const [id, list] of r.keys) for (const from of list) inputs.get(id)!.push(from);
  const level = new Map<string, number>();
  const busy = new Set<string>();
  const levelOf = (id: string): number => {
    const known = level.get(id);
    if (known !== undefined) return known;
    // Kan niet (routedSends laat geen kring toe), maar nooit eindeloos.
    if (busy.has(id)) return 0;
    busy.add(id);
    const ins = inputs.get(id) ?? [];
    const isBus = tracks.some((t) => t.id === id && t.kind === "group") || ins.length > 0;
    const l = ins.length ? 1 + Math.max(...ins.map(levelOf)) : isBus ? 1 : 0;
    level.set(id, l);
    return l;
  };
  return tracks
    .map((t, i) => ({ id: t.id, level: levelOf(t.id), i }))
    .sort((a, b) => a.level - b.level || a.i - b.i)
    .map(({ id, level }) => ({ id, level }));
}

/**
 * Of een spoor te horen is, met demp, solo en solo safe. Solo op een spoor laat
 * alles klinken waar het in speelt (zijn groep, de doelen van zijn sends, en zo
 * verder); solo op een groep laat de leden klinken. Een gedempt spoor zwijgt
 * altijd, ook naar zijn sends.
 */
export function audibleOf(
  song: SongData,
  mute: Record<string, boolean | undefined>,
  solo: Record<string, boolean | undefined>,
  click = true,
): (id: string) => boolean {
  const tracks = tracksOf(song);
  // Een map dempt zijn leden (docs/folders.md); solo op een map werkt als solo op een groep (hieronder).
  mute = withFolders(tracks, mute, {}).mute;
  const anySolo = Object.values(solo).some(Boolean);
  const muted = (id: string) => (id === "__click" ? !click : !!mute[id]);
  if (!anySolo) return (id) => !mute[id];
  // Alles stroomafwaarts van een spoor in solo.
  const down = new Set<string>();
  const next = new Map<string, string[]>();
  for (const t of tracks) {
    const g = groupId(tracks, t);
    next.set(t.id, g ? [g] : []);
  }
  for (const [from, list] of liveSends(tracks)) for (const s of list) next.get(from)!.push(s.to);
  // De map en de VCA van een spoor (docs/vca.md): solo daarop zet het spoor in solo.
  const boxSolo = (t: TrackSpec | undefined) => [folderOf(tracks, t), ...vcaChain(tracks, t)].some((b) => !!b && !!solo[b]);
  const stack = tracks.filter((t) => solo[t.id] || boxSolo(t)).map((t) => t.id);
  while (stack.length) {
    const x = stack.pop()!;
    for (const y of next.get(x) ?? []) {
      if (down.has(y)) continue;
      down.add(y);
      stack.push(y);
    }
  }
  return (id) => {
    if (solo[id]) return true;
    const tr = tracks.find((t) => t.id === id);
    const g = tr ? groupId(tracks, tr) : null;
    if (g && solo[g]) return !muted(id);
    if (boxSolo(tr)) return !muted(id);
    if (down.has(id)) return !muted(id);
    return !!song.soloSafe?.includes(id) && !muted(id);
  };
}

/** Een effect zoals een aux het krijgt: helemaal nat, de droge weg dicht. */
export function auxEffect(type: "reverb" | "delay", id: string): Effect {
  const params = Object.fromEntries(EFFECTS[type].map((p) => [p.key, p.def]));
  return { id, type, params: { ...params, mix: 100, dry: 0 } };
}

/**
 * "New aux with Reverb": een nieuw audiospoor met het effect helemaal nat, naar
 * de master, en vanaf elk gekozen spoor een send ernaartoe (post fader, 0 dB,
 * met de pan van dat spoor). Geeft de nieuwe sporenlijst; de aux komt achteraan.
 */
export function withNewAux(
  tracks: TrackSpec[],
  from: string[],
  type: "reverb" | "delay",
  ids: { aux: string; effect: string; send: (i: number) => string },
  name: string,
): TrackSpec[] {
  const aux: TrackSpec = { id: ids.aux, name, channel: 0, armed: false, kind: "audio", inserts: [auxEffect(type, ids.effect)] };
  const list = tracks.map((t) => {
    const i = from.indexOf(t.id);
    if (i < 0 || (t.sends?.length ?? 0) >= MAX_SENDS) return t;
    return { ...t, sends: [...(t.sends ?? []), { id: ids.send(i), to: aux.id, ...(t.pan ? { pan: t.pan } : {}) }] };
  });
  return [...list, aux];
}
