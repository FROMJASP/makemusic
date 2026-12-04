"use client";

// Modulatoren (docs/modulators.md), zoals Bitwig: een LFO of envelope op een knop. "+ LFO" of "+ Envelope", dan een knop
// aanraken (fader, pan, send, een schuif in een effectvenster): elke knop die automation kan meldt zich via useAutoValue
// en de touch-probe (autoLive.ts), net als MIDI learn. Het rekenwerk staat in src/lib/modulators.ts.

import { useEffect, useState } from "react";
import { MOD } from "@/i18n/modulators";
import { setTouchProbe, splitId, touchProbe } from "@/lib/autoLive";
import { LFO_SHAPES, rangeOf, type LfoShape, type Modulator } from "@/lib/modulators";
import type { Effect } from "@/lib/effects";
import { useDragWindow } from "./useDragWindow";
import { Select } from "./Select";
import "./modulators.css";

/** Snelheden in maten: van vier maten tot een zestiende. */
export const RATES = [4, 2, 1, 0.5, 0.25, 0.125, 0.0625];
const rateLabel = (r: number) => (r >= 1 ? `${r} ${r === 1 ? "bar" : "bars"}` : `1/${Math.round(1 / r)}`);

export interface ModOwner {
  id: string;
  name: string;
  mods: Modulator[];
  inserts?: Effect[];
}

export function ModulatorWindow({ owners, label, onChange, onClose }: {
  owners: ModOwner[];
  /** De naam van een knop (zoals een automation-baan hem noemt). */
  label(owner: string, key: string): string;
  onChange(owner: string, mods: Modulator[]): void;
  onClose(): void;
}) {
  const win = useDragWindow("modulators", 420);
  const [waiting, setWaiting] = useState<Modulator["kind"] | null>(null);

  // Wachten op een knop: de volgende aanraking kiest hem (daarna weer zoals het was, ook MIDI learn).
  useEffect(() => {
    if (!waiting) return;
    const prev = touchProbe();
    setTouchProbe((id) => {
      const [owner, key] = splitId(id);
      const o = owners.find((x) => x.id === owner);
      if (!o) return prev?.(id) ?? false;
      const [lo, hi] = rangeOf(key, o);
      const span = Number.isFinite(hi - lo) ? hi - lo : 1;
      const depth = key === "volume" || key.startsWith("send:") ? -6 : key === "pan" ? 0.5 : Math.round(span / 4);
      const m: Modulator = waiting === "lfo"
        ? { id: crypto.randomUUID(), target: key, kind: "lfo", rate: 1, depth, shape: "sine" }
        : { id: crypto.randomUUID(), target: key, kind: "env", rate: 0.25, depth, attack: 10, release: 200 };
      onChange(owner, [...o.mods, m]);
      setWaiting(null);
      return true;
    });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setWaiting(null);
    window.addEventListener("keydown", esc, true);
    return () => {
      setTouchProbe(prev);
      window.removeEventListener("keydown", esc, true);
    };
  }, [waiting, owners, onChange]);

  const set = (o: ModOwner, m: Modulator, patch: Partial<Modulator>) => onChange(o.id, o.mods.map((x) => (x.id === m.id ? { ...x, ...patch } : x)));
  const depthRange = (o: ModOwner, key: string) => {
    if (key === "volume" || key.startsWith("send:")) return 24;
    if (key === "pan") return 1;
    const [lo, hi] = rangeOf(key, o);
    return Number.isFinite(hi - lo) ? hi - lo : 1;
  };
  const rows = owners.flatMap((o) => o.mods.map((m) => ({ o, m })));
  return (
    <div className="modwin" role="dialog" aria-label={MOD.title} style={win.style}>
      <div className="wt" {...win.handle}>
        <span>{MOD.title}</span>
        <button className="b dark" onClick={onClose} aria-label={MOD.close}>×</button>
      </div>
      <div className="modadd">
        <button className={`b ${waiting === "lfo" ? "on" : "dark"}`} onClick={() => setWaiting((w) => (w === "lfo" ? null : "lfo"))}>{MOD.addLfo}</button>
        <button className={`b ${waiting === "env" ? "on" : "dark"}`} onClick={() => setWaiting((w) => (w === "env" ? null : "env"))}>{MOD.addEnv}</button>
        {waiting && <span className="modwait">{MOD.touch}</span>}
      </div>
      {!rows.length && !waiting && <p className="modempty">{MOD.empty}</p>}
      {rows.map(({ o, m }) => {
        const span = depthRange(o, m.target);
        return (
          <div key={m.id} className={`modrow ${m.bypass ? "off" : ""}`}>
            <div className="modhead">
              <label className="modon"><input type="checkbox" checked={!m.bypass} onChange={(e) => set(o, m, { bypass: !e.target.checked })} /></label>
              <b>{o.name}: {label(o.id, m.target)}</b>
              <span className="modkind">{m.kind === "lfo" ? "LFO" : MOD.env}</span>
              <button className="b dark" aria-label={MOD.remove} title={MOD.remove} onClick={() => onChange(o.id, o.mods.filter((x) => x.id !== m.id))}>×</button>
            </div>
            <div className="modgrid">
              {m.kind === "lfo" && (
                <label><span>{MOD.shape}</span>
                  <Select value={m.shape ?? "sine"} onChange={(e) => set(o, m, { shape: e.target.value as LfoShape })}>
                    {LFO_SHAPES.map((x) => <option key={x} value={x}>{MOD.shapes[x]}</option>)}
                  </Select>
                </label>
              )}
              <label><span>{m.kind === "lfo" ? MOD.rate : MOD.every}</span>
                <Select value={String(m.rate)} onChange={(e) => set(o, m, { rate: Number(e.target.value) })}>
                  {RATES.map((r) => <option key={r} value={String(r)}>{rateLabel(r)}</option>)}
                </Select>
              </label>
              <label className="wide"><span>{MOD.depth}</span>
                <input type="range" min={-span} max={span} step={span / 200} value={m.depth} onChange={(e) => set(o, m, { depth: Number(e.target.value) })} />
                <em>{Math.round(m.depth * 100) / 100}</em>
              </label>
              {m.kind === "lfo" ? (
                <label className="wide"><span>{MOD.phase}</span>
                  <input type="range" min={0} max={1} step={0.01} value={m.phase ?? 0} onChange={(e) => set(o, m, { phase: Number(e.target.value) })} />
                  <em>{Math.round((m.phase ?? 0) * 360)}°</em>
                </label>
              ) : (
                <>
                  <label className="wide"><span>{MOD.attack}</span>
                    <input type="range" min={0} max={500} step={1} value={m.attack ?? 10} onChange={(e) => set(o, m, { attack: Number(e.target.value) })} />
                    <em>{m.attack ?? 10} ms</em>
                  </label>
                  <label className="wide"><span>{MOD.release}</span>
                    <input type="range" min={5} max={4000} step={5} value={m.release ?? 200} onChange={(e) => set(o, m, { release: Number(e.target.value) })} />
                    <em>{m.release ?? 200} ms</em>
                  </label>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
