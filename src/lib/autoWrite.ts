// Automation opnemen: Touch, Latch en Write, zoals in Pro Tools en Logic.
//
// - Touch: schrijft zolang je de knop vasthoudt; loslaten glijdt terug naar de lijn.
// - Latch: begint bij aanraken en blijft de laatste waarde schrijven tot Stop.
// - Write: schrijft vanaf Play alles (volume, pan en elke lijn die er al is) met de
//   stand van de knoppen; na de pas wordt het Latch, zodat de volgende pas niet
//   per ongeluk alles overschrijft.
// - Trim: zoals Touch, maar wat je schrijft is een verschil bovenop de lijn die er is (`trimPoints`); zonder lijn doet
//   Trim niets (de knop zet dan gewoon zijn eigen stand). Stilstaand schuift Trim de hele lijn (`shiftPoints`).
// - Off en Read schrijven niets.
// - Stilstaan en een knop met een lijn verzetten (Touch, Latch, Write): een punt op de cursor.
//
// Tijdens de pas tekent de schrijver een voorlopige lijn (zodat je hoort wat je
// doet); bij Stop gaat alles in één stap het project in, dus één Ctrl+Z zet de
// hele pas terug. Het schrijven zelf (punten op de playhead) staat hier; het
// uitdunnen en invoegen in `automation.ts` (en in `verify:theory`).

import { isActive, placePoint, shiftPoints, sorted, thinPoints, trimPoints, valueAt, writeSegment, type AutoMode, type AutoParam, type Automation, type AutoPoint } from "./automation";
import { splitId } from "./autoLive";
import type { SongData } from "./song";

/** Zo lang glijdt een losgelaten knop terug naar de lijn (AutoMatch in Pro Tools). */
export const GLIDE_S = 0.25;

export interface WriterEnv {
  modeOf(owner: string): AutoMode | undefined;
  /** De lijnen van een spoor zoals ze in het project staan. */
  lanesOf(owner: string): Automation | undefined;
  /** De waarde zonder lijn (fader, pan, send-niveau, effectknop). */
  staticOf(id: string): number;
  paramOf(id: string): AutoParam | null;
  /** Welke parameters Write schrijft voor dit spoor. */
  writeKeys(owner: string): string[];
  barDur(): number;
  /** De voorlopige lijnen (per spoor alle lijnen), of null als er niets geschreven wordt. */
  preview(lanes: Record<string, Automation | undefined> | null): void;
  /** Klaar: deze lijnen in één stap het project in; Write-sporen worden Latch. */
  commit(lanes: Record<string, Automation | undefined>, toLatch: string[]): void;
}

interface Open {
  from: number;
  points: AutoPoint[];
  /** Trim: de stand van de knop bij aanraken; `points` zijn dan verschillen daarvan. */
  trim?: number;
  /** Losgelaten in Latch of Write: blijft de laatste waarde schrijven. */
  held: boolean;
}

export class AutoWriter {
  private playing = false;
  private bar = 0;
  /** De lijnen bij het begin van de pas, per spoor. */
  private base = new Map<string, Automation | undefined>();
  /** Per parameter-id de afgesloten stukken, in volgorde (later wint). */
  private done = new Map<string, { from: number; to: number; points: AutoPoint[]; glide: number; trim?: boolean }[]>();
  private open = new Map<string, Open>();
  private writeOwners = new Set<string>();
  private dirty = false;
  /** De laatste tik was een sprong (lus, of de cursor vlak voor Stop). */
  private jumped = false;

  constructor(private env: WriterEnv) {}

  get active() {
    return this.playing && (this.open.size > 0 || this.done.size > 0);
  }

  private baseOf(owner: string) {
    if (!this.base.has(owner)) this.base.set(owner, this.env.lanesOf(owner));
    return this.base.get(owner);
  }
  private valueNow(id: string): number {
    const [owner, key] = splitId(id);
    const pts = this.baseOf(owner)?.[key];
    if (!isActive(pts)) return this.env.staticOf(id);
    return valueAt(sorted(this.lane(id) ?? pts), this.bar);
  }

