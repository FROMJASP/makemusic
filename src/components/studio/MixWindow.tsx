"use client";

// Het Mix-venster van de studio, zoals in Pro Tools: per kanaal een strook met
// inserts, in- en uitgang, pan, de knoppen, een fader met meter en de naam.
// Rechts de master. Alles werkt meteen, ook tijdens het afspelen: elk kanaal is
// een vaste weg in het mengpaneel (src/lib/mixer.ts).

import { useRef, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import { dbToFader, faderToDb, formatDb, formatPan } from "@/lib/mixer";
import { MeterFader, mfPos } from "./MeterFader";
import { useFlip } from "./useFlip";
import { effectName, MAX_INSERTS, type Effect } from "@/lib/effects";

export interface StripSpec {
  id: string;
  name: string;
  color: string;
  /** In decibel; -100 of minder is niets. */
  db: number;
  pan: number | null;
  onDb(db: number): void;
  onPan?(pan: number): void;
  /** Hernoemen met een dubbelklik op het naambordje (alleen echte sporen). */
  onRename?(name: string): void;
  meter(): (AnalyserNode | null)[];
  /** Een rij met de ingang (alleen echte sporen). */
  input?: React.ReactNode;
  output: string;
  buttons?: React.ReactNode;
  master?: boolean;
  /** De effecten in de inserts; zonder dit veld heeft de strook geen inserts. */
  inserts?: Effect[];
  /** Een leeg vakje aangeklikt: kies een effect. */
  onAddInsert?(e: React.MouseEvent): void;
  /** Een effect aangeklikt: open het. */
  onOpenInsert?(id: string): void;
  /** Rechtermuisknop op een effect. */
  onInsertMenu?(id: string, e: React.MouseEvent): void;
  /** Geselecteerd (zoals in de sporenlijst); klik selecteert, Shift reeks, Ctrl/Cmd erbij. */
  selected?: boolean;
  onSelect?(e: React.MouseEvent): void;
  /** Mag in een andere volgorde gesleept worden (echte sporen, niet Click of Master). */
  movable?: boolean;
}

/** Waar de streepjes naast de fader staan. */
const SCALE = [12, 6, 0, -5, -10, -20, -40, -60];

export function MixWindow({ strips, s, onAdd, onReorder }: {
  strips: StripSpec[];
  s: StudioDict;
  onAdd?: (e: React.MouseEvent) => void;
  /** Een strook verslepen: neerzetten vóór `before` (of achteraan als null). */
  onReorder?: (id: string, before: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Slepen aan het naambordje: de strook volgt de muis, een lijn toont waar hij landt.
  const [drag, setDrag] = useState<{ id: string; dx: number; line: number } | null>(null);
  const dragged = useRef(false);
  function startDrag(id: string, e: React.PointerEvent<HTMLElement>) {
    if (e.button !== 0 || !onReorder || !box.current) return;
    const root = box.current;
    const x0 = e.clientX;
    const items = [...root.querySelectorAll<HTMLElement>("[data-strip][data-movable]")].map((el) => ({ id: el.dataset.strip!, r: el.getBoundingClientRect() }));
    if (!items.length) return;
    let on = false;
    let before: string | null = null;
    const calc = (cx: number) => {
      before = null;
      let x = items[items.length - 1].r.right;
      for (const it of items) {
        if (cx < it.r.left + it.r.width / 2) {
          before = it.id;
          x = it.r.left;
          break;
        }
      }
      return x - root.getBoundingClientRect().left + root.scrollLeft;
    };
    dragged.current = false;
    const move = (ev: PointerEvent) => {
      if (!on && Math.abs(ev.clientX - x0) < 5) return;
      on = true;
      dragged.current = true;
      document.body.classList.add("strip-dragging");
      setDrag({ id, dx: ev.clientX - x0, line: calc(ev.clientX) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("strip-dragging");
      if (on) {
        calc(ev.clientX);
        if (before !== id) onReorder(id, before);
        setTimeout(() => void (dragged.current = false), 0);
      }
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  useFlip(box, "data-strip", strips.map((x) => x.id).join(","), drag?.id ?? null, "x");
  const tracks = strips.filter((x) => !x.master);
  const master = strips.find((x) => x.master);
  return (
    <div className="mixer" ref={box}>
      <div className="labels">
        <div className="sec ins">{s.inserts}</div>
        <div className="sec io">I/O</div>
        <div className="sec pn" />
        <div className="sec bt" />
        <div className="sec fd" />
        {/* Onzichtbaar, even hoog als het getal en het naambordje onder elke strook: zo
            lopen de kopjes links gelijk met de vakken van de stroken. */}
        <div className="lcd vol num" style={{ visibility: "hidden" }} aria-hidden>0.0</div>
        <div className="plate" style={{ visibility: "hidden" }} aria-hidden>x</div>
      </div>
      {tracks.map((st) => (
        <Strip
          key={st.id}
          st={st}
          s={s}
          dx={drag?.id === st.id ? drag.dx : 0}
          onPlateDown={st.movable ? (e) => startDrag(st.id, e) : undefined}
          wasDragged={dragged}
        />
      ))}
      {onAdd && (
        <button className="addstrip" onClick={onAdd} onContextMenu={onAdd} title={s.addTrackHint}>
          <svg viewBox="0 0 10 10" width="14" height="14" aria-hidden><path d="M5 1v8M1 5h8" stroke="currentColor" strokeWidth="1.4" /></svg>
          <span>{s.addTrack}</span>
        </button>
      )}
      {master && <Strip st={master} s={s} />}
      {drag && <span className="stripdrop" style={{ left: drag.line }} />}
    </div>
  );
}

/** De inspector links in het Edit-venster: de strook van het gekozen spoor en de master. */
export function Inspector({ strips, selected, s }: { strips: StripSpec[]; selected: string; s: StudioDict }) {
  const track = strips.find((x) => x.id === selected) ?? strips.find((x) => !x.master);
  const master = strips.find((x) => x.master);
  return (
    <div className="mixer inspector">
      {track && <Strip key={track.id} st={track} s={s} />}
      {master && <Strip st={master} s={s} />}
    </div>
  );
}

function Strip({ st, s, dx = 0, onPlateDown, wasDragged }: {
  st: StripSpec;
  s: StudioDict;
  dx?: number;
  onPlateDown?: (e: React.PointerEvent<HTMLElement>) => void;
  wasDragged?: React.RefObject<boolean>;
}) {
  const [renaming, setRenaming] = useState(false);
  return (
    <div
      data-strip={st.id}
      data-movable={st.movable ? "" : undefined}
      className={`strip ${st.master ? "master" : ""} ${st.selected ? "sel" : ""} ${dx ? "dragging" : ""}`}
      style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      onClick={(e) => {
        // Klikken op de strook zelf (niet op een knop, fader of veld) selecteert hem.
        if (wasDragged?.current || (e.target as Element).closest("button, input, .mfader, .knob, .osel, .slot")) return;
        st.onSelect?.(e);
      }}
    >
      <div className="sec ins">
        {["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"].slice(0, MAX_INSERTS).map((x, i) => {
          const fx = st.inserts?.[i];
          if (!st.inserts) return <span key={x} className="slot off" />;
          if (!fx) {
            // Alleen het eerste lege vakje neemt een nieuw effect; zo blijft de volgorde dicht.
            const next = i === st.inserts.length && !!st.onAddInsert;
            return (
              <button key={x} className={`slot fx ${next ? "add" : "off"}`} disabled={!next} title={next ? s.fxAdd : undefined} onClick={(e) => st.onAddInsert?.(e)}>
                {next ? "+" : ""}
              </button>
            );
          }
          return (
            <button
              key={x}
              className={`slot fx on ${fx.bypass ? "bypass" : ""}`}
              title={`${effectName(fx, s.fxNames)}${fx.bypass ? ` (${s.fxBypass})` : ""}`}
              onClick={() => st.onOpenInsert?.(fx.id)}
              onContextMenu={(e) => st.onInsertMenu?.(fx.id, e)}
            >
              {effectName(fx, s.fxNames)}
            </button>
          );
        })}
      </div>
      <div className="sec io">
        {st.input ?? <span className="slot" />}
        <span className="slot">{st.output}</span>
      </div>
      <div className="sec pn">
        {st.pan !== null && st.onPan ? (
          <>
            <Knob value={st.pan} onChange={st.onPan} title={s.panHint} />
            <span className="lcd num">{formatPan(st.pan)}</span>
          </>
        ) : null}
      </div>
      <div className="sec bt">{st.buttons}</div>
      <div className="sec fd">
        <div className="scale num">
          {SCALE.map((d) => (
            <span key={d} style={{ bottom: `calc(var(--cap) / 2 + ${mfPos(d)} * (100% - var(--cap)))` }}>{d > 0 ? `+${d}` : d}</span>
          ))}
        </div>
        {/* Fader en meter in één: het niveau loopt door de fader, het greepje is het volume. */}
        <MeterFader vertical db={st.db} onChange={st.onDb} sources={st.meter} title={s.faderHint} />
      </div>
      <div className="lcd vol num">{formatDb(st.db)}</div>
      {renaming && st.onRename ? (
        <input
          className="plate edit"
          style={{ borderTopColor: st.color }}
          defaultValue={st.name}
          autoFocus
          maxLength={40}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            setRenaming(false);
            const v = e.target.value.trim();
            if (v && v !== st.name) st.onRename?.(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setRenaming(false);
          }}
        />
      ) : (
        <div
          className="plate"
          style={{ borderTopColor: st.color }}
          title={st.onRename ? `${st.name}. ${s.renameHint}` : st.name}
          onDoubleClick={() => st.onRename && setRenaming(true)}
          onPointerDown={onPlateDown}
        >
          <span>{st.name}</span>
        </div>
      )}
    </div>
  );
}

/**
 * De fader. Slepen schuift, met Shift fijner; Alt-klik (Option op de Mac) zet
 * hem op 0 dB, net als dubbelklikken, zoals in elke DAW.
 */
export function Fader({ db, onChange, title }: { db: number; onChange(db: number): void; title: string }) {
  const drag = useRef<{ y: number; p: number; h: number } | null>(null);
  const p = dbToFader(db);
  return (
    <div
      className="fader"
      title={title}
      onDoubleClick={() => onChange(0)}
      onPointerDown={(e) => {
        if (e.altKey) return onChange(0);
        e.currentTarget.setPointerCapture(e.pointerId);
        const box = e.currentTarget.getBoundingClientRect();
        // Naast de kap klikken springt erheen; op de kap pak je hem vast.
        const at = 1 - (e.clientY - box.top) / box.height;
        const start = Math.abs(at - p) * box.height > 10 ? at : p;
        if (start !== p) onChange(store(faderToDb(start)));
        drag.current = { y: e.clientY, p: start, h: box.height };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const next = d.p - ((e.clientY - d.y) / d.h) * (e.shiftKey ? 0.2 : 1);
        onChange(store(faderToDb(next)));
      }}
      onPointerUp={() => void (drag.current = null)}
    >
      <span className="groove" />
      <span className="cap" style={{ bottom: `calc(${p * 100}% - 10px)` }} />
    </div>
  );
}

/** Op een tiende afgerond, en niets als -100 zodat het in JSON past. */
function store(db: number): number {
  if (!Number.isFinite(db) || db <= -100) return -100;
  return Math.round(db * 10) / 10;
}

/** De panknop. Omhoog slepen is naar rechts; Alt-klik of dubbelklik zet hem in het midden. */
export function Knob({ value, onChange, title }: { value: number; onChange(v: number): void; title: string }) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const angle = value * 135;
  return (
    <svg
      className="knob"
      viewBox="0 0 30 30"
      width={30}
      height={30}
      role="slider"
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      onDoubleClick={() => onChange(0)}
      onPointerDown={(e) => {
        if (e.altKey) return onChange(0);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, v: value };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const next = Math.max(-1, Math.min(1, d.v - (e.clientY - d.y) / (e.shiftKey ? 400 : 100)));
        onChange(Math.round(next * 100) / 100);
      }}
      onPointerUp={() => void (drag.current = null)}
    >
      <title>{title}</title>
      <circle cx="15" cy="15" r="12" fill="#1c1c1d" stroke="#0e0e0f" />
      <circle cx="15" cy="15" r="9.5" fill="url(#knobface)" />
      <defs>
        <linearGradient id="knobface" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6a6a6d" />
          <stop offset="1" stopColor="#3c3c3f" />
        </linearGradient>
      </defs>
      <line x1="15" y1="15" x2="15" y2="6.5" style={{ stroke: "var(--hl)" }} strokeWidth="2" strokeLinecap="round" transform={`rotate(${angle} 15 15)`} />
    </svg>
  );
}
