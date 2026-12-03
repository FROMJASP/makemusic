"use client";

// Meer vensters van één project (docs/vensters.md). De hook die het Edit-venster in
// elk venster draait: als hoofdvenster stuurt hij wijzigingen, takes, de gedeelde
// studiostand en het transport rond; als extra venster past hij ze toe en stuurt hij
// zijn eigen bewerkingen en handelingen naar het hoofdvenster.

import { useEffect, useRef } from "react";
import type { Song, Take } from "@/db/schema";
import { hasEngine } from "@/lib/engine";
import { isDeviceWin } from "@/lib/remoteLink";
import { diff, type Op } from "@/lib/songPatch";
import type { SongData } from "@/lib/song";
import { openWinLink, shareable, type SharedStudio, type WinFull, type WinLink, type WinMsg, type WinTx } from "@/lib/winLink";

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/**
 * Zoals `apply` uit songPatch.ts, maar zonder `doc` aan te raken: alleen wat op een pad
 * ligt wordt gekopieerd, de rest blijft hetzelfde object (React tekent dan alleen wat
 * veranderde, en een volgende `diff` slaat het over). Gooit bij een pad dat niet bestaat.
 */
export function applyShallow<T>(doc: T, ops: Op[]): T {
  let root: unknown = doc;
  const copied = new Set<unknown>();
  const own = (x: unknown) => {
    if (copied.has(x)) return x;
    const c = Array.isArray(x) ? [...x] : { ...(x as object) };
    copied.add(c);
    return c;
  };
  for (const op of ops) {
    if (op.p.length === 0) {
      if (!("v" in op)) throw new Error("het hele project weghalen");
      root = op.v;
      continue;
    }
    if (!Array.isArray(root) && !isObj(root)) throw new Error("geen lijst of object");
    root = own(root);
    let at = root as Record<string | number, unknown>;
    for (let i = 0; i < op.p.length - 1; i++) {
      const s = op.p[i];
      const next = (at as Record<string | number, unknown>)[s];
      const ok = Array.isArray(at) ? typeof s === "number" && s < at.length : typeof s === "string" && Object.hasOwn(at, s);
      if (!ok || (!Array.isArray(next) && !isObj(next))) throw new Error(`pad bestaat niet: ${op.p.slice(0, i + 1).join(".")}`);
      const c = own(next) as Record<string | number, unknown>;
      at[s] = c;
      at = c;
    }
    const last = op.p[op.p.length - 1];
    if (Array.isArray(at)) {
      if (typeof last !== "number" || last > at.length || !("v" in op)) throw new Error("plek in een lijst");
      at[last] = op.v;
    } else {
      if (typeof last !== "string") throw new Error("plek in een object");
      if ("v" in op) at[last] = op.v;
      else delete at[last];
    }
  }
  return root as T;
}

// ---------------------------------------------------------------- het extra venster

/**
 * De verbinding van een extra venster: geopend door RemoteEdit vóór het Edit-venster
 * er is, zodat er niets wegvalt tussen het project krijgen en luisteren.
 */
export class FollowerConn {
  readonly win: string;
  readonly song: string;
  private link: WinLink;
  private subs = new Set<(m: WinMsg) => void>();
  private held: WinMsg[] = [];
  /** Wanneer het hoofdvenster voor het laatst iets zei. */
  heard = Date.now();

  constructor(song: string, win: string, onFull: (f: WinFull) => void) {
    this.song = song;
    this.win = win;
    this.link = openWinLink((m) => {
      if ("song" in m && m.song !== song) return;
      if (m.t === "menu" && m.to !== win) return;
      this.heard = Date.now();
      // Het hele project is alleen voor het venster dat erom vroeg.
      if (m.t === "full") {
        if (m.to !== win) return;
        onFull(m.full);
        if (!this.subs.size) return;
      }
      if (this.subs.size) this.subs.forEach((f) => f(m));
      else if (m.t !== "full") this.held.push(m);
    });
    this.send({ t: "hello", song, win });
  }
  send(m: WinMsg) {
    this.link.send(m);
  }
  sendNow(m: WinMsg) {
    return this.link.sendNow(m);
  }
  on(f: (m: WinMsg) => void): () => void {
    this.subs.add(f);
    const held = this.held;
    this.held = [];
    held.forEach(f);
    return () => void this.subs.delete(f);
  }
  /** Een handeling die het hoofdvenster doet. */
  call(fn: string, ...args: unknown[]) {
    this.send({ t: "call", song: this.song, win: this.win, fn, args });
  }
  close() {
    this.link.close();
  }
}

