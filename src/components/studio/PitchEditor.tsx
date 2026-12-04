"use client";

// Toonhoogte per noot (stap 2 van docs/pitchcorrect.md), zoals Melodyne en Flex Pitch: de gemeten toon van een region als
// lijn, de noten als blokken. Slepen verschuift (op halve tonen, Alt vrij), pijltjes ook; Snap zet het midden op de toon,
// Straighten trekt drift en vibrato recht. Apply laat de motor de region opnieuw uitrekenen (EditWindow, één undo-stap).
// Het rekenwerk staat in src/lib/pitchEdit.ts.

import { useEffect, useMemo, useRef, useState } from "react";
import { PE } from "@/i18n/pitchEdit";
import { editedAt, midiOf, notesOf, ratiosFor, snapShift, type NoteEdit, type PitchTrack } from "@/lib/pitchEdit";
import { useDragWindow } from "./useDragWindow";
import "./pitchedit.css";

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const KEYS_W = 34;
const W = 860;
const H = 300;

export function PitchEditor({ title, track, error, busy, onApply, onClose }: {
  title: string;
  /** null zolang de motor meet. */
  track: PitchTrack | null;
  error?: string | null;
  busy?: boolean;
  onApply(hop: number, ratios: number[]): void;
  onClose(): void;
}) {
  const win = useDragWindow("pitchedit", W + 24);
  const cv = useRef<HTMLCanvasElement>(null);
  // Bij openen de focus in het venster, zodat Esc en de pijltjes meteen werken.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);
  const [edits, setEdits] = useState<Record<number, NoteEdit>>({});
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [flat, setFlat] = useState(0);
  const drag = useRef<{ y0: number; base: Record<number, number>; moved: boolean } | null>(null);
  const notes = useMemo(() => (track ? notesOf(track) : []), [track]);
  // Het bereik: van de laagste tot de hoogste noot, minstens een octaaf.
  const range = useMemo(() => {
    const cs = notes.map((n) => n.center);
    if (!cs.length) return { lo: 55, hi: 72 };
    let lo = Math.floor(Math.min(...cs)) - 2;
    let hi = Math.ceil(Math.max(...cs)) + 2;
    if (hi - lo < 12) {
      const mid = (lo + hi) / 2;
      lo = Math.floor(mid - 6);
      hi = lo + 12;
    }
    return { lo, hi };
  }, [notes]);
  const n = track?.hz.length ?? 1;
  const xOf = (i: number) => KEYS_W + (i / Math.max(1, n)) * (W - KEYS_W);
  const rowH = H / (range.hi - range.lo);
  const yOf = (m: number) => H - (m - range.lo) * rowH;
  const targets = () => (sel.size ? [...sel] : notes.map((_, k) => k));
  const editOf = (k: number): NoteEdit => edits[k] ?? { shift: 0, flatten: 0 };
  const setMany = (ks: number[], fn: (e: NoteEdit, k: number) => NoteEdit) =>
    setEdits((m) => {
      const out = { ...m };
      for (const k of ks) out[k] = fn(out[k] ?? { shift: 0, flatten: 0 }, k);
      return out;
    });

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = W * dpr;
    c.height = H * dpr;
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // Rijen per halve toon, de C's lichter, de toetsen links.
    for (let m = range.lo; m < range.hi; m++) {
      const y = yOf(m + 0.5);
      const black = [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
      g.fillStyle = black ? "#1d1d1f" : "#232325";
      g.fillRect(KEYS_W, y, W - KEYS_W, rowH);
      g.fillStyle = black ? "#2b2b2e" : "#4a4a4e";
      g.fillRect(0, y, KEYS_W - 2, rowH - 1);
      if (((m % 12) + 12) % 12 === 0) {
        g.fillStyle = "#9a9a9e";
        g.font = "9px system-ui";
        g.fillText(`${NAMES[0]}${Math.floor(m / 12) - 1}`, 3, y + rowH - 3);
        g.fillStyle = "#3a3a3d";
        g.fillRect(KEYS_W, y + rowH - 1, W - KEYS_W, 1);
      }
    }
    if (!track) return;
    const hl = getComputedStyle(document.documentElement).getPropertyValue("--hl").trim() || "#5fd38d";
    // De noten.
    notes.forEach((nt, k) => {
      const e = editOf(k);
      const y = yOf(nt.center + e.shift + 0.5);
      g.fillStyle = sel.has(k) ? `color-mix(in srgb, ${hl} 55%, #2a2a2d)` : "#3d4a5a";
      g.beginPath();
      g.roundRect(xOf(nt.i0), y + 1, Math.max(3, xOf(nt.i1) - xOf(nt.i0)), rowH - 2, 4);
      g.fill();
    });
    // De gemeten lijn (grijs) en wat er na de bewerking klinkt (in de accentkleur).
    const line = (fn: (i: number) => number | null, color: string, w: number) => {
      g.strokeStyle = color;
      g.lineWidth = w;
      g.beginPath();
      let on = false;
      for (let i = 0; i < n; i++) {
        const v = fn(i);
        if (v === null) {
          on = false;
          continue;
        }
        const x = xOf(i);
        const y = yOf(v);
        if (on) g.lineTo(x, y);
        else g.moveTo(x, y);
        on = true;
      }
      g.stroke();
    };
    line((i) => (track.hz[i] > 0 ? midiOf(track.hz[i]) : null), "rgba(255,255,255,0.35)", 1);
    const noteAt = new Int32Array(n).fill(-1);
    notes.forEach((nt, k) => {
      for (let i = nt.i0; i < nt.i1; i++) noteAt[i] = k;
    });
    line((i) => (noteAt[i] >= 0 ? editedAt(track, notes[noteAt[i]], edits[noteAt[i]], i) : null), hl, 1.6);
  });

  const hit = (x: number, y: number) =>
    notes.findIndex((nt, k) => {
      const yy = yOf(nt.center + editOf(k).shift + 0.5);
      return x >= xOf(nt.i0) && x <= xOf(nt.i1) && y >= yy && y <= yy + rowH;
    });
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const k = hit(e.clientX - b.left, e.clientY - b.top);
    if (k < 0) {
      if (!e.shiftKey) setSel(new Set());
      return;
    }
    const next = e.shiftKey ? new Set(sel) : sel.has(k) ? new Set(sel) : new Set([k]);
    if (e.shiftKey && next.has(k)) next.delete(k);
    else next.add(k);
    setSel(next);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y0: e.clientY, base: Object.fromEntries([...next].map((j) => [j, editOf(j).shift])), moved: false };
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const raw = -(e.clientY - d.y0) / rowH;
    if (!d.moved && Math.abs(e.clientY - d.y0) < 3) return;
    d.moved = true;
    const delta = e.altKey ? Math.round(raw * 100) / 100 : Math.round(raw);
    setMany(Object.keys(d.base).map(Number), (x, k) => ({ ...x, shift: d.base[k] + delta }));
  };
  const up = () => void (drag.current = null);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      const step = (e.key === "ArrowUp" ? 1 : -1) * (e.altKey ? 0.1 : 1);
      setMany(targets(), (x) => ({ ...x, shift: Math.round((x.shift + step) * 100) / 100 }));
    } else if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div ref={root} className="pitchwin" role="dialog" aria-label={PE.title} style={win.style} onKeyDown={key} tabIndex={-1}>
      <div className="wt" {...win.handle}>
        <span>{PE.title}: {title}</span>
        <button className="b dark" onClick={onClose} aria-label={PE.close}>×</button>
      </div>
      <div className="pebar">
        <button className="b dark" disabled={!notes.length} onClick={() => setMany(targets(), (x, k) => ({ ...x, shift: Math.round(snapShift(notes[k]) * 1000) / 1000 }))} title={PE.snapHint}>{PE.snap}</button>
        <label title={PE.straightenHint}>
          <span>{PE.straighten}</span>
          <input type="range" min={0} max={100} step={1} value={flat} onChange={(e) => {
            const v = Number(e.target.value);
            setFlat(v);
            setMany(targets(), (x) => ({ ...x, flatten: v / 100 }));
          }} />
          <em>{flat}%</em>
        </label>
        <button className="b dark" disabled={!Object.keys(edits).length} onClick={() => { setEdits({}); setFlat(0); }}>{PE.reset}</button>
        <span className="pegrow">{track ? PE.notes(notes.length, sel.size) : error ? "" : PE.measuring}</span>
        <button className="b" disabled={!track || busy || !Object.values(edits).some((x) => x.shift || x.flatten)} onClick={() => track && onApply(track.hop, ratiosFor(track, notes, edits))}>{busy ? PE.applying : PE.apply}</button>
      </div>
      {error && <p className="peerr">{error}</p>}
      <canvas ref={cv} style={{ width: W, height: H }} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
    </div>
  );
}
