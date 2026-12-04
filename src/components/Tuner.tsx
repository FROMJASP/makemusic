"use client";

// Stemapparaat. Twee manieren tegelijk: de microfoon luistert en zegt hoeveel
// cent je ernaast zit, en elke snaar kan zijn eigen toon laten horen zodat je
// ook op het gehoor leert stemmen. De naald en de getallen gaan buiten React
// om (via refs), zoals de meters elders: twintig keer per seconde de staat
// verzetten laat het hele scherm hertekenen.

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { PRACTICE } from "@/i18n/practice";
import { audioContext, playReference } from "@/lib/audio";
import { useAudioSettings } from "@/lib/audioSettings";
import { detectPitch } from "@/lib/pitch";
import { engine, hasEngine } from "@/lib/engine";
import {
  Instrument,
  TUNINGS,
  centsBetween,
  midiToFreq,
  nearestMidi,
  noteToMidi,
  tuningById,
} from "@/lib/tunings";

const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const STORE = "makemusic.tuner";

/** Binnen zoveel cent noemen we het op toon. */
const IN_TUNE = 3;

const r2 = (v: number) => Math.round(v * 100) / 100;

function midiName(midi: number, flats: boolean): string {
  return (flats ? FLATS : SHARPS)[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

/** Monsters per meting (het venster van detectPitch). */
const FFT = 8192;

/** Waar het stemapparaat zijn geluid vandaan haalt: `fill` geeft de samplerate (0: nog niets). */
interface TunerSource {
  fill(buf: Float32Array): number;
  stop(): void;
}

/** Via de motor (de app): elke 40 ms de laatste monsters van de ingang. Null als de motor geen ingang heeft. */
async function engineSource(channel: number): Promise<TunerSource | null> {
  if (!hasEngine()) return null;
  const get = async () => {
    const raw = await engine.inputTap(channel, FFT);
    const rate = new DataView(raw).getUint32(0, true);
    return { rate, data: new Float32Array(raw.slice(4)) };
  };
  let first;
  try {
    // De motor aan met ingang (hij start pas bij afspelen of scherpstellen).
    const { ensureEngine } = await import("@/lib/nativePlayback");
    await ensureEngine(true);
    first = await get();
  } catch {
    return null; // geen motor, of een app van voor 0.109.0
  }
  if (!first.rate || first.data.length === 0) return null;
  let latest = first;
  let busy = false;
  let stopped = false;
  const timer = setInterval(() => {
    if (busy || stopped) return;
    busy = true;
    get()
      .then((x) => void (latest = x))
      .catch(() => {})
      .finally(() => void (busy = false));
  }, 40);
  return {
    fill(buf) {
      if (latest.data.length < buf.length) return 0;
      buf.set(latest.data.subarray(latest.data.length - buf.length));
      return latest.rate;
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      void engine.inputTap(-1, 0).catch(() => {});
    },
  };
}

/** Via de browser (getUserMedia en een AnalyserNode). Null als de microfoon niet mag. */
async function browserSource(deviceId: string | undefined, channel: number): Promise<TunerSource | null> {
  let media: MediaStream;
  try {
    media = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: Math.max(2, channel + 1) },
      },
    });
  } catch {
    return null;
  }
  const c = await audioContext();
  const src = c.createMediaStreamSource(media);
  const analyser = c.createAnalyser();
  analyser.fftSize = FFT;
  // Het kanaal uit de instellingen; een geluidskaart heeft er vaak meer.
  const channels = src.channelCount;
  let splitter: ChannelSplitterNode | null = null;
  if (channel > 0 && channels > channel) {
    splitter = c.createChannelSplitter(channels);
    src.connect(splitter);
    splitter.connect(analyser, channel);
  } else {
    src.connect(analyser);
  }
  // Bewust niet naar de uitgang: geen pad, dus ook geen rondzingen.
  return {
    fill(buf) {
      analyser.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>);
      return c.sampleRate;
    },
    stop() {
      src.disconnect();
      splitter?.disconnect();
      media.getTracks().forEach((t) => t.stop());
    },
  };
}

