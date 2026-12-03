"use client";

// De luidheidsmeter in de gereedschapsbalk (EBU R128, gemeten in de motor: engine/src/loudness.rs).
// Momentary, short-term, integrated en true peak van de master of het gekozen spoor. Rustig: vier
// getallen, geen uitleg. Integrated kleurt naar het luidheidsdoel van de export, true peak
// boven het plafond wordt rood. Klik op de bron wisselt master en spoor, klik op I begint opnieuw.
// De getallen gaan buiten React om (tien keer per seconde).

import { useEffect, useRef, useState } from "react";
import { engineLoudness } from "@/lib/nativePlayback";
import type { LoudTarget } from "@/lib/loudness";
import { VOICE } from "@/i18n/voice";

const KEYS = ["momentary", "short", "integrated", "truePeak"] as const;
type Key = (typeof KEYS)[number];
const LABEL: Record<Key, string> = { momentary: "M", short: "S", integrated: "I", truePeak: "TP" };

const fmt = (v: number | undefined) => (v == null || !(v > -100) ? "–" : v.toFixed(1));

export function LoudnessMeter({ track, trackName, target, active, preview }: {
  /** Het gekozen spoor (null: alleen de master). */
  track: string | null;
  trackName?: string;
  /** Het doel van de export: integrated kleurt ernaar, true peak boven het plafond wordt rood. */
  target?: LoudTarget | null;
  /** Of er een motor is om te vragen (anders streepjes). */
  active: boolean;
  /** In het voorbeeld van Customize toolbar: vaste getallen. */
  preview?: boolean;
}) {
  const [src, setSrc] = useState<"master" | "track">("master");
  const onTrack = src === "track" && !!track;
  const vals = useRef<Partial<Record<Key, HTMLSpanElement | null>>>({});
  const reset = useRef(false);

  useEffect(() => {
    if (!active || preview) return;
    let busy = false;
    const paint = (r: { momentary: number; short: number; integrated: number; truePeak: number } | undefined) => {
      for (const k of KEYS) {
        const el = vals.current[k];
        if (!el) continue;
        el.textContent = fmt(r?.[k]);
        if (k === "integrated") {
          const d = target && r && r.integrated > -100 ? r.integrated - target.lufs : null;
          el.dataset.state = d == null ? "" : Math.abs(d) <= 1 ? "ok" : d > 0 ? "hi" : "lo";
        }
        if (k === "truePeak") el.dataset.state = target && r && r.truePeak > target.ceiling ? "over" : "";
      }
    };
    const t = setInterval(() => {
      if (busy) return;
      busy = true;
      const again = reset.current;
      reset.current = false;
      void engineLoudness(onTrack ? [track!] : [], again)
        .then((list) => paint(list?.[onTrack ? 1 : 0]))
        .finally(() => (busy = false));
    }, 100);
    return () => clearInterval(t);
  }, [active, preview, onTrack, track, target]);

  return (
    <div className="tloud" role="group" aria-label={VOICE.loudness}>
      <button
        className="src"
        title={onTrack ? trackName : VOICE.master}
        disabled={!track && src === "master"}
        onClick={() => setSrc((v) => (v === "master" ? "track" : "master"))}
      >
        {onTrack ? (trackName ?? "") : VOICE.master}
      </button>
      {KEYS.map((k) => (
        <span
          key={k}
          className={`lv lv-${k}`}
          title={k === "integrated" ? VOICE.resetMeter : undefined}
          onClick={k === "integrated" ? () => (reset.current = true) : undefined}
        >
          <i>{LABEL[k]}</i>
          <span ref={(el) => void (vals.current[k] = el)}>{preview ? { momentary: "-17.8", short: "-16.4", integrated: "-16.0", truePeak: "-1.2" }[k] : "–"}</span>
        </span>
      ))}
    </div>
  );
}

/** Een getal om te typen (Enter of weg klikken zet het), begrensd. */
export function NumBox({ value, min, max, unit, label, onChange }: { value: number; min: number; max: number; unit: string; label?: string; onChange(v: number): void }) {
  // Tijdens het typen een eigen tekst; daarna weer de waarde.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(value);
  const commit = () => {
    const v = Number(text.replace(",", "."));
    if (Number.isFinite(v)) onChange(Math.round(Math.max(min, Math.min(max, v)) * 10) / 10);
    setDraft(null);
  };
  return (
    <label className="numbox">
      {label && <span>{label}</span>}
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          e.stopPropagation();
        }}
      />
      <span className="u">{unit}</span>
    </label>
  );
}
