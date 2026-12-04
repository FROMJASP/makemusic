"use client";

// Het computertoetsenbord als keyboard (stap 5 van docs/pianoroll.md): A tot ' zijn pianotoetsen, de rij erboven de
// zwarte, Z en X een octaaf, C en V de aanslag. Een klein venster onderin met de toetsen; klikken speelt ook.
// Alleen zonder Cmd, Ctrl of Alt, en niet in een tekstveld: de sneltoetsen met een modifier blijven werken.

import { useEffect, useRef, useState } from "react";
import { isBlackKey, pitchName } from "@/lib/midi";
import { MIDI_IN } from "@/i18n/midiIn";
import { TYPING_KEYS, TYPING_LETTER, typingControl, typingPitch, type TypingState } from "@/lib/midiRecord";

const isText = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable='']");

export function MusicalTyping({ state, onState, onNote, onClose, closeTitle }: {
  state: TypingState;
  onState(s: TypingState): void;
  /** Aanslag (vel > 0) of los (vel 0). */
  onNote(pitch: number, vel: number): void;
  onClose(): void;
  closeTitle: string;
}) {
  const [held, setHeld] = useState<number[]>([]);
  const live = useRef({ state, onState, onNote, keys: new Map<string, number>() });
  useEffect(() => {
    live.current.state = state;
    live.current.onState = onState;
    live.current.onNote = onNote;
  });
  useEffect(() => {
    const r = live.current;
    const sync = () => setHeld([...r.keys.values()]);
    const allOff = () => {
      for (const p of r.keys.values()) r.onNote(p, 0);
      r.keys.clear();
      sync();
    };
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isText(e.target)) return;
      const next = typingControl(e.code, r.state);
      if (next) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) r.onState(next);
        return;
      }
      const p = typingPitch(e.code, r.state);
      if (p === null || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || r.keys.has(e.code)) return;
      r.keys.set(e.code, p);
      r.onNote(p, r.state.vel);
      sync();
    };
    const up = (e: KeyboardEvent) => {
      const p = r.keys.get(e.code);
      if (p === undefined) return;
      r.keys.delete(e.code);
      r.onNote(p, 0);
      sync();
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", allOff);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", allOff);
      allOff();
    };
  }, []);

  // De toetsen op het scherm: wit naast elkaar, zwart erover.
  const codes = Object.keys(TYPING_KEYS);
  const whites = codes.filter((c) => !isBlackKey(state.base + TYPING_KEYS[c]));
  const W = 26;
  const mouse = useRef<number | null>(null);
  const press = (p: number) => {
    if (mouse.current !== null) onNote(mouse.current, 0);
    mouse.current = p;
    onNote(p, state.vel);
    setHeld((h) => [...h, p]);
  };
  const release = () => {
    if (mouse.current === null) return;
    const p = mouse.current;
    mouse.current = null;
    onNote(p, 0);
    setHeld((h) => h.filter((x) => x !== p));
  };
  const key = (c: string) => {
    const p = state.base + TYPING_KEYS[c];
    const black = isBlackKey(p);
    const wi = black ? whites.findIndex((w) => state.base + TYPING_KEYS[w] > p) : whites.indexOf(c);
    return (
      <div
        key={c}
        className={`mtk ${black ? "blk" : "wht"} ${held.includes(p) ? "on" : ""}`}
        style={{ left: black ? wi * W - W * 0.3 : wi * W, width: black ? W * 0.6 : W - 1 }}
        title={pitchName(p)}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          press(p);
        }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <span>{TYPING_LETTER[c]}</span>
      </div>
    );
  };
  return (
    <div className="mtyping" data-noemoji>
      <div className="mthead">
        <span className="mtttl">{MIDI_IN.typing}</span>
        <span className="mtval" title={MIDI_IN.octave}>
          <button className="b dark" onClick={() => onState(typingControl("KeyZ", state)!)}>Z</button>
          <b>{pitchName(state.base)}</b>
          <button className="b dark" onClick={() => onState(typingControl("KeyX", state)!)}>X</button>
        </span>
        <span className="mtval" title={MIDI_IN.velocity}>
          <button className="b dark" onClick={() => onState(typingControl("KeyC", state)!)}>C</button>
          <b>{state.vel}</b>
          <button className="b dark" onClick={() => onState(typingControl("KeyV", state)!)}>V</button>
        </span>
        <button className="b dark mtx" title={closeTitle} onClick={onClose}>×</button>
      </div>
      <div className="mtkeys" style={{ width: whites.length * W }}>
        {codes.filter((c) => !isBlackKey(state.base + TYPING_KEYS[c])).map(key)}
        {codes.filter((c) => isBlackKey(state.base + TYPING_KEYS[c])).map(key)}
      </div>
    </div>
  );
}
