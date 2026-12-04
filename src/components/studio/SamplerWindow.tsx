"use client";

// De sampler (docs/sampler.md): golfvorm met start, eind, lus en stukjes (te slepen), modus, root, ADSR, filter en gain.
// Het rekenen gebeurt in de motor (engine/src/sampler.rs); dit venster verandert alleen het instrument in het project.

import { useEffect, useRef, useState } from "react";
import type { Take } from "@/db/schema";
import { SMP } from "@/i18n/sampler";
import { DEFAULT_ADSR, noteName, OPEN, SAMPLER_MODES, SLICE_BASE, type SamplerInstrument } from "@/lib/sampler";
import { rangePeaks } from "@/lib/wavePeaks";
import { useDragWindow } from "./useDragWindow";
import "./sampler.css";

type Marker = "start" | "end" | "loopStart" | "loopEnd" | `slice:${number}`;

export function SamplerWindow({ inst, take, seconds, onChange, onDetect, onClose }: {
  inst: SamplerInstrument;
  take: Take | null;
  /** Lengte van de take in seconden. */
  seconds: number;
  onChange(next: SamplerInstrument): void;
  onDetect(): void;
  onClose(): void;
}) {
  const win = useDragWindow("sampler", 560);
  const cv = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Float32Array[] | null>(null);
  const [drag, setDrag] = useState<Marker | null>(null);
  const [near, setNear] = useState(false);
  const dur = Math.max(0.001, seconds);
  const start = inst.start ?? 0;
  const end = inst.end ?? dur;
  const loop = inst.loop ?? { on: false, start, end };
  const adsr = inst.adsr ?? DEFAULT_ADSR;
  const filter = inst.filter ?? { cutoff: OPEN, res: 0 };

  useEffect(() => {
    if (!take) return;
    let alive = true;
    void rangePeaks(take, 0, dur, 540).then((p) => alive && setPeaks(p)).catch(() => {});
    return () => void (alive = false);
  }, [take, dur]);

  // Golfvorm en streepjes.
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    const x = (t: number) => (t / dur) * w;
    g.fillStyle = "rgba(255,255,255,.04)";
    g.fillRect(x(start), 0, x(end) - x(start), h);
    if (inst.mode === "classic" && loop.on) {
      g.fillStyle = "rgba(74,222,128,.12)";
      g.fillRect(x(loop.start), 0, x(loop.end) - x(loop.start), h);
    }
    const ch = peaks?.[0];
    if (ch) {
      g.fillStyle = "#7a8a9a";
      const n = ch.length;
      for (let i = 0; i < n; i++) {
        const v = Math.min(1, Math.abs(ch[i])) * (h / 2 - 4);
        g.fillRect((i / n) * w, h / 2 - v, Math.max(1, w / n), v * 2 || 1);
      }
    }
    const line = (t: number, color: string) => {
      g.fillStyle = color;
      g.fillRect(Math.round(x(t)) - 1, 0, 2, h);
    };
    line(start, "#e5e5e5");
    line(end, "#e5e5e5");
    if (inst.mode === "classic" && loop.on) {
      line(loop.start, "#4ade80");
      line(loop.end, "#4ade80");
    }
    if (inst.mode === "slice") {
      g.font = "10px system-ui";
      (inst.slices ?? [start]).forEach((t, i) => {
        line(t, "#f5c542");
        g.fillStyle = "#f5c542";
        g.fillText(noteName(36 + i), x(t) + 3, 11);
      });
    }
  }, [peaks, start, end, loop.on, loop.start, loop.end, inst.mode, inst.slices, dur]);

  const markers = (): [Marker, number][] => {
    const m: [Marker, number][] = [["start", start], ["end", end]];
    if (inst.mode === "classic" && loop.on) m.push(["loopStart", loop.start], ["loopEnd", loop.end]);
    if (inst.mode === "slice") (inst.slices ?? []).forEach((t, i) => i > 0 && m.push([`slice:${i}`, t]));
    return m;
  };
  const timeAt = (e: { clientX: number }) => {
    const b = cv.current!.getBoundingClientRect();
    return Math.min(dur, Math.max(0, ((e.clientX - b.left) / b.width) * dur));
  };
  const hit = (e: { clientX: number }): Marker | null => {
    const b = cv.current!.getBoundingClientRect();
    const px = e.clientX - b.left;
    let best: [Marker, number] | null = null;
    for (const [k, t] of markers()) {
      const d = Math.abs((t / dur) * b.width - px);
      if (d <= 6 && (!best || d < best[1])) best = [k, d];
    }
    return best?.[0] ?? null;
  };
  const move = (k: Marker, t: number) => {
    if (k === "start") onChange({ ...inst, start: Math.min(t, end - 0.001) });
    else if (k === "end") onChange({ ...inst, end: Math.max(t, start + 0.001) });
    else if (k === "loopStart") onChange({ ...inst, loop: { ...loop, start: Math.min(t, loop.end - 0.001) } });
    else if (k === "loopEnd") onChange({ ...inst, loop: { ...loop, end: Math.max(t, loop.start + 0.001) } });
    else {
      const i = Number(k.split(":")[1]);
      const s = [...(inst.slices ?? [])];
      s[i] = t;
      onChange({ ...inst, slices: s.sort((a, b) => a - b) });
    }
  };

  const num = (label: string, value: number, min: number, max: number, step: number, show: string, set: (v: number) => void, wide = false) => (
    <label className={wide ? "wide" : ""}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} />
      <em>{show}</em>
    </label>
  );
  // Filter op een log-schaal: 0 is 20 Hz, 1 is open.
  const cutPos = Math.log(filter.cutoff / 20) / Math.log(OPEN / 20);
  return (
    <div className="smpwin" role="dialog" aria-label={SMP.title} style={win.style} onKeyDown={(e) => e.key === "Escape" && onClose()} tabIndex={-1}>
      <div className="wt" {...win.handle}>
        <span>{SMP.title}</span>
        <span className="nm">{inst.name ?? take?.name ?? ""}</span>
        <button className="b dark" onClick={onClose} aria-label={SMP.close}>×</button>
      </div>
      <canvas
        ref={cv}
        className={near || drag ? "grab" : ""}
        onPointerDown={(e) => {
          const k = hit(e);
          if (!k) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(k);
        }}
        onPointerMove={(e) => {
          if (drag) move(drag, timeAt(e));
          else setNear(!!hit(e));
        }}
        onPointerUp={() => setDrag(null)}
      />
      <div className="smprow">
        <span className="seg">
          {SAMPLER_MODES.map((m) => (
            <button key={m} className={`b ${inst.mode === m ? "on" : "dark"}`} data-mode={m} onClick={() => onChange({ ...inst, mode: m })}>{SMP.modes[m]}</button>
          ))}
        </span>
        {inst.mode === "classic" && (
          <>
            <span>{SMP.root}</span>
            <input type="number" min={0} max={127} value={inst.root ?? 60} onChange={(e) => onChange({ ...inst, root: Math.max(0, Math.min(127, Math.round(Number(e.target.value)) || 0)) })} />
            <em>{noteName(inst.root ?? 60)}</em>
            <button className={`b ${loop.on ? "on" : "dark"}`} onClick={() => onChange({ ...inst, loop: { ...loop, on: !loop.on } })}>{SMP.loop}</button>
          </>
        )}
        {inst.mode === "slice" && (
          <>
            <button className="b dark" onClick={onDetect}>{SMP.detect}</button>
            <span>{SMP.slices((inst.slices ?? [start]).length, noteName(SLICE_BASE))}</span>
          </>
        )}
      </div>
      <div className="smpgrid">
        {inst.mode === "classic" && (
          <>
            {num(SMP.attack, adsr.a, 0, 2000, 1, `${adsr.a} ms`, (v) => onChange({ ...inst, adsr: { ...adsr, a: v } }))}
            {num(SMP.decay, adsr.d, 0, 4000, 5, `${adsr.d} ms`, (v) => onChange({ ...inst, adsr: { ...adsr, d: v } }))}
            {num(SMP.sustain, adsr.s, 0, 1, 0.01, `${Math.round(adsr.s * 100)}%`, (v) => onChange({ ...inst, adsr: { ...adsr, s: v } }))}
            {num(SMP.release, adsr.r, 0, 6000, 5, `${adsr.r} ms`, (v) => onChange({ ...inst, adsr: { ...adsr, r: v } }))}
            {num(SMP.cutoff, cutPos, 0, 1, 0.001, filter.cutoff >= OPEN ? "Off" : `${Math.round(filter.cutoff)} Hz`, (v) => onChange({ ...inst, filter: { ...filter, cutoff: v >= 0.999 ? OPEN : Math.round(20 * (OPEN / 20) ** v) } }), true)}
            {num(SMP.res, filter.res, 0, 1, 0.01, `${Math.round(filter.res * 100)}%`, (v) => onChange({ ...inst, filter: { ...filter, res: v } }))}
          </>
        )}
        {num(SMP.gain, inst.gain ?? 0, -36, 12, 0.5, `${(inst.gain ?? 0).toFixed(1)} dB`, (v) => onChange({ ...inst, gain: v }))}
      </div>
    </div>
  );
}
