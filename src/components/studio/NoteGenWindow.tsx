"use client";

// Generators in de piano roll (zoals Ableton 12): Rhythm, Seed en Stacks maken noten over het hele blok. Kies een
// soort, zet de knoppen en druk Generate (vervangt; Rhythm alleen zijn eigen toon) of Add (erbij). Elke keer is één
// undo-stap. De knoppen blijven per computer bewaard. Het rekenwerk staat in src/lib/noteGen.ts.

import { useEffect, useState } from "react";
import { PR } from "@/i18n/pianoroll";
import { GEN_PARAMS, GEN_TYPES, genDefaults, genParam, type GenParams, type GenType } from "@/lib/noteGen";
import { pitchName } from "@/lib/midi";
import { useDragWindow } from "./useDragWindow";
import "./midifx.css";

const STORE = "ohmydaw-notegen";
type Saved = { type: GenType; p: Partial<Record<GenType, GenParams>> };

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Saved | null;
    if (s && GEN_TYPES.includes(s.type)) return { type: s.type, p: s.p ?? {} };
  } catch {}
  return { type: "rhythm", p: {} };
}

export function NoteGenWindow({ onGenerate, onClose }: {
  onGenerate(type: GenType, p: GenParams, replace: boolean): void;
  onClose(): void;
}) {
  const W = 340;
  const win = useDragWindow("notegen", W, () => ({ x: Math.round((window.innerWidth - W) / 2), y: 120 }));
  const [st, setSt] = useState<Saved>(() => load());
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(st));
    } catch {}
  }, [st]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  const t = st.type;
  const p: GenParams = { ...genDefaults(t), ...st.p[t] };
  const put = (k: string, v: number) => setSt({ ...st, p: { ...st.p, [t]: { ...p, [k]: v } } });

  return (
    <div className="fxwin mfxwin genwin" role="dialog" aria-label={PR.gen} style={{ ...win.style, width: W }} data-noemoji>
      <div className="wt" {...win.handle}>
        <span>{PR.gen}</span>
        <button className="b dark x" title={PR.close} onClick={onClose}>×</button>
      </div>
      <div className="fxb">
        <span className="seg gentabs">
          {GEN_TYPES.map((g) => (
            <button key={g} className={`b dark ${g === t ? "on" : ""}`} data-gen={g} onClick={() => setSt({ ...st, type: g })}>{PR.genNames[g]}</button>
          ))}
        </span>
        <div className="mfx" data-gen={t}>
          {GEN_PARAMS[t].map((d) => {
            const v = genParam(t, p, d.key);
            return (
              <div key={d.key} className="mfx-p" data-p={d.key}>
                <span>{PR.genParams[d.key] ?? d.key}</span>
                {d.choices ? (
                  <span className="seg">
                    {d.choices.map((c, k) => (
                      <button key={c} className={`b dark ${v === k + d.min ? "on" : ""}`} onClick={() => put(d.key, k + d.min)}>{PR.genChoice(c)}</button>
                    ))}
                  </span>
                ) : (
                  <>
                    <input type="range" min={d.min} max={d.max} step={d.step ?? 1} value={v}
                      onChange={(e) => put(d.key, Number(e.target.value))} onDoubleClick={() => put(d.key, d.def)} onKeyDown={(e) => e.stopPropagation()} />
                    {d.key === "seed" ? (
                      <button className="b dark gendice" title={PR.genDice} onClick={() => put("seed", 1 + Math.floor(Math.random() * 999))}>{v}</button>
                    ) : (
                      <em>{d.pitch ? pitchName(v) : `${v}${d.unit ?? ""}`}</em>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
        <div className="mfx-f">
          <button className="b dark" data-act="add" onClick={() => onGenerate(t, p, false)}>{PR.genAdd}</button>
          <button className="b dark on" data-act="gen" onClick={() => onGenerate(t, p, true)}>{PR.genGo}</button>
        </div>
      </div>
    </div>
  );
}
