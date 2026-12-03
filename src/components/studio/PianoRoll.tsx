"use client";

// De piano roll van een MIDI-blok, onderin het Edit-venster of los zwevend (zoals
// de drumsequencer). Klik op een lege plek zet een noot (slepen maakt hem langer),
// een noot slepen verplaatst hem (tijd op het raster, toonhoogte per halve toon),
// de rechterrand maakt hem langer of korter, rechtsklik wist. Ctrl/Cmd-slepen op een
// lege plek selecteert, Shift-klik voegt toe. Onderaan de velocitybaan: slepen zet
// hoe hard. Alt is los van het raster. Tijdens slepen tekent het venster zelf; pas
// bij loslaten gaat er één wijziging naar het project (één stap voor undo).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import type { TrackSpec } from "@/lib/song";
import { BEATS_PER_BAR, isBlackKey, noteId, pitchName, quantize, type MidiClip, type Note } from "@/lib/midi";
import type { FloatBox } from "./DrumEditor";
import { inKey, keyAtBeat, fitToKey, scaleSteps, snapPitch, stepInKey } from "@/lib/keySnap";
import { parseNote, type Key } from "@/lib/theory";
import { KEYTOOLS } from "@/i18n/keytools";

type KeySeg = { from: number; to: number; key: Key };
/** Een tegel van twaalf rijen (bovenste rij is toonhoogte 127, pitch class 7) met de toonsoort gemarkeerd. */
function scaleBg(key: Key): string {
  const stops: string[] = [];
  for (let k = 0; k < 12; k++) {
    const pc = (7 - k + 12) % 12;
    const p = 120 + pc;
    const tonic = pc === parseNote(key.tonic);
    const c = !inKey(p, key) ? "transparent" : tonic ? "var(--prkey-tonic)" : "var(--prkey)";
    stops.push(`${c} ${k * ROW}px ${(k + 1) * ROW}px`);
  }
  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}
const keyShort = (k: Key) => `${k.tonic}${k.mode === "minor" ? "m" : ""}`;

const ROW = 12;
const KEYW = 46;
const VELH = 64;
const GRIDS: { label: string; beats: number }[] = [
  { label: "1/4", beats: 1 },
  { label: "1/8", beats: 0.5 },
  { label: "1/16", beats: 0.25 },
  { label: "1/32", beats: 0.125 },
];

type Drag =
  | { mode: "move" | "len"; x: number; y: number; orig: Note[]; ids: Set<string>; key: string; moved: boolean; fresh?: boolean }
  | { mode: "marquee"; x: number; y: number; cx: number; cy: number; base: Set<string> }
  | { mode: "vel"; orig: Note[] };

