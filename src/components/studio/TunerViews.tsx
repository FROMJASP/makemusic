"use client";

// Het stemapparaat in de studio (5-12-2026, Jasper: "dat je dan zonder tuner te openen ook gewoon kan tunen", zoals de
// FM9): een blok in de gereedschapsbalk dat altijd luistert (noot, strook met de afwijking, groen als het klopt) en een
// zwevend venster dat nooit over alles heen ligt. Beide lezen tunerFeed.ts en tekenen buiten React om.

import { useEffect, useRef, useState } from "react";
import { noteName, freqOf, type Reading } from "@/lib/tuner";
import { REFS, onTunerSettings, setTunerSettings, tunerInputs, tunerSettings, watchTuner, type TunerSettings } from "@/lib/tunerFeed";
import "./tuner.css";
import { TUNINGS, noteToMidi } from "@/lib/tunings";
import { hasEngine } from "@/lib/engine";
import type { MenuItem } from "./ContextMenu";
import { useDragWindow } from "./useDragWindow";
import { useEscClose } from "./useEscClose";
import { TUNER } from "@/i18n/tuner";
import { TunerIcon } from "./ToolIcons";
import { Select } from "./Select";

function useTunerSettings(): TunerSettings {
  const [s, setS] = useState(tunerSettings);
  useEffect(() => onTunerSettings(setS), []);
  return s;
}

/** Zoveel cent of meer ernaast: rood. */
const FAR = 15;

/** Bindt een stuk DOM aan het stemapparaat: noot, naald, streepjes (strobe), getallen en de kleur. */
function useTunerDom(root: React.RefObject<HTMLElement | null>, extra?: (r: Reading | null) => void) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s);
    const letter = q(".tn-l"), acc = q(".tn-a"), oct = q(".tn-o"), needle = q(".tn-needle"), strobe = q(".tn-strobe");
    const cents = q(".tn-c"), hz = q(".tn-hz");
    let reading: Reading | null = null;
    let phase = 0;
    let raf = 0;
    let lastT = 0;
    const strobeLoop = (t: number) => {
      raf = 0;
      if (!reading || !strobe || tunerSettings().view !== "strobe") return;
      const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
      lastT = t;
      // De streepjes lopen naar rechts als je te hoog zit, naar links als te laag; stil als het klopt.
      phase += reading.cents * 2.4 * dt * (reading.inTune ? 0 : 1);
      strobe.style.backgroundPositionX = `${phase}px`;
      raf = requestAnimationFrame(strobeLoop);
    };
    const off = watchTuner((r) => {
      reading = r;
      const flats = tunerSettings().flats;
      el.classList.toggle("idle", !r);
      el.classList.toggle("held", !!r?.held);
      el.classList.toggle("intune", !!r?.inTune);
      el.classList.toggle("far", !!r && Math.abs(r.cents) >= FAR);
      el.dataset.cents = r ? r.cents.toFixed(1) : "";
      if (r) {
        const n = noteName(r.midi, flats);
        if (letter) letter.textContent = n.letter;
        if (acc) acc.textContent = n.acc;
        if (oct) oct.textContent = String(n.octave);
        if (needle) needle.style.left = `${50 + r.cents}%`;
        if (cents) cents.textContent = `${r.cents > 0 ? "+" : r.cents < 0 ? "−" : ""}${Math.abs(r.cents).toFixed(1)}`;
        if (hz) hz.textContent = `${r.freq.toFixed(2)} Hz`;
        if (!raf && tunerSettings().view === "strobe") {
          lastT = 0;
          raf = requestAnimationFrame(strobeLoop);
        }
      } else {
        if (letter) letter.textContent = "";
        if (acc) acc.textContent = "";
        if (oct) oct.textContent = "";
        if (needle) needle.style.left = "50%";
        if (cents) cents.textContent = "";
        if (hz) hz.textContent = "";
      }
      extra?.(r);
    });
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [root, extra]);
}

/** De strook: middenstreep, naald of streepjes. */
function Strip({ view, scale }: { view: TunerSettings["view"]; scale?: boolean }) {
  return (
    <span className={`tn-strip ${view}`}>
      {scale && [-50, -25, 0, 25, 50].map((c) => <i key={c} className="tn-tick" style={{ left: `${50 + c}%` }} data-c={c} />)}
      <span className="tn-strobe" />
      <i className="tn-mid" />
      <i className="tn-needle" />
    </span>
  );
}

/** Instellingen als menu (rechtsklik op het blok, of in het venster). */
export function tunerMenu(open: () => void): MenuItem[] {
  const s = tunerSettings();
  const inputs = tunerInputs();
  return [
    { label: TUNER.open, onClick: open },
    { kind: "sep" },
    {
      kind: "choice",
      label: TUNER.source,
      options: [{ label: TUNER.track, value: "track" }, ...Array.from({ length: Math.max(2, inputs) }, (_, i) => ({ label: `In ${i + 1}`, value: i }))],
      value: s.source,
      onPick: (v) => setTunerSettings({ source: v === "track" ? "track" : Number(v) }),
    },
    { kind: "choice", label: TUNER.reference, options: REFS.map((r) => ({ label: String(r), value: r })), value: s.ref, onPick: (v) => setTunerSettings({ ref: Number(v) }) },
    { kind: "choice", label: TUNER.display, options: [{ label: TUNER.needle, value: "needle" }, { label: TUNER.strobe, value: "strobe" }], value: s.view, onPick: (v) => setTunerSettings({ view: v === "strobe" ? "strobe" : "needle" }) },
    { kind: "choice", label: TUNER.names, options: [{ label: "♯", value: 0 }, { label: "♭", value: 1 }], value: s.flats ? 1 : 0, onPick: (v) => setTunerSettings({ flats: v === 1 }) },
  ];
}