  private openAt(id: string, v: number, held: boolean, trim?: number) {
    this.baseOf(splitId(id)[0]);
    this.open.set(id, { from: this.bar, points: [{ at: this.bar, v: trim === undefined ? v : v - trim }], held, ...(trim === undefined ? {} : { trim }) });
    this.dirty = true;
  }
  private close(id: string, glide: boolean) {
    const o = this.open.get(id);
    if (!o) return;
    this.open.delete(id);
    const list = this.done.get(id) ?? [];
    list.push({ from: o.from, to: Math.max(o.from, this.bar), points: o.points, glide: glide ? GLIDE_S / this.env.barDur() : 0, ...(o.trim === undefined ? {} : { trim: true }) });
    this.done.set(id, list);
    this.dirty = true;
  }

  /** Play: Write-sporen beginnen meteen te schrijven. */
  begin(at: number) {
    this.reset();
    this.playing = true;
    this.bar = at;
    for (const owner of this.owners.filter((o) => this.env.modeOf(o) === "write")) {
      this.writeOwners.add(owner);
      for (const key of this.env.writeKeys(owner)) {
        const id = `${owner}|${key}`;
        this.openAt(id, this.valueNow(id), true);
      }
    }
    this.flush();
  }
  private owners: string[] = [];
  /** Welke sporen (en `__master`) automation kunnen. */
  setOwners(list: string[]) {
    this.owners = list;
  }

  /** De playhead; een sprong terug (lus) of ver vooruit sluit de stukken en begint opnieuw. */
  tick(at: number) {
    // Stilstaan: de cursor, voor een punt bij het verzetten van een knop.
    if (!this.playing) {
      this.bar = at;
      return;
    }
    const jump = at < this.bar - 1e-4 || at > this.bar + 1;
    if (jump) {
      const again = [...this.open].map(([id, o]) => [id, o.points[o.points.length - 1].v, o.held, o.trim] as const);
      for (const [id] of again) this.close(id, false);
      this.bar = at;
      // Trim gaat verder met hetzelfde verschil (de knop zelf staat nog op trim + verschil).
      for (const [id, v, held, trim] of again) this.openAt(id, trim === undefined ? v : trim + v, held, trim);
      this.jumped = again.length > 0;
    } else {
      this.bar = at;
      this.jumped = false;
    }
    this.flush();
  }

  start(id: string, v: number) {
    const [owner] = splitId(id);
    const mode = this.env.modeOf(owner);
    if (!this.playing || !mode || mode === "read" || mode === "off") return;
    const o = this.open.get(id);
    if (o) o.held = false;
    else if (mode === "trim") {
      const [owner, key] = splitId(id);
      if (!isActive(this.baseOf(owner)?.[key])) return;
      this.openAt(id, v, false, this.valueNow(id));
    } else this.openAt(id, v, false);
    this.flush();
  }
  move(id: string, v: number) {
    const o = this.open.get(id);
    if (!o) return;
    const last = o.points[o.points.length - 1];
    if (this.bar < last.at) return;
    const w = o.trim === undefined ? v : v - o.trim;
    if (this.bar === last.at) last.v = w;
    else o.points.push({ at: this.bar, v: w });
    this.dirty = true;
    this.flush();
  }
  end(id: string, v: number) {
    const [owner, key] = splitId(id);
    const mode = this.env.modeOf(owner);
    if (!mode || mode === "read" || mode === "off") return;
    if (!this.playing) {
      // Stilstaan: een punt op de cursor, alleen in een lijn die er al is; Trim schuift de hele lijn.
      const pts = this.env.lanesOf(owner)?.[key];
      if (!isActive(pts)) return;
      const param = this.env.paramOf(id);
      const next = mode === "trim" ? shiftPoints(pts, v - valueAt(sorted(pts), this.bar), param?.min, param?.max) : placePoint(pts, this.bar, v);
      this.env.commit({ [owner]: { ...this.env.lanesOf(owner), [key]: next } }, []);
      return;
    }
    const o = this.open.get(id);
    if (!o) return;
    this.move(id, v);
    if (mode === "touch" || mode === "trim") this.close(id, true);
    else o.held = true;
    this.flush();
  }