export function PianoRoll({
  track, clip, s, float, followRef, onFloat, onNotes, onClose, instrument, keys, keySnap, onKeySnap,
}: {
  track: TrackSpec;
  clip: MidiClip;
  s: StudioDict;
  float: FloatBox | null;
  /** Hier hangt de studio de plek van de playhead aan (in maten, null is gestopt). */
  followRef: React.MutableRefObject<((bar: number | null) => void) | null>;
  onFloat(box: FloatBox | null): void;
  /** Eén wijziging van de noten (na loslaten). */
  onNotes(notes: Note[]): void;
  onClose(): void;
  /** De instrumentkeuze, naast de titel. */
  instrument?: React.ReactNode;
  /** De toonsoort per stuk van de inhoud (in tellen), uit de delen van het stuk. */
  keys: KeySeg[];
  /** Op de toonsoort: snappen, rijen markeren, noten erbuiten gedimd. */
  keySnap: boolean;
  onKeySnap(on: boolean): void;
}) {
  const [ppb, setPpb] = useState(40);
  const [step, setStep] = useState(0.25);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Note[] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const lastLen = useRef(1);
  const notes = draft ?? clip.notes;

  const offset = (clip.offset ?? 0) * BEATS_PER_BAR;
  const winEnd = offset + clip.bars * BEATS_PER_BAR;
  const noteEnd = notes.reduce((m, n) => Math.max(m, n.start + n.length), 0);
  const beats = Math.ceil((Math.max(winEnd, noteEnd) + BEATS_PER_BAR * 2) / BEATS_PER_BAR) * BEATS_PER_BAR;
  const W = beats * ppb;
  const H = 128 * ROW;

  const bodyRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const velRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const winRef = useRef<HTMLDivElement>(null);

  // Bij openen: naar de noten (of de middelste C) en het begin van het blok.
  const placed = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || placed.current === clip.id) return;
    placed.current = clip.id;
    const ps = clip.notes.map((n) => n.pitch);
    const mid = ps.length ? (Math.min(...ps) + Math.max(...ps)) / 2 : 60;
    el.scrollTop = Math.max(0, (127 - mid) * ROW - el.clientHeight / 2);
    el.scrollLeft = Math.max(0, offset * ppb - 20);
  });

  // De playhead van het stuk, buiten React om.
  useEffect(() => {
    followRef.current = (bar) => {
      const h = headRef.current;
      if (!h) return;
      if (bar === null || bar < clip.start || bar > clip.start + clip.bars) {
        h.style.display = "none";
        return;
      }
      h.style.display = "";
      h.style.transform = `translateX(${((bar - clip.start) * BEATS_PER_BAR + offset) * ppb}px)`;
    };
    return () => {
      followRef.current = null;
    };
  });

  // ------------------------------------------------------------ rekenen
  const at = (e: { clientX: number; clientY: number }) => {
    const r = gridRef.current!.getBoundingClientRect();
    return { beat: (e.clientX - r.left) / ppb, pitch: 127 - Math.floor((e.clientY - r.top) / ROW) };
  };
  const snap = (x: number, free: boolean) => (free ? x : Math.round(x / step) * step);
  const commit = (next: Note[]) => {
    setDraft(null);
    onNotes(next.map((n) => ({ ...n, pitch: Math.max(0, Math.min(127, n.pitch)), start: Math.max(0, n.start) })));
  };

  // ------------------------------------------------------------ noten
  const downNote = (e: React.PointerEvent, n: Note) => {
    e.stopPropagation();
    if (e.button === 2) return;
    if (e.button !== 0) return;
    gridRef.current?.focus();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mode = e.clientX > r.right - Math.min(8, r.width / 3) ? "len" : "move";
    let ids = sel;
    if (e.shiftKey) {
      ids = new Set(sel);
      if (ids.has(n.id)) ids.delete(n.id);
      else ids.add(n.id);
      setSel(ids);
      if (!ids.has(n.id)) return;
    } else if (!sel.has(n.id)) {
      ids = new Set([n.id]);
      setSel(ids);
    }
    gridRef.current!.setPointerCapture(e.pointerId);
    setDrag({ mode, x: e.clientX, y: e.clientY, orig: clip.notes, ids, key: n.id, moved: false });
  };
  const downGrid = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    gridRef.current?.focus();
    gridRef.current!.setPointerCapture(e.pointerId);
    if (e.ctrlKey || e.metaKey) {
      // In pixels binnen het raster (dat verschuift niet tijdens het slepen).
      const r = gridRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      setDrag({ mode: "marquee", x, y, cx: x, cy: y, base: e.shiftKey ? new Set(sel) : new Set() });
      return;
    }
    const p = at(e);
    const start = e.altKey ? p.beat : Math.floor(p.beat / step) * step;
    if (keySnap && !e.altKey) {
      // Buiten de toonsoort: naar de laddertoon aan de kant van de rij waar je klikte.
      const r = gridRef.current!.getBoundingClientRect();
      const upper = ((e.clientY - r.top) % ROW) < ROW / 2;
      p.pitch = snapPitch(p.pitch, keyAtBeat(keys, Math.max(0, start)), upper ? 1 : -1);
    }
    const n: Note = { id: noteId(), pitch: p.pitch, start: Math.max(0, start), length: Math.max(step, lastLen.current), vel: 100 };
    const next = [...clip.notes, n];
    setDraft(next);
    setSel(new Set([n.id]));
    setDrag({ mode: "len", x: e.clientX, y: e.clientY, orig: next, ids: new Set([n.id]), key: n.id, moved: true, fresh: true });
  };
  const moveGrid = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.mode === "marquee") {
      const r = gridRef.current!.getBoundingClientRect();
      const d = { ...drag, cx: e.clientX - r.left, cy: e.clientY - r.top };
      setDrag(d);
      const [x0, x1] = [Math.min(d.x, d.cx), Math.max(d.x, d.cx)].map((v) => v / ppb);
      const [y0, y1] = [Math.min(d.y, d.cy), Math.max(d.y, d.cy)];
      const hit = clip.notes.filter((n) => n.start < x1 && n.start + n.length > x0 && (127 - n.pitch) * ROW < y1 && (128 - n.pitch) * ROW > y0);
      setSel(new Set([...d.base, ...hit.map((n) => n.id)]));
      return;
    }
    if (drag.mode === "vel") return;
    const dx = (e.clientX - drag.x) / ppb;
    const moved = drag.moved || Math.abs(e.clientX - drag.x) > 2 || Math.abs(e.clientY - drag.y) > 2;
    const key = drag.orig.find((n) => n.id === drag.key);
    if (!key) return;
    if (drag.mode === "move") {
      // Het gegrepen begin landt op het raster; de rest schuift evenveel mee.
      const dBeat = snap(key.start + dx, e.altKey) - key.start;
      const dPitch = -Math.round((e.clientY - drag.y) / ROW);
      const lo = Math.min(...drag.orig.filter((n) => drag.ids.has(n.id)).map((n) => n.start));
      const db = Math.max(dBeat, -lo);
      if (keySnap && !e.altKey) {
        // Op de toonsoort: de gegrepen noot gaat naar een laddertoon, de rest evenveel laddertonen mee.
        const kk = keyAtBeat(keys, key.start + db);
        const target = snapPitch(key.pitch + dPitch, kk, dPitch >= 0 ? 1 : -1);
        const steps = scaleSteps(key.pitch, target, kk);
        setDraft(drag.orig.map((n) => (drag.ids.has(n.id) ? { ...n, start: n.start + db, pitch: stepInKey(n.pitch, steps, keyAtBeat(keys, n.start + db)) } : n)));
      } else setDraft(drag.orig.map((n) => (drag.ids.has(n.id) ? { ...n, start: n.start + db, pitch: Math.max(0, Math.min(127, n.pitch + dPitch)) } : n)));
    } else {
      // Een nieuwe noot: zo lang als tot de muis (maar niet korter dan zijn eerste lengte zolang je niet sleept).
      const want = drag.fresh
        ? Math.abs(e.clientX - drag.x) > 3 ? snap(at(e).beat, e.altKey) - key.start : key.length
        : snap(key.start + key.length + dx, e.altKey) - key.start;
      const dLen = Math.max(e.altKey ? 0.01 : step, want) - key.length;
      setDraft(drag.orig.map((n) => (drag.ids.has(n.id) ? { ...n, length: Math.max(e.altKey ? 0.01 : step, n.length + dLen) } : n)));
    }
    if (moved !== drag.moved) setDrag({ ...drag, moved });
  };
  const upGrid = () => {
    if (!drag) return;
    setDrag(null);
    if (drag.mode === "marquee" || drag.mode === "vel") return;
    if (!drag.moved || !draft) {
      setDraft(null);
      return;
    }
    const k = draft.find((n) => n.id === drag.key);
    if (k && drag.mode === "len") lastLen.current = k.length;
    commit(draft);
  };

  // ------------------------------------------------------------ velocity
  const velAt = (e: React.PointerEvent, list: Note[]) => {
    const r = velRef.current!.getBoundingClientRect();
    const beat = (e.clientX - r.left - KEYW + velRef.current!.scrollLeft) / ppb;
    const v = Math.max(1, Math.min(127, Math.round(((r.bottom - e.clientY) / (VELH - 6)) * 127)));
    // De noot onder de muis (het dichtstbijzijnde begin binnen een halve tel); geselecteerde gaan voor.
    const near = list.filter((n) => Math.abs(n.start - beat) < Math.max(0.5, 6 / ppb) || (beat >= n.start && beat < n.start + Math.min(n.length, 0.5)));
    const pick = near.filter((n) => sel.size === 0 || sel.has(n.id));
    const hits = new Set((pick.length ? pick : near).map((n) => n.id));
    return list.map((n) => (hits.has(n.id) ? { ...n, vel: v } : n));
  };
  const downVel = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ mode: "vel", orig: clip.notes });
    setDraft(velAt(e, clip.notes));
  };
  const moveVel = (e: React.PointerEvent) => {
    if (drag?.mode !== "vel" || !draft) return;
    setDraft(velAt(e, draft));
  };
  const upVel = () => {
    if (drag?.mode !== "vel") return;
    setDrag(null);
    if (draft) commit(draft);
  };

  // ------------------------------------------------------------ toetsen
  const onKey = (e: React.KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    const chosen = clip.notes.filter((n) => sel.has(n.id));
    const shift = (fn: (n: Note) => Note) => onNotes(clip.notes.map((n) => (sel.has(n.id) ? fn(n) : n)));
    if (e.key === "Delete" || e.key === "Backspace") {
      if (!chosen.length) return;
      onNotes(clip.notes.filter((n) => !sel.has(n.id)));
      setSel(new Set());
    } else if (mod && e.key.toLowerCase() === "a") {
      setSel(new Set(clip.notes.map((n) => n.id)));
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (!chosen.length) return;
      const up = e.key === "ArrowUp" ? 1 : -1;
      // Op de toonsoort: een laddertoon (Shift een octaaf, zeven laddertonen).
      if (keySnap && !e.altKey) shift((n) => ({ ...n, pitch: stepInKey(n.pitch, up * (e.shiftKey ? 7 : 1), keyAtBeat(keys, n.start)) }));
      else shift((n) => ({ ...n, pitch: Math.max(0, Math.min(127, n.pitch + up * (e.shiftKey ? 12 : 1))) }));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (!chosen.length) return;
      const d = (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? BEATS_PER_BAR : step);
      if (Math.min(...chosen.map((n) => n.start)) + d < 0) return;
      shift((n) => ({ ...n, start: n.start + d }));
    } else if (e.key === "Escape") {
      if (!sel.size) return;
      setSel(new Set());
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const doQuantize = () => {
    const ids = sel.size ? sel : undefined;
    const q = quantize(clip.notes, step, ids);
    onNotes(keySnap ? fitToKey(q, keys, ids) : q);
  };
  const keyHere = keyAtBeat(keys, offset);

  // Ctrl/Cmd + wiel zoomt rond de muis; anders gewoon scrollen.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left - KEYW + el.scrollLeft;
      setPpb((p) => {
        const next = Math.max(8, Math.min(240, p * Math.exp(-e.deltaY * 0.002)));
        el.scrollLeft = (x * next) / p - (e.clientX - r.left - KEYW);
        return next;
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const syncVel = () => {
    if (velRef.current && bodyRef.current) velRef.current.scrollLeft = bodyRef.current.scrollLeft;
  };

  // ------------------------------------------------------------ los venster
  const mv = useRef<{ x: number; y: number; box: FloatBox } | null>(null);
  const clampBox = (b: FloatBox): FloatBox => ({
    w: Math.max(520, Math.min(window.innerWidth, b.w)),
    h: Math.max(260, Math.min(window.innerHeight, b.h)),
    x: Math.max(0, Math.min(window.innerWidth - 120, b.x)),
    y: Math.max(0, Math.min(window.innerHeight - 40, b.y)),
  });
  const keepSize = () => {
    const el = winRef.current;
    if (!float || !el) return;
    if (Math.abs(el.offsetWidth - float.w) > 2 || Math.abs(el.offsetHeight - float.h) > 2) onFloat(clampBox({ ...float, w: el.offsetWidth, h: el.offsetHeight }));
  };
  const popOut = () => {
    const w = Math.min(window.innerWidth - 40, 1060);
    onFloat(clampBox({ x: (window.innerWidth - w) / 2, y: Math.max(60, window.innerHeight * 0.18), w, h: 480 }));
  };

  const marquee = drag?.mode === "marquee" ? { left: Math.min(drag.x, drag.cx), top: Math.min(drag.y, drag.cy), width: Math.abs(drag.cx - drag.x), height: Math.abs(drag.cy - drag.y) } : null;
  const color = track.color ?? "var(--hl)";

  return (
    <div
      ref={winRef}
      className={`drumed proll ${float ? "float" : ""}`}
      style={float ? { left: float.x, top: float.y, width: float.w, height: float.h } : undefined}
      onPointerUp={keepSize}
    >
      <div
        className="dh"
        onPointerDown={(e) => {
          if (!float || e.button !== 0 || (e.target as HTMLElement).closest("button,select,input,label,.osel")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          mv.current = { x: e.clientX, y: e.clientY, box: float };
        }}
        onPointerMove={(e) => {
          const m = mv.current;
          if (!m || !winRef.current) return;
          winRef.current.style.left = `${m.box.x + e.clientX - m.x}px`;
          winRef.current.style.top = `${m.box.y + e.clientY - m.y}px`;
        }}
        onPointerUp={(e) => {
          const m = mv.current;
          mv.current = null;
          if (m) onFloat(clampBox({ ...m.box, x: m.box.x + e.clientX - m.x, y: m.box.y + e.clientY - m.y }));
        }}
      >
        <span className="ttl">{track.name}</span>
        {instrument}
        <span className="sep" />
        <span className="seg" title={s.gridWord}>
          {GRIDS.map((g) => (
            <button key={g.label} className={`b dark ${step === g.beats ? "on" : ""}`} onClick={() => setStep(g.beats)}>{g.label}</button>
          ))}
        </span>
        <button className="b dark" title={keySnap ? `${s.quantize} + ${KEYTOOLS.keySnap}` : s.quantize} onClick={doQuantize}>Q</button>
        <button className={`b dark prkeybtn ${keySnap ? "on" : ""}`} title={KEYTOOLS.keySnap} aria-pressed={keySnap} onClick={() => onKeySnap(!keySnap)}>
          <svg width="12" height="10" viewBox="0 0 12 10" aria-hidden><path d="M0 9.5h4v-3h4v-3h4" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          {keyShort(keyHere)}
        </button>
        <span className="sp" />
        <button className="b dark" title={float ? s.dockBottom : s.popOut} onClick={() => (float ? onFloat(null) : popOut())}>{float ? "▁" : "⧉"}</button>
        <button className="b dark" title={s.close} onClick={onClose}>×</button>
      </div>
      <div className="prbody" ref={bodyRef} onScroll={syncVel}>
        <div className="prwrap" style={{ width: KEYW + W, height: H }}>
          <div className="prkeys" style={{ height: H }}>
            {Array.from({ length: 128 }, (_, i) => {
              const p = 127 - i;
              return (
                <div key={p} className={`pk ${isBlackKey(p) ? "blk" : ""} ${keySnap && inKey(p, keyHere) ? "inkey" : ""}`} style={{ top: i * ROW, height: ROW }}>
                  {p % 12 === 0 ? pitchName(p) : ""}
                </div>
              );
            })}
          </div>
          <div
            ref={gridRef}
            className="prgrid"
            tabIndex={0}
            title={s.pianoRollHint}
            style={{ left: KEYW, width: W, height: H, ["--ppb" as string]: `${ppb}px`, ["--stp" as string]: `${ppb * step}px` }}
            onPointerDown={downGrid}
            onPointerMove={moveGrid}
            onPointerUp={upGrid}
            onKeyDown={onKey}
            onContextMenu={(e) => e.preventDefault()}
          >
            {Array.from({ length: 128 }, (_, i) =>
              isBlackKey(127 - i) ? <div key={i} className="prrow blk" style={{ top: i * ROW, height: ROW }} /> : null,
            )}
            {keySnap && keys.map((k) => (
              <div key={k.from} className="prscale" style={{ left: k.from * ppb, width: (Math.min(k.to, beats) - k.from) * ppb, backgroundImage: scaleBg(k.key) }} />
            ))}
            <div className="proutside" style={{ left: 0, width: offset * ppb }} />
            <div className="proutside" style={{ left: winEnd * ppb, right: 0 }} />
            {notes.map((n) => (
              <div
                key={n.id}
                className={`prn ${sel.has(n.id) ? "on" : ""} ${n.start < offset || n.start >= winEnd ? "out" : ""} ${keySnap && !inKey(n.pitch, keyAtBeat(keys, n.start)) ? "oos" : ""}`}
                style={{ left: n.start * ppb, top: (127 - n.pitch) * ROW, width: Math.max(3, n.length * ppb - 1), height: ROW - 1, ["--nc" as string]: color, opacity: 0.55 + (n.vel / 127) * 0.45 }}
                title={`${pitchName(n.pitch)}  ${n.vel}`}
                onPointerDown={(e) => downNote(e, n)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onNotes(clip.notes.filter((x) => x.id !== n.id));
                }}
              >
                {n.length * ppb > 26 ? <span>{pitchName(n.pitch)}</span> : null}
              </div>
            ))}
            {marquee && <div className="prmarq" style={marquee} />}
            <div className="prhead" ref={headRef} style={{ display: "none" }} />
          </div>
        </div>
      </div>
      <div className="prvel" ref={velRef} title={s.velocityWord} onPointerDown={downVel} onPointerMove={moveVel} onPointerUp={upVel}>
        <div className="prvelin" style={{ width: KEYW + W, height: VELH }}>
          <span className="pvl">{s.velocityWord}</span>
          {notes.map((n) => (
            <div key={n.id} className={`pv ${sel.has(n.id) ? "on" : ""}`} style={{ left: KEYW + n.start * ppb, height: Math.max(2, (n.vel / 127) * (VELH - 6)), ["--nc" as string]: color }} />
          ))}
        </div>
      </div>
    </div>
  );
}