export function Tuner() {
  const { lang } = useT();
  const p = PRACTICE[lang];
  const [settings] = useAudioSettings();

  const [tuningId, setTuningId] = useState("standard");
  const [a4, setA4] = useState(440);
  const [mode, setMode] = useState<"pluck" | "hold">("pluck");
  const [locked, setLocked] = useState<number | null>(null);
  const [sounding, setSounding] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Welke snaar de microfoon nu hoort; alleen gezet als hij verandert. */
  const [heard, setHeard] = useState<number | null>(null);

  const tuning = tuningById(tuningId);
  const flats = tuning.strings.some((s) => s.includes("b"));
  const midis = tuning.strings.map((s) => noteToMidi(s)!);

  // Keuzes onthouden per browser. Pas na het laden lezen: de server kent
  // localStorage niet, en anders verschilt de eerste weergave.
  useEffect(() => {
    let saved: { tuningId?: string; a4?: number; mode?: string } = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    } catch {
      // niets bewaard of niet leesbaar
    }
    /* eslint-disable react-hooks/set-state-in-effect -- eenmalig herstellen uit de browser */
    if (saved.tuningId && TUNINGS.some((t) => t.id === saved.tuningId)) setTuningId(saved.tuningId);
    if (typeof saved.a4 === "number") setA4(saved.a4);
    if (saved.mode === "hold" || saved.mode === "pluck") setMode(saved.mode);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ tuningId, a4, mode }));
    } catch {
      // privémodus
    }
  }, [tuningId, a4, mode]);

  // --- referentietoon ------------------------------------------------------
  const stopTone = useRef<(() => void) | null>(null);
  const toneTimer = useRef<number | null>(null);

  const stopReference = useCallback(() => {
    stopTone.current?.();
    stopTone.current = null;
    if (toneTimer.current) window.clearTimeout(toneTimer.current);
    setSounding(null);
  }, []);

  const playString = async (i: number) => {
    const wasThis = sounding === i;
    stopReference();
    if (wasThis && mode === "hold") return; // tweede klik zet hem uit
    stopTone.current = await playReference(midiToFreq(midis[i], a4), mode);
    setSounding(i);
    toneTimer.current = window.setTimeout(() => setSounding(null), mode === "pluck" ? 2500 : 60000);
  };

  useEffect(() => stopReference, [stopReference]);

  // --- luisteren -----------------------------------------------------------
  const needle = useRef<SVGGElement>(null);
  const noteEl = useRef<HTMLSpanElement>(null);
  const centsEl = useRef<HTMLSpanElement>(null);
  const hzEl = useRef<HTMLSpanElement>(null);
  const statusEl = useRef<HTMLParagraphElement>(null);
  const dialEl = useRef<HTMLDivElement>(null);
  const stopListening = useRef<(() => void) | null>(null);

  // Wat de lus nodig heeft zonder opnieuw te starten.
  const live = useRef({ midis, a4, locked, flats, p });
  useEffect(() => {
    live.current = { midis, a4, locked, flats, p };
  });

  const start = useCallback(async () => {
    setError(null);
    // In de app luistert het stemapparaat via de motor (dezelfde kaart als opnemen). In het
    // venster van de Mac-app bestaat navigator.mediaDevices niet eens.
    let src = await engineSource(settings.inputChannel);
    if (!src) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(hasEngine() ? p.noEngineInput : p.micDenied);
        return;
      }
      src = await browserSource(settings.inputDeviceId, settings.inputChannel);
    }
    if (!src) {
      setError(p.micDenied);
      return;
    }
    const source = src;

    const buf = new Float32Array(FFT);
    const history: number[] = [];
    let lastHeard: number | null = null;
    let raf = 0;
    let last = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 45) return;
      last = now;

      const { midis, a4, locked, flats, p } = live.current;
      const lowest = Math.min(...midis);
      const minHz = Math.max(25, midiToFreq(lowest - 3, a4) * 0.9);
      const rate = source.fill(buf);
      if (!rate) return;
      // Voor gitaar is een half venster genoeg en dat reageert sneller.
      const view = minHz < 50 ? buf : buf.subarray(buf.length - 4096);
      const res = detectPitch(view, rate, minHz, 1500);

      if (!res || res.clarity < 0.85) {
        history.length = 0;
        if (statusEl.current) statusEl.current.textContent = p.silent;
        dialEl.current?.setAttribute("data-state", "idle");
        return;
      }

      // Mediaan over de laatste metingen; bij een sprong opnieuw beginnen.
      if (history.length && Math.abs(centsBetween(res.freq, history[history.length - 1])) > 40) history.length = 0;
      history.push(res.freq);
      if (history.length > 5) history.shift();
      const freq = [...history].sort((a, b) => a - b)[Math.floor(history.length / 2)];

      // Doelsnaar: vastgezet, of de dichtstbijzijnde.
      let target = locked;
      if (target === null) {
        let best = Infinity;
        midis.forEach((m, i) => {
          const d = Math.abs(centsBetween(freq, midiToFreq(m, a4)));
          if (d < best) {
            best = d;
            target = i;
          }
        });
      }
      const targetMidi = midis[target!];
      const cents = centsBetween(freq, midiToFreq(targetMidi, a4));
      const near = nearestMidi(freq, a4);

      // Meer dan een halve toon ernaast: dan laten we zien welke noot het wel is.
      const far = Math.abs(cents) > 60;
      const shown = far ? near.cents : cents;
      const clamped = Math.max(-50, Math.min(50, shown));
      needle.current?.setAttribute("transform", `rotate(${clamped * 1.2} 160 150)`);
      if (noteEl.current) noteEl.current.textContent = midiName(far ? near.midi : targetMidi, flats);
      if (centsEl.current) centsEl.current.textContent = `${shown > 0 ? "+" : ""}${shown.toFixed(1)}`;
      if (hzEl.current) hzEl.current.textContent = `${freq.toFixed(2)} Hz`;
      if (statusEl.current) {
        statusEl.current.textContent = far
          ? p.farOff(midiName(targetMidi, flats))
          : Math.abs(cents) <= IN_TUNE
            ? p.inTune
            : cents < 0
              ? p.tooLow
              : p.tooHigh;
      }
      dialEl.current?.setAttribute("data-state", far ? "far" : Math.abs(cents) <= IN_TUNE ? "ok" : "off");
      if (target !== lastHeard) {
        lastHeard = target;
        setHeard(target);
      }
    };
    raf = requestAnimationFrame(tick);

    stopListening.current = () => {
      cancelAnimationFrame(raf);
      source.stop();
      setHeard(null);
      dialEl.current?.setAttribute("data-state", "idle");
    };
    setListening(true);
  }, [p, settings.inputChannel, settings.inputDeviceId]);

  const stop = useCallback(() => {
    stopListening.current?.();
    stopListening.current = null;
    setListening(false);
  }, []);
  useEffect(() => () => stopListening.current?.(), []);

  const instruments: Instrument[] = ["guitar", "bass", "ukulele"];
  const n = tuning.strings.length;

  return (
    <div className="mx-auto grid max-w-4xl gap-5 lg:grid-cols-[1fr_300px]">
      <div className="flex flex-col gap-4">
        {/* De wijzerplaat */}
        <div ref={dialEl} data-state="idle" className="tuner-dial panel-soft px-4 pb-4 pt-3 text-center">
          <svg viewBox="0 0 320 170" className="mx-auto block w-full max-w-[420px]" aria-hidden>
            {Array.from({ length: 21 }, (_, i) => {
              const c = -50 + i * 5;
              const a = ((c * 1.2 - 90) * Math.PI) / 180;
              const r1 = c % 25 === 0 ? 112 : 120;
              return (
                <line
                  key={i}
                  // Afronden: server en browser rekenen sinus en cosinus net anders uit.
                  x1={r2(160 + Math.cos(a) * r1)}
                  y1={r2(150 + Math.sin(a) * r1)}
                  x2={r2(160 + Math.cos(a) * 130)}
                  y2={r2(150 + Math.sin(a) * 130)}
                  stroke={Math.abs(c) <= IN_TUNE ? "var(--sage-deep)" : "var(--ink-2)"}
                  strokeWidth={c % 25 === 0 ? 2.5 : 1.5}
                  strokeLinecap="round"
                />
              );
            })}
            <text x="30" y="160" fontSize="13" fill="var(--ink-3)" textAnchor="middle">-50</text>
            <text x="290" y="160" fontSize="13" fill="var(--ink-3)" textAnchor="middle">+50</text>
            <text x="160" y="12" fontSize="13" fill="var(--sage-deep)" textAnchor="middle">0</text>
            <g ref={needle} className="tuner-needle" transform="rotate(0 160 150)">
              <line x1="160" y1="150" x2="160" y2="34" strokeWidth="3.5" strokeLinecap="round" />
            </g>
            <circle cx="160" cy="150" r="7" fill="var(--ink)" />
          </svg>
          <div className="-mt-1 flex items-baseline justify-center gap-3">
            <span ref={noteEl} className="display text-[44px] leading-none">
              {"·"}
            </span>
            <span className="text-[14px] font-bold text-[var(--ink-2)]">
              <span ref={centsEl}>0.0</span> {p.cents}
            </span>
          </div>
          <span ref={hzEl} className="block text-[12px] text-[var(--ink-3)]">
            {" "}
          </span>
          <p ref={statusEl} className="tuner-status mt-1 text-[15px] font-bold">
            {listening ? p.silent : p.playHint}
          </p>
          <button
            onClick={listening ? stop : start}
            className={`slot ${listening ? "slot-active" : ""} mt-3 px-5 py-2 text-[14px] font-extrabold`}
          >
            {listening ? p.stopListening : p.listen}
          </button>
          {error && <p className="mt-2 text-[13px] text-[var(--rust)]">{error}</p>}
          {listening && (
            <p className="mt-2 text-[11.5px] text-[var(--ink-3)]">
              {p.inputFrom(settings.inputDeviceId ? p.channel(settings.inputChannel + 1) : p.defaultInput)}
            </p>
          )}
        </div>

        {/* De snaren: dikste links, zoals je naar je gitaar kijkt als hij op schoot ligt */}
        <div>
          <h2 className="label mb-1.5">{p.strings}</h2>
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {tuning.strings.map((note, i) => {
              const number = n - i;
              const on = sounding === i;
              const isHeard = heard === i;
              return (
                <div key={i} className="flex flex-col gap-1">
                  <button
                    onClick={() => playString(i)}
                    className={`slot ${on || isHeard ? "slot-active" : ""} flex flex-1 flex-col items-center px-1 py-2.5`}
                  >
                    <span className="text-[10.5px] font-extrabold text-[var(--ink-3)]">
                      {p.stringWord} {number}
                    </span>
                    <span className="display text-[24px] leading-tight">{note.replace(/\d+$/, "")}</span>
                    <span className="text-[11px] text-[var(--ink-3)]">
                      {note} · {midiToFreq(midis[i], a4).toFixed(1)} Hz
                    </span>
                    <span className="text-[10px] text-[var(--ink-3)]">
                      {(i === 0 || i === n - 1) && tuning.instrument !== "ukulele"
                        ? i === 0
                          ? p.thickest
                          : p.thinnest
                        : "\u00a0"}
                    </span>
                  </button>
                  <label className="flex items-center justify-center gap-1 text-[10.5px] text-[var(--ink-2)]">
                    <input
                      type="checkbox"
                      checked={locked === i}
                      onChange={(e) => setLocked(e.target.checked ? i : null)}
                    />
                    {p.onlyThis}
                  </label>
                </div>
              );
            })}
          </div>
          <p className="mt-1.5 text-[12px] text-[var(--ink-3)]">{locked === null ? p.auto : " "}</p>
        </div>
      </div>

      {/* Keuzes */}
      <aside className="flex flex-col gap-4">
        <section>
          <div className="mb-2 flex gap-1.5">
            {instruments.map((ins) => (
              <button
                key={ins}
                onClick={() => {
                  setLocked(null);
                  stopReference();
                  setTuningId(TUNINGS.find((t) => t.instrument === ins)!.id);
                }}
                className={`slot ${tuning.instrument === ins ? "slot-active" : ""} flex-1 px-2 py-1.5 text-[13px] font-bold`}
              >
                {p.instrument[ins]}
              </button>
            ))}
          </div>
          <h2 className="label mb-1">{p.tuning}</h2>
          <div className="flex flex-col gap-1">
            {TUNINGS.filter((t) => t.instrument === tuning.instrument).map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setLocked(null);
                  stopReference();
                  setTuningId(t.id);
                }}
                className={`slot ${t.id === tuningId ? "slot-active" : ""} flex items-center justify-between px-3 py-1.5 text-left text-[13px]`}
              >
                <span className="font-bold">{t.name[lang]}</span>
                <span className="text-[11.5px] text-[var(--ink-2)]">
                  {t.strings.map((s) => s.replace(/\d+$/, "")).join(" ")}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h2 className="label mb-1">{p.refTone}</h2>
          <div className="flex gap-1.5">
            {(["pluck", "hold"] as const).map((m) => (
              <button
                key={m}
                onClick={() => {
                  stopReference();
                  setMode(m);
                }}
                className={`slot ${mode === m ? "slot-active" : ""} flex-1 px-2 py-1.5 text-[13px] font-bold`}
              >
                {m === "pluck" ? p.pluck : p.hold}
              </button>
            ))}
          </div>
          {mode === "hold" && <p className="mt-1.5 text-[12px] text-[var(--ink-2)]">{p.holdHint}</p>}
        </section>

        <section>
          <h2 className="label mb-1">{p.a4Label}</h2>
          <div className="flex items-center gap-2">
            <button className="slot px-2.5 py-1 font-bold" onClick={() => setA4((v) => Math.max(415, v - 1))}>
              −
            </button>
            <span className="display w-20 text-center text-[18px]">{a4} Hz</span>
            <button className="slot px-2.5 py-1 font-bold" onClick={() => setA4((v) => Math.min(466, v + 1))}>
              +
            </button>
            {a4 !== 440 && (
              <button className="text-[12px] underline text-[var(--ink-2)]" onClick={() => setA4(440)}>
                440
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[12px] text-[var(--ink-3)]">{p.a4Hint}</p>
        </section>

        <p className="text-[12px] text-[var(--ink-3)]">{p.centsHint}</p>
      </aside>
    </div>
  );
}