/** Het blok in de gereedschapsbalk: altijd aan, klik opent het venster, rechtsklik de instellingen. */
export function InlineTuner({ open, active, onMenu, hk }: { open(): void; active: boolean; onMenu(e: React.MouseEvent): void; hk?: Record<string, string> }) {
  const root = useRef<HTMLButtonElement>(null);
  const s = useTunerSettings();
  useTunerDom(root);
  const live = hasEngine();
  return (
    <button
      ref={root}
      className={`b tnblock idle ${active ? "on" : ""} ${live ? "" : "nolive"}`}
      title={TUNER.title}
      onClick={open}
      onContextMenu={(e) => { e.preventDefault(); onMenu(e); }}
      data-tuner
      {...hk}
    >
      <span className="tn-ico"><TunerIcon /></span>
      <span className="tn-note"><b className="tn-l" /><span className="tn-a" /><sub className="tn-o" /></span>
      <Strip view={s.view} />
    </button>
  );
}

/** Het venster: groot, zwevend, te verslepen, nooit modaal. */
export function TunerWindow({ onClose }: { onClose(): void }) {
  const inputs = tunerInputs();
  useEscClose(onClose);
  const win = useDragWindow("tuner", 380);
  const s = useTunerSettings();
  const root = useRef<HTMLDivElement>(null);
  const [tuning, setTuning] = useState<string>(() => {
    try {
      return localStorage.getItem("ohmydaw-tuner-tuning") ?? "chromatic";
    } catch {
      return "chromatic";
    }
  });
  const strings = tuning === "chromatic" ? [] : (TUNINGS.find((t) => t.id === tuning)?.strings ?? []);
  const midis = strings.map((x) => noteToMidi(x));
  const chips = useRef<HTMLDivElement>(null);
  // De snaar die het dichtst bij ligt licht op (zonder React: per meting).
  const [lightString] = useState(() => (r: Reading | null) => {
    const box = chips.current;
    if (!box) return;
    const els = [...box.querySelectorAll<HTMLElement>("[data-midi]")];
    for (const e of els) e.classList.toggle("lit", !!r && Number(e.dataset.midi) === r.midi);
  });
  useTunerDom(root, lightString);
  const pickTuning = (v: string) => {
    setTuning(v);
    try {
      localStorage.setItem("ohmydaw-tuner-tuning", v);
    } catch {
      // Geen opslag: dan voor nu.
    }
  };
  return (
    <div className="tunwin" style={win.style} role="dialog" aria-label={TUNER.title}>
      <div className="wt" {...win.handle}>
        <span>{TUNER.title}</span>
        <button className="b dark" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div ref={root} className="tn-big idle">
        <div className="tn-head">
          <span className="tn-note"><b className="tn-l" /><span className="tn-a" /><sub className="tn-o" /></span>
          <span className="tn-nums"><span className="tn-c" /><span className="tn-hz" /></span>
        </div>
        <Strip view={s.view} scale />
        {!hasEngine() && <div className="tn-hint">{TUNER.appOnly}</div>}
      </div>
      <div className="tn-row">
        <label>{TUNER.source}</label>
        <span className="tn-seg">
          <button className={s.source === "track" ? "on" : ""} onClick={() => setTunerSettings({ source: "track" })}>{TUNER.track}</button>
          {Array.from({ length: Math.max(2, Math.min(inputs, 8)) }, (_, i) => (
            <button key={i} className={s.source === i ? "on" : ""} onClick={() => setTunerSettings({ source: i })}>{i + 1}</button>
          ))}
        </span>
      </div>
      <div className="tn-row">
        <label>A4</label>
        <span className="tn-seg">
          <button aria-label="-" disabled={s.ref <= REFS[0]} onClick={() => setTunerSettings({ ref: [...REFS].reverse().find((r) => r < s.ref) ?? s.ref })}>−</button>
          <span className="tn-val">{s.ref} Hz</span>
          <button aria-label="+" disabled={s.ref >= REFS[REFS.length - 1]} onClick={() => setTunerSettings({ ref: REFS.find((r) => r > s.ref) ?? s.ref })}>+</button>
        </span>
      </div>
      <div className="tn-row">
        <label>{TUNER.display}</label>
        <span className="tn-seg">
          <button className={s.view === "needle" ? "on" : ""} onClick={() => setTunerSettings({ view: "needle" })}>{TUNER.needle}</button>
          <button className={s.view === "strobe" ? "on" : ""} onClick={() => setTunerSettings({ view: "strobe" })}>{TUNER.strobe}</button>
        </span>
        <span className="tn-seg">
          <button className={!s.flats ? "on" : ""} onClick={() => setTunerSettings({ flats: false })}>♯</button>
          <button className={s.flats ? "on" : ""} onClick={() => setTunerSettings({ flats: true })}>♭</button>
        </span>
      </div>
      <div className="tn-row">
        <label>{TUNER.tuning}</label>
        <Select className="tn-tuning" value={tuning} onChange={(e) => pickTuning(String(e.target.value))}>
          <option value="chromatic">{TUNER.chromatic}</option>
          {TUNINGS.map((t) => <option key={t.id} value={t.id}>{t.name.en}</option>)}
        </Select>
      </div>
      {strings.length > 0 && (
        <div className="tn-strings" ref={chips}>
          {strings.map((x, i) => {
            const m = midis[i];
            const n = m === null ? null : noteName(m, s.flats);
            return (
              <span key={i} data-midi={m ?? ""} title={m === null ? x : `${freqOf(m, s.ref).toFixed(2)} Hz`}>
                {n ? <>{n.letter}{n.acc}<sub>{n.octave}</sub></> : x}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