/** Meters in een extra venster in de browser: de waarden komen van het hoofdvenster. */
const remotePeaks = new Map<string, number[]>();
const shim = (read: () => number) =>
  ({
    fftSize: 32,
    getFloatTimeDomainData(buf: Float32Array) {
      buf.fill(read());
    },
  }) as unknown as AnalyserNode;
export function remoteSources(id: string, n = 1): AnalyserNode[] {
  return Array.from({ length: Math.max(1, n) }, (_, i) => shim(() => remotePeaks.get(id)?.[i] ?? remotePeaks.get(id)?.[0] ?? 0));
}

/** De hoogste uitslag per strook, nu (voor de meters in een ander venster). */
let peakBuf = new Float32Array(32);
export function peaksOf(strips: { id: string; meter: () => (AnalyserNode | null)[] }[]): Record<string, number[]> {
  const m: Record<string, number[]> = {};
  for (const st of strips) {
    m[st.id] = st.meter().map((node) => {
      if (!node) return 0;
      if (peakBuf.length !== node.fftSize) peakBuf = new Float32Array(node.fftSize);
      node.getFloatTimeDomainData(peakBuf);
      let p = 0;
      for (const v of peakBuf) p = Math.max(p, Math.abs(v));
      return Math.round(p * 1000) / 1000;
    });
  }
  return m;
}

// ---------------------------------------------------------------- de hook

export interface SyncOpts {
  song: Song;
  /** Null in het hoofdvenster. */
  follow: FollowerConn | null;
  data: SongData;
  takes: Take[];
  title: string;
  shared: SharedStudio;
  tx: WinTx;
  /** Hoofdvenster: wat een nieuw venster krijgt, naast data, takes en stand. */
  extra: () => Pick<WinFull, "challenge" | "account" | "local" | "folder">;
  /** Hoofdvenster: een bewerking uit een ander venster vastleggen (met undo). */
  onEdit: (ops: Op[], label?: string) => void;
  /** Hoofdvenster: een handeling uit een ander venster. */
  onCall: (fn: string, args: unknown[]) => void;
  /** Hoofdvenster: in de browser de playhead en de meters (anders null). */
  position: () => number | null;
  meters: () => Record<string, number[]>;
  /** Beide: de takes van een ander venster (samenvoegen op id). */
  onTakes: (takes: Take[]) => void;
  onTitle: (title: string) => void;
  onShared: (s: SharedStudio) => void;
  /** Extra venster: */
  onData: (next: SongData) => void;
  onFull: (f: WinFull) => void;
  onTx: (tx: WinTx) => void;
  onPos: (at: number) => void;
  onMenu: (id: string) => void;
  /** Hoofdvenster: welke extra vensters er open zijn (labels); paneelvensters laten hun paneel hier weg. */
  onWindows?: (labels: string[]) => void;
}

