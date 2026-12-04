"use client";

// Het venster van één effect in een insert: per instelling een schuif met de
// waarde erbij. Wat je verschuift hoor je meteen, ook tijdens het afspelen.

import { KEY_NAMES, SCALE_NAMES } from "@/lib/tuneFx";
import { SAT_MODES } from "@/lib/satFx";
import { FILTER_NAMES, LFO_SHAPE_NAMES } from "@/lib/modFx";
import { useDragWindow } from "./useDragWindow";
import type { StudioDict } from "@/i18n/studio";
import { EFFECTS, effectName, takesKey, type Effect } from "@/lib/effects";
import { Select } from "./Select";
import { useLayoutEffect, useRef, useState } from "react";
import { VOICE } from "@/i18n/voice";
import { autoId, useAutoValue } from "@/lib/autoLive";
import { fxKey } from "@/lib/automation";
import { abCopy, abSelect, abSide } from "@/lib/abCompare";
import { AB } from "@/i18n/ab";
import { EqEditor } from "./EqEditor";

export function FxWindow({ effect, strip, s, onChange, onAb, onRemove, onClose, plugin, auto, keys, onLearn, learnFromSel }: {
  effect: Effect;
  strip: string;
  s: StudioDict;
  onChange(e: Effect): void;
  /** A/B: wisselen of kopiëren (plug-ins: via de motor). Zonder: hier zelf, via `onChange`. */
  onAb?: (op: "a" | "b" | "copy") => void;
  onRemove(): void;
  onClose(): void;
  /** Bij een plug-in van anderen: hoe de motor hem laadde (null: nog niet bekend). */
  plugin?: { name: string | null; latency: number; error: string | null; sidechain?: number } | null;
  /** Van wie de automationlijnen zijn (spoor-id of `__master`): de schuiven volgen ze. */
  auto?: string;
  /** Sidechain: de sporen die de sleutel kunnen geven (`ok` uit: een kring). Zonder: geen keuze. */
  keys?: { id: string; name: string; ok: boolean }[];
  /** Ruisonderdrukking: het ruisprofiel leren (uit de selectie, anders het stilste stuk). */
  onLearn?: () => Promise<boolean>;
  learnFromSel?: boolean;
}) {
  const [learning, setLearning] = useState(false);
  const fmt = (v: number, unit: string) =>
    unit === "key" ? (KEY_NAMES[Math.round(v)] ?? "") : unit === "scale" ? (SCALE_NAMES[Math.round(v)] ?? "") : unit === "satmode" ? (SAT_MODES[Math.round(v)] ?? "") : unit === "lfoshape" ? (LFO_SHAPE_NAMES[Math.round(v)] ?? "") : unit === "filtertype" ? (FILTER_NAMES[Math.round(v)] ?? "") : unit === "Q" ? v.toFixed(1) :
    unit === "Hz" && v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : unit === "Hz" && v < 10 ? `${v.toFixed(2)} Hz` : unit === ":1" ? `${v.toFixed(1)}:1` : `${Number.isInteger(v) ? v : v.toFixed(1)} ${unit}`;
  const win = useDragWindow("fx", effect.type === "eq" ? 640 : 330);
  return (
    <div className={`fxwin${effect.type === "eq" ? " eqwin" : ""}`} role="dialog" aria-label={effectName(effect, s.fxNames)} style={win.style}>
      <div className="wt" {...win.handle}>
        <span>{strip}: {effectName(effect, s.fxNames)}</span>
        <AbSwitch effect={effect} onAb={onAb ?? ((op) => onChange(op === "copy" ? abCopy(effect) : abSelect(effect, op)))} />
        <button className="b dark" onClick={onClose} aria-label={s.close}>×</button>
      </div>
      <div className="fxb">
        {effect.type === "plugin" && (
          <div className="fxplug">
            <span>{effect.plugin?.vendor}</span>
            {plugin?.error ? (
              <span className="err" title={plugin.error}>{/not found|niet gevonden|No such file|dlopen/i.test(plugin.error) ? s.fxPluginMissing : s.fxPluginFailed}</span>
            ) : plugin?.latency ? (
              <span className="num">{plugin.latency} smp</span>
            ) : null}
          </div>
        )}
        {keys && takesKey(effect) && (effect.type !== "plugin" || !!plugin?.sidechain || !!effect.sidechain) && (
          <div className="fxkey">
            <span>{s.fxKey}</span>
            <Select
              value={effect.sidechain?.from ?? ""}
              onChange={(e) => {
                const from = e.target.value;
                const rest = { ...effect };
                delete rest.sidechain;
                onChange(from ? { ...rest, sidechain: { from, ...(effect.sidechain?.pre ? { pre: true } : {}) } } : rest);
              }}
            >
              <option value="">{s.fxKeyOff}</option>
              {keys.map((k) => (
                <option key={k.id} value={k.id} disabled={!k.ok && k.id !== effect.sidechain?.from}>{k.name}</option>
              ))}
            </Select>
            <button
              className={`b dark${effect.sidechain?.pre ? " on" : ""}`}
              disabled={!effect.sidechain}
              title={s.fxKeyPreTip}
              aria-pressed={!!effect.sidechain?.pre}
              onClick={() => effect.sidechain && onChange({ ...effect, sidechain: { from: effect.sidechain.from, ...(effect.sidechain.pre ? {} : { pre: true }) } })}
            >
              {s.fxKeyPre}
            </button>
          </div>
        )}
        {effect.type === "denoise" && onLearn && (
          <div className="fxlearn">
            <button
              className={`b dark${effect.profile ? "" : " on"}`}
              disabled={learning || !!effect.bypass}
              title={learnFromSel ? VOICE.learnSel : VOICE.learnAuto}
              onClick={() => {
                setLearning(true);
                void onLearn().finally(() => setLearning(false));
              }}
            >
              {learning ? VOICE.learning : effect.profile ? VOICE.learnAgain : VOICE.learn}
            </button>
            {effect.profile && <span className="ok" aria-hidden>✓</span>}
          </div>
        )}
        {effect.type === "eq" ? (
          <EqEditor effect={effect} disabled={!!effect.bypass} auto={auto} onChange={onChange} />
        ) : EFFECTS[effect.type].map((p) => (
          <FxParam
            key={p.key}
            label={s.fxParams[p.key] ?? p.key}
            p={p}
            value={effect.params[p.key] ?? p.def}
            disabled={!!effect.bypass}
            fmt={fmt}
            auto={auto && p.auto !== false ? autoId(auto, fxKey(effect.id, p.key)) : undefined}
            onChange={(v) => onChange({ ...effect, params: { ...effect.params, [p.key]: v } })}
          />
        ))}
        <div className="fxf">
          <label><input type="checkbox" checked={!!effect.bypass} onChange={(e) => onChange({ ...effect, bypass: e.target.checked })} /> {s.fxBypassAction}</label>
          {effect.type !== "plugin" && (
            <button className="b dark" onClick={() => onChange({ ...effect, params: Object.fromEntries(EFFECTS[effect.type].map((p) => [p.key, p.def])) })}>{s.fxReset}</button>
          )}
          <button className="b dark" onClick={onRemove}>{s.fxRemove}</button>
        </div>
      </div>
    </div>
  );
}

