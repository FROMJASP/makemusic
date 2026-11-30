"use client";

// Het venster van één effect in een insert: per instelling een schuif met de
// waarde erbij. Wat je verschuift hoor je meteen, ook tijdens het afspelen.

import { useDragWindow } from "./useDragWindow";
import type { StudioDict } from "@/i18n/studio";
import { EFFECTS, type Effect } from "@/lib/effects";

export function FxWindow({ effect, strip, s, onChange, onRemove, onClose }: {
  effect: Effect;
  strip: string;
  s: StudioDict;
  onChange(e: Effect): void;
  onRemove(): void;
  onClose(): void;
}) {
  const fmt = (v: number, unit: string) =>
    unit === "Hz" && v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : unit === ":1" ? `${v.toFixed(1)}:1` : `${Number.isInteger(v) ? v : v.toFixed(1)} ${unit}`;
  const win = useDragWindow("fx", 330);
  return (
    <div className="fxwin" role="dialog" aria-label={s.fxNames[effect.type]} style={win.style}>
      <div className="wt" {...win.handle}>
        <span>{strip}: {s.fxNames[effect.type]}</span>
        <button className="b dark" onClick={onClose} aria-label={s.close}>×</button>
      </div>
      <div className="fxb">
        {EFFECTS[effect.type].map((p) => {
          const v = effect.params[p.key] ?? p.def;
          return (
            <label key={p.key} className="fxp">
              <span>{s.fxParams[p.key] ?? p.key}</span>
              <input
                type="range" min={p.min} max={p.max} step={p.step} value={v}
                disabled={effect.bypass}
                onChange={(e) => onChange({ ...effect, params: { ...effect.params, [p.key]: Number(e.target.value) } })}
                onDoubleClick={() => onChange({ ...effect, params: { ...effect.params, [p.key]: p.def } })}
              />
              <span className="num v">{fmt(v, p.unit)}</span>
            </label>
          );
        })}
        <div className="fxf">
          <label><input type="checkbox" checked={!!effect.bypass} onChange={(e) => onChange({ ...effect, bypass: e.target.checked })} /> {s.fxBypassAction}</label>
          <button className="b dark" onClick={() => onChange({ ...effect, params: Object.fromEntries(EFFECTS[effect.type].map((p) => [p.key, p.def])) })}>{s.fxReset}</button>
          <button className="b dark" onClick={onRemove}>{s.fxRemove}</button>
        </div>
      </div>
    </div>
  );
}