export function useWindowSync(o: SyncOpts): { followers: () => number } {
  const ref = useRef(o);
  useEffect(() => {
    ref.current = o;
  });
  const leader = !o.follow;
  const followers = useRef(new Map<string, number>());
  const link = useRef<{ send(m: WinMsg): void; sendNow(m: WinMsg): Promise<void> } | null>(null);
  /** Hoofdvenster: de stand die alle vensters kennen. Extra venster: de stand waarop de volgende patch past. */
  const known = useRef<Omit<SongData, "studio"> | null>(null);
  const latest = useRef(o.data);
  const lastShared = useRef(JSON.stringify(o.shared));
  const lastTitle = useRef(o.title);
  const takesFrom = useRef<Take[] | null>(null);
  const flushRef = useRef<() => void>(() => {});
  /** De open vensters melden als dat verandert. */
  const shownWins = useRef("");
  const tellWindows = () => {
    const list = [...followers.current.keys()].sort();
    const key = list.join();
    if (key === shownWins.current) return;
    shownWins.current = key;
    ref.current.onWindows?.(list);
  };

  // Hoofdvenster: alles wat ze nog niet kennen, eens per beeld.
  useEffect(() => {
    flushRef.current = () => {
      if (!leader || !followers.current.size || !known.current) return;
      const now = shareable(ref.current.data);
      const ops = diff(known.current, now);
      known.current = now;
      if (ops.length) link.current?.send({ t: "ops", song: o.song.id, ops });
    };
  });

  // ------------------------------------------------ kanaal
  useEffect(() => {
    const song = o.song.id;
    if (o.follow) {
      const f = o.follow;
      link.current = f;
      const off = f.on((m) => {
        const r = ref.current;
        if (m.t === "ops") {
          try {
            const next = applyShallow(latest.current, m.ops);
            latest.current = next;
            r.onData(next);
          } catch {
            f.send({ t: "want", song, win: f.win });
          }
        } else if (m.t === "full") {
          latest.current = { ...m.full.song.data, studio: latest.current.studio };
          r.onFull(m.full);
        } else if (m.t === "takes" && m.from !== f.win) {
          takesFrom.current = m.takes;
          r.onTakes(m.takes);
        } else if (m.t === "title" && m.from !== f.win) {
          lastTitle.current = m.title;
          r.onTitle(m.title);
        } else if (m.t === "shared" && m.from !== f.win) {
          lastShared.current = JSON.stringify(m.s);
          r.onShared(m.s);
        } else if (m.t === "tx") r.onTx(m.tx);
        else if (m.t === "pos") {
          for (const [id, v] of Object.entries(m.m)) remotePeaks.set(id, v);
          r.onPos(m.at);
        } else if (m.t === "menu") r.onMenu(m.id);
        else if (m.t === "close") void import("@/lib/winLink").then((w) => w.closeThisWindow());
      });
      const beat = setInterval(() => {
        f.send({ t: "ping", song, win: f.win });
        // Het hoofdvenster is weg (gesloten zonder afscheid): dit venster ook.
        if (Date.now() - f.heard > 10_000) void import("@/lib/winLink").then((w) => w.closeThisWindow());
      }, 1000);
      const bye = () => f.send({ t: "bye", song, win: f.win });
      window.addEventListener("pagehide", bye);
      let unClose: (() => void) | null = null;
      if (hasEngine()) {
        void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
          unClose = await getCurrentWindow().onCloseRequested(async () => {
            await f.sendNow({ t: "bye", song, win: f.win });
          });
        });
      }
      return () => {
        off();
        clearInterval(beat);
        window.removeEventListener("pagehide", bye);
        unClose?.();
      };
    }
    // Het hoofdvenster.
    const l = openWinLink((m) => {
      if (!("song" in m) || m.song !== song) return;
      const r = ref.current;
      if (m.t === "hello" || m.t === "want" || m.t === "ping" || m.t === "bye") {
        if (m.t === "bye") {
          followers.current.delete(m.win);
          if (!followers.current.size) known.current = null;
          tellWindows();
          return;
        }
        const isNew = !followers.current.has(m.win);
        followers.current.set(m.win, Date.now());
        tellWindows();
        if (m.t === "ping" && !isNew) return;
        // Eerst wat de anderen nog niet hebben, dan de hele stand voor de nieuwe.
        flushRef.current();
        const d = r.data;
        known.current = shareable(d);
        l.send({
          t: "full",
          song,
          to: m.win,
          full: { song: { ...r.song, title: r.title, data: d }, takes: r.takes, title: r.title, shared: r.shared, tx: r.tx, ...r.extra() },
        });
      } else if (m.t === "edit") r.onEdit(m.ops, m.label);
      else if (m.t === "call") r.onCall(m.fn, m.args ?? []);
      else if (m.t === "takes") r.onTakes(m.takes);
      else if (m.t === "title") {
        lastTitle.current = m.title;
        r.onTitle(m.title);
      } else if (m.t === "shared") {
        lastShared.current = JSON.stringify(m.s);
        r.onShared(m.s);
        // De anderen ook (die van wie het kwam slaat hem over).
        l.send(m);
      }
    });
    link.current = l;
    // Een venster dat drie seconden niets zei, is dicht.
    const sweep = setInterval(() => {
      const now = Date.now();
      for (const [w, at] of followers.current) if (now - at > 3500) followers.current.delete(w);
      tellWindows();
      if (!followers.current.size) known.current = null;
      // Een hartslag, zodat een extra venster weet dat het hoofdvenster er nog is.
      else l.send({ t: "tx", song, tx: ref.current.tx });
    }, 1000);
    const closeAll = () => l.send({ t: "close", song });
    window.addEventListener("pagehide", closeAll);
    let unClose: (() => void) | null = null;
    if (hasEngine()) {
      void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
        const w = getCurrentWindow();
        if (w.label !== "main") return;
        unClose = await w.onCloseRequested(async () => {
          if (followers.current.size) await l.sendNow({ t: "close", song });
        });
      });
    }
    return () => {
      clearInterval(sweep);
      window.removeEventListener("pagehide", closeAll);
      unClose?.();
      l.close();
      link.current = null;
    };
  }, [o.song.id, o.follow]);

  // ------------------------------------------------ project
  useEffect(() => {
    latest.current = o.data;
    if (!leader) return;
    if (!followers.current.size) return;
    const id = requestAnimationFrame(() => flushRef.current());
    return () => cancelAnimationFrame(id);
  }, [o.data, leader]);

  useEffect(() => {
    if (takesFrom.current === o.takes) return;
    takesFrom.current = o.takes;
    if (leader && !followers.current.size) return;
    const from = o.follow?.win ?? "main";
    link.current?.send({ t: "takes", song: o.song.id, takes: o.takes, from });
  }, [o.takes, leader, o.follow, o.song.id]);

  useEffect(() => {
    if (lastTitle.current === o.title) return;
    lastTitle.current = o.title;
    if (leader && !followers.current.size) return;
    link.current?.send({ t: "title", song: o.song.id, title: o.title, from: o.follow?.win ?? "main" });
  }, [o.title, leader, o.follow, o.song.id]);

  // ------------------------------------------------ gedeelde stand en transport
  const sharedKey = JSON.stringify(o.shared);
  useEffect(() => {
    if (lastShared.current === sharedKey) return;
    lastShared.current = sharedKey;
    if (leader && !followers.current.size) return;
    link.current?.send({ t: "shared", song: o.song.id, s: JSON.parse(sharedKey) as SharedStudio, from: o.follow?.win ?? "main" });
  }, [sharedKey, leader, o.follow, o.song.id]);

  const txKey = JSON.stringify(o.tx);
  useEffect(() => {
    if (!leader || !followers.current.size) return;
    link.current?.send({ t: "tx", song: o.song.id, tx: JSON.parse(txKey) as WinTx });
  }, [txKey, leader, o.song.id]);

  // In de browser rekent alleen het hoofdvenster het geluid: playhead en meters gaan mee, 30 keer per seconde.
  // Een tablet (remoteLink.ts) heeft geen motor: die krijgt ze ook vanuit de app.
  useEffect(() => {
    if (!leader || !o.tx.playing) return;
    const id = setInterval(() => {
      if (!followers.current.size) return;
      if (hasEngine() && ![...followers.current.keys()].some(isDeviceWin)) return;
      const at = ref.current.position();
      if (at === null) return;
      link.current?.send({ t: "pos", song: o.song.id, at, m: ref.current.meters() });
    }, 33);
    return () => clearInterval(id);
  }, [leader, o.tx.playing, o.song.id]);

  return { followers: () => followers.current.size };
}

/** Een bewerking in een extra venster: alleen het verschil naar het hoofdvenster. */
export function sendEdit(f: FollowerConn, before: SongData, after: SongData, label?: string) {
  const ops = diff(shareable(before), shareable(after));
  if (ops.length) f.send({ t: "edit", song: f.song, win: f.win, ops, label });
}
