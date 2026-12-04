"use client";

// MIDI-effecten vóór het instrument (stap 6b van docs/pianoroll.md): de keten van een spoor als kaartjes onder
// elkaar, elk met aan/uit, zijn knoppen, omhoog/omlaag en weg. Onderaan erbij zetten en "Freeze to notes": de keten
// in de blokken schrijven en leegmaken. Het rekenwerk staat in src/lib/midiFx.ts.

import { useEffect } from "react";
import { MFX } from "@/i18n/midiFx";
import { MIDI_FX_PARAMS, MIDI_FX_TYPES, newMidiFx, param, type MidiFx, type MidiFxType } from "@/lib/midiFx";
import { useDragWindow } from "./useDragWindow";
import "./midifx.css";

export function MidiFxWindow({ trackName, chain, canBake, onChange, onBake, onClose }: {
  trackName: string;
  chain: MidiFx[];
  /** Er zijn blokken om vast te zetten en de keten doet iets. */
  canBake: boolean;
  onChange(chain: MidiFx[]): void;
  onBake(): void;
  onClose(): void;
}) {
  const W = 340;
  const win = useDragWindow("midifx", W, () => ({ x: Math.round((window.innerWidth - W) / 2), y: 120 }));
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

  const set = (i: number, fx: MidiFx) => onChange(chain.map((x, k) => (k === i ? fx : x)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= chain.length) return;
    const next = [...chain];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = (t: MidiFxType) => onChange([...chain, newMidiFx(t, crypto.randomUUID())]);

  return (
    <div className="fxwin mfxwin" role="dialog" aria-label={MFX.title} style={{ ...win.style, width: W }} data-noemoji>
      <div className="wt" {...win.handle}>
        <span>{MFX.title} · {trackName}</span>
        <button className="b dark x" title={MFX.close} onClick={onClose}>×</button>
      </div>
      <div className="fxb">
        {chain.map((fx, i) => (
          <div key={fx.id} className={`mfx ${fx.off ? "off" : ""}`} data-mfx={fx.type}>
            <div className="mfx-h">
              <button className={`b dark pow ${fx.off ? "" : "on"}`} title={MFX.on} aria-pressed={!fx.off} onClick={() => set(i, fx.off ? { ...fx, off: undefined } : { ...fx, off: true })} />
              <b>{MFX.names[fx.type]}</b>
              <button className="b dark" title={MFX.up} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button className="b dark" title={MFX.down} disabled={i === chain.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button className="b dark" title={MFX.remove} onClick={() => onChange(chain.filter((_, k) => k !== i))}>×</button>
            </div>
            {MIDI_FX_PARAMS[fx.type].map((d) => {
              const v = param(fx, d.key);
              const put = (x: number) => set(i, { ...fx, p: { ...fx.p, [d.key]: x } });
              return (
                <div key={d.key} className="mfx-p" data-p={d.key}>
                  <span>{MFX.params[d.key] ?? d.key}</span>
                  {d.choices ? (
                    <span className="seg">
                      {d.choices.map((c, k) => (
                        <button key={c} className={`b dark ${v === k + d.min ? "on" : ""}`} onClick={() => put(k + d.min)}>{c}</button>
                      ))}
                    </span>
                  ) : (
                    <>
                      <input type="range" min={d.min} max={d.max} step={d.step ?? 1} value={v}
                        onChange={(e) => put(Number(e.target.value))} onDoubleClick={() => put(d.def)} onKeyDown={(e) => e.stopPropagation()} />
                      <em>{v}{d.unit ?? ""}</em>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        <div className="mfx-add">
          <span>{MFX.add}</span>
          {MIDI_FX_TYPES.map((t) => (
            <button key={t} className="b dark" title={MFX.names[t]} onClick={() => add(t)}>{MFX.short[t]}</button>
          ))}
        </div>
        {chain.length > 0 && (
          <div className="mfx-f">
            <button className="b dark" disabled={!canBake} onClick={onBake}>{MFX.bake}</button>
          </div>
        )}
      </div>
    </div>
  );
}