  /** Stop: alles sluiten en in één stap het project in. */
  finish(at: number) {
    if (!this.playing) return;
    if (at > this.bar && at <= this.bar + 1) this.bar = at;
    if (this.jumped) {
      // Na de sprong is er niets meer gebeurd (bij Stop springt de playhead naar de
      // cursor): de nieuwe stukken weg, en de vorige glijden alsnog terug.
      for (const id of this.open.keys()) {
        const last = this.done.get(id)?.at(-1);
        if (last) last.glide = GLIDE_S / this.env.barDur();
      }
      this.open.clear();
    }
    for (const id of [...this.open.keys()]) this.close(id, true);
    const out = this.result(true);
    const toLatch = [...this.writeOwners];
    this.reset();
    this.env.preview(null);
    if (Object.keys(out).length || toLatch.length) this.env.commit(out, toLatch);
  }

  private reset() {
    this.playing = false;
    this.base.clear();
    this.done.clear();
    this.open.clear();
    this.writeOwners.clear();
    this.dirty = false;
    this.jumped = false;
  }

  /** De lijn van één parameter met alles wat in deze pas geschreven is. */
  private lane(id: string, thin = false): AutoPoint[] | null {
    const [owner, key] = splitId(id);
    const segs = this.done.get(id) ?? [];
    const o = this.open.get(id);
    if (!segs.length && !o) return null;
    const param = this.env.paramOf(id);
    const fallback = this.env.staticOf(id);
    let pts = sorted(this.baseOf(owner)?.[key] ?? []);
    const toY = param ? param.toY : (v: number) => v;
    // Trim: de verschillen bovenop de lijn zoals hij op dat moment is (dus ook na eerdere stukken in deze pas).
    const abs = (from: number, to: number, points: AutoPoint[], trim: boolean) => (trim ? trimPoints(pts, points, from, to, param?.min, param?.max) : points);
    for (const s of segs) {
      const p = abs(s.from, s.to, s.points, !!s.trim);
      const written = thin ? thinPoints(p, toY) : p;
      pts = writeSegment(pts, { from: s.from, to: s.to, points: written, glide: s.glide }, fallback);
    }
    if (o) {
      const last = o.points[o.points.length - 1];
      const raw = [...o.points, ...(this.bar > last.at ? [{ at: this.bar, v: last.v }] : [])];
      const written = abs(o.from, this.bar, raw, o.trim !== undefined);
      pts = writeSegment(pts, { from: o.from, to: Infinity, points: thin ? thinPoints(written, toY) : written, glide: 0 }, fallback);
    }
    return pts;
  }

  private result(thin: boolean): Record<string, Automation | undefined> {
    const out: Record<string, Automation | undefined> = {};
    for (const id of new Set([...this.done.keys(), ...this.open.keys()])) {
      const [owner, key] = splitId(id);
      const pts = this.lane(id, thin);
      if (!pts) continue;
      out[owner] = { ...(out[owner] ?? this.baseOf(owner) ?? {}), [key]: pts };
    }
    return out;
  }

  private flush() {
    if (!this.dirty) return;
    this.dirty = false;
    const out = this.result(true);
    this.env.preview(Object.keys(out).length ? out : null);
  }
}

/** Het project met de voorlopige lijnen van een pas erin (voor de mixer en de motor). */
export function withLanes(song: SongData, lanes: Record<string, Automation | undefined> | null): SongData {
  if (!lanes) return song;
  const out: SongData = { ...song };
  if (song.tracks) out.tracks = song.tracks.map((t) => (t.id in lanes ? { ...t, automation: lanes[t.id] } : t));
  if ("__master" in lanes) out.mix = { ...(song.mix ?? {}), masterAutomation: lanes.__master };
  return out;
}