/** Eén schuif: volgt zijn automationlijn (buiten React om); slepen schrijft in Touch, Latch en Write. */
function FxParam({ label, p, value, disabled, fmt, auto, onChange }: {
  label: string;
  p: { min: number; max: number; step: number; def: number; unit: string };
  value: number;
  disabled: boolean;
  fmt(v: number, unit: string): string;
  auto?: string;
  onChange(v: number): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const num = useRef<HTMLSpanElement>(null);
  const ctl = useAutoValue(auto, value, (v) => {
    if (input.current) input.current.value = String(v);
    if (num.current) num.current.textContent = fmt(v, p.unit);
  });
  const set = (v: number) => {
    if (!ctl.move(v)) onChange(v);
  };
  // Ongecontroleerd: React zou de schuif anders tijdens het schrijven terugzetten.
  useLayoutEffect(() => {
    if (input.current) input.current.value = String(ctl.shown());
  });
  return (
    <label className="fxp" data-midi={auto}>
      <span>{label}</span>
      <input
        ref={input}
        type="range" min={p.min} max={p.max} step={p.step} defaultValue={value}
        disabled={disabled}
        onPointerDown={() => ctl.start()}
        onPointerUp={() => ctl.end()}
        onPointerCancel={() => ctl.end()}
        onChange={(e) => set(Number(e.target.value))}
        onDoubleClick={() => {
          ctl.start();
          set(p.def);
          ctl.end();
        }}
      />
      <span className="num v" ref={num}>{fmt(value, p.unit)}</span>
    </label>
  );
}

/** A|B en kopiëren, klein in de kop van het venster (zoals Ableton 12.3). */
export function AbSwitch({ effect, onAb }: { effect: Effect; onAb: (op: "a" | "b" | "copy") => void }) {
  const on = abSide(effect);
  const off = on === "a" ? "B" : "A";
  return (
    <span className="abswitch" title={AB.compare} onPointerDown={(e) => e.stopPropagation()}>
      <span className="seg">
        <button className={on === "a" ? "on" : ""} aria-pressed={on === "a"} onClick={() => onAb("a")}>A</button>
        <button className={on === "b" ? "on" : ""} aria-pressed={on === "b"} onClick={() => onAb("b")}>B</button>
      </span>
      <button className="abcopy" title={AB.copyTip(on.toUpperCase(), off)} aria-label={AB.copyTip(on.toUpperCase(), off)} onClick={() => onAb("copy")}>
        <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden><rect x="1.5" y="3.5" width="6" height="7" rx="1" fill="none" stroke="currentColor" /><path d="M4.5 3.5V2a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5H7.5" fill="none" stroke="currentColor" /></svg>
      </button>
    </span>
  );
}
