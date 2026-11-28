"use client";

// De drumsequencer onder in het Edit-venster, zoals de channel rack van FL
// Studio: per klank een rij stappen. Klik zet een stap aan of uit, slepen
// schildert een hele rij, rechtermuisknop of Shift-klik wisselt tussen normaal,
// accent en ghost. Bovenin het patroon, de lengte, de swing en de grooves.
// "Patroon spelen" laat alleen dit patroon in een lus horen.

import { useEffect, useRef, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import type { TrackSpec } from "@/lib/song";
import {
  emptyHits,
  grooveHits,
  GROOVES,
  patternBars,
  stepTime,
  STEPS_PER_BAR,
  VELOCITY,
  type DrumKit,
  type GrooveId,
  type Pattern,
} from "@/lib/drums";
import { auditionPad, scheduleDrums } from "@/lib/drumPlay";
import { audioContext } from "@/lib/audio";
import { getMixer } from "@/lib/mixer";

export function DrumEditor({
  track, patternId, bpm, s, onKit, onPattern, onClose,
}: {
  track: TrackSpec;
  patternId: string;
  bpm: number;
  s: StudioDict;
  onKit(fn: (kit: DrumKit) => DrumKit): void;
  onPattern(id: string): void;
  onClose(): void;
}) {
  const kit = track.drums!;
  const pattern = kit.patterns.find((p) => p.id === patternId) ?? kit.patterns[0];
  const kitRef = useRef(kit);
  const patRef = useRef(pattern);
  useEffect(() => {
    kitRef.current = kit;
    patRef.current = pattern;
  });

  const editPattern = (fn: (p: Pattern) => Pattern) =>
    onKit((k) => ({ ...k, patterns: k.patterns.map((p) => (p.id === pattern.id ? fn(p) : p)) }));

  // ---------------------------------------------------------------- patroon spelen
  const [previewing, setPreviewing] = useState(false);
  const stepRefs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    if (!previewing) return;
    let alive = true;
    let timer = 0;
    let raf = 0;
    let stopAll = () => {};
    void Promise.all([audioContext(), getMixer()]).then(([ctx, mixer]) => {
      if (!alive) return;
      const barDur = 240 / bpm;
      let next = ctx.currentTime + 0.08;
      const first = next;
      const sources: AudioBufferSourceNode[] = [];
      const pump = () => {
        const p = patRef.current;
        const len = patternBars(p);
        while (next < ctx.currentTime + 0.3) {
          sources.push(
            ...scheduleDrums(
              ctx, kitRef.current, [{ id: "pv", patternId: p.id, start: 0, bars: len }],
              { startAt: next, originBar: 0, from: 0, to: len, bpm, now: ctx.currentTime },
              mixer.input(track.id),
            ),
          );
          next += len * barDur;
        }
        if (sources.length > 400) sources.splice(0, sources.length - 400);
      };
      pump();
      timer = window.setInterval(pump, 60);
      // De lopende stap oplichten, buiten React om.
      let lit = -1;
      const follow = () => {
        raf = requestAnimationFrame(follow);
        const p = patRef.current;
        const into = (ctx.currentTime - first) % (patternBars(p) * barDur);
        if (into < 0) return;
        const stepDur = barDur / STEPS_PER_BAR;
        let step = 0;
        for (let i = 0; i < p.steps; i++) if (stepTime(i, stepDur, p.swing, p.swingOn) <= into) step = i;
        if (step !== lit) {
          stepRefs.current[lit]?.classList.remove("now");
          stepRefs.current[step]?.classList.add("now");
          lit = step;
        }
      };
      follow();
      stopAll = () => {
        sources.forEach((src) => {
          try {
            src.stop();
          } catch {
            // al klaar
          }
        });
        stepRefs.current.forEach((el) => el?.classList.remove("now"));
      };
    });
    return () => {
      alive = false;
      window.clearInterval(timer);
      cancelAnimationFrame(raf);
      stopAll();
    };
  }, [previewing, bpm, track.id]);

  async function audition(padId: string) {
    const [ctx, mixer] = await Promise.all([audioContext(), getMixer()]);
    auditionPad(ctx, kitRef.current, padId, mixer.input(track.id), ctx.currentTime + 0.01);
  }

  // ---------------------------------------------------------------- stappen zetten
  const paint = useRef<{ padId: string; value: number } | null>(null);
  useEffect(() => {
    const up = () => (paint.current = null);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);
  const setStep = (padId: string, step: number, value: number) =>
    editPattern((p) => {
      const row = [...(p.hits[padId] ?? Array.from({ length: p.steps }, () => 0))];
      row[step] = value;
      return { ...p, hits: { ...p.hits, [padId]: row } };
    });
  const cycle = (v: number) => (v === VELOCITY.normal ? VELOCITY.accent : v === VELOCITY.accent ? VELOCITY.ghost : VELOCITY.normal);

  function setSteps(n: 16 | 32) {
    editPattern((p) => ({
      ...p,
      steps: n,
      // Naar 32: de eerste maat wordt herhaald. Naar 16: de eerste maat blijft.
      hits: Object.fromEntries(Object.entries(p.hits).map(([id, row]) => [id, Array.from({ length: n }, (_, i) => row[i % p.steps] ?? 0)])),
    }));
  }

  function newPattern(copy: boolean) {
    const id = crypto.randomUUID();
    const n = kit.patterns.length + 1;
    onKit((k) => ({
      ...k,
      patterns: [
        ...k.patterns,
        copy
          ? { ...pattern, id, name: `${pattern.name} (2)`, hits: structuredClone(pattern.hits) }
          : { id, name: `${s.patternWord} ${n}`, steps: 16, swing: 0.5, swingOn: 16, hits: emptyHits(k.pads, 16) },
      ],
    }));
    onPattern(id);
  }

  const beats = Array.from({ length: pattern.steps }, (_, i) => i);
  return (
    <div className="drumed">
      <div className="dh">
        <span className="ttl">{track.name}</span>
        <select value={pattern.id} onChange={(e) => onPattern(e.target.value)} title={s.patternWord}>
          {kit.patterns.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <input
          key={pattern.id}
          className="pname"
          defaultValue={pattern.name}
          title={s.renameHint}
          onBlur={(e) => e.target.value.trim() && editPattern((p) => ({ ...p, name: e.target.value.trim().slice(0, 30) }))}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <button className="b dark" title={s.newPattern} onClick={() => newPattern(false)}>+</button>
        <button className="b dark" title={s.duplicatePattern} onClick={() => newPattern(true)}>⧉</button>
        <button
          className="b dark"
          title={s.deletePattern}
          disabled={kit.patterns.length < 2}
          onClick={() => {
            if (!window.confirm(s.deletePatternAsk(pattern.name))) return;
            const rest = kit.patterns.filter((p) => p.id !== pattern.id);
            onKit((k) => ({ ...k, patterns: k.patterns.filter((p) => p.id !== pattern.id) }));
            onPattern(rest[0].id);
          }}
        >×</button>
        <span className="sep" />
        <span className="seg">
          {([16, 32] as const).map((n) => (
            <button key={n} className={`b dark ${pattern.steps === n ? "on" : ""}`} onClick={() => setSteps(n)}>{n}</button>
          ))}
        </span>
        <label className="swing" title={s.swingHint}>
          <span>Swing</span>
          <input
            type="range" min={50} max={75} step={1}
            value={Math.round(pattern.swing * 100)}
            onChange={(e) => editPattern((p) => ({ ...p, swing: Number(e.target.value) / 100 }))}
          />
          <span className="num">{Math.round(pattern.swing * 100)}%</span>
        </label>
        <span className="seg">
          {([16, 8] as const).map((n) => (
            <button key={n} className={`b dark ${pattern.swingOn === n ? "on" : ""}`} title={s.swingOnHint} onClick={() => editPattern((p) => ({ ...p, swingOn: n }))}>1/{n}</button>
          ))}
        </span>
        <select
          value=""
          title={s.grooveHint}
          onChange={(e) => {
            const g = e.target.value as GrooveId;
            if (!g) return;
            editPattern((p) => ({ ...p, swing: GROOVES[g].swing, swingOn: GROOVES[g].swingOn, hits: grooveHits(g, kit.pads, p.steps) }));
          }}
        >
          <option value="">{s.loadGroove}</option>
          {(Object.keys(GROOVES) as GrooveId[]).map((g) => (
            <option key={g} value={g}>{s.grooves[g]}</option>
          ))}
        </select>
        <button className="b dark" title={s.clearPattern} onClick={() => editPattern((p) => ({ ...p, hits: emptyHits(kit.pads, p.steps) }))}>{s.clear}</button>
        <span className="sp" />
        <button className={`b ${previewing ? "on" : ""}`} onClick={() => setPreviewing((v) => !v)}>
          {previewing ? s.stopPattern : s.playPattern}
        </button>
        <button className="b dark" onClick={onClose} aria-label={s.close}>×</button>
      </div>
      <div className="rows" style={{ ["--steps" as string]: pattern.steps }}>
        {kit.pads.map((pad) => {
          const row = pattern.hits[pad.id] ?? [];
          return (
            <div key={pad.id} className={`pr ${pad.mute ? "muted" : ""}`}>
              <button className="pn" onPointerDown={() => void audition(pad.id)} title={s.auditionHint}>{s.drumNames[pad.sound]}</button>
              <button
                className={`b mute ${pad.mute ? "on" : ""}`}
                onClick={() => onKit((k) => ({ ...k, pads: k.pads.map((p) => (p.id === pad.id ? { ...p, mute: !p.mute } : p)) }))}
              >M</button>
              <input
                className="vol" type="range" min={-24} max={6} step={0.5} title={s.padVolume}
                value={pad.volumeDb ?? 0}
                onChange={(e) => onKit((k) => ({ ...k, pads: k.pads.map((p) => (p.id === pad.id ? { ...p, volumeDb: Number(e.target.value) } : p)) }))}
              />
              <input
                className="tune num" type="number" min={-12} max={12} step={1} title={s.padTune}
                value={pad.tune ?? 0}
                onChange={(e) => onKit((k) => ({ ...k, pads: k.pads.map((p) => (p.id === pad.id ? { ...p, tune: Math.max(-12, Math.min(12, Math.round(Number(e.target.value) || 0))) } : p)) }))}
              />
              <div className="steps">
                {beats.map((i) => {
                  const v = row[i] ?? 0;
                  const kind = v <= 0 ? "" : v >= VELOCITY.accent ? "acc" : v <= VELOCITY.ghost ? "ghost" : "on";
                  return (
                    <span
                      key={i}
                      ref={pad === kit.pads[0] ? (el) => void (stepRefs.current[i] = el) : undefined}
                      className={`st ${kind} ${Math.floor(i / 4) % 2 ? "odd" : ""}`}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        if (e.button === 2 || e.shiftKey) {
                          setStep(pad.id, i, v > 0 ? cycle(v) : VELOCITY.accent);
                          return;
                        }
                        const value = v > 0 ? 0 : VELOCITY.normal;
                        paint.current = { padId: pad.id, value };
                        setStep(pad.id, i, value);
                      }}
                      onPointerEnter={() => {
                        const pnt = paint.current;
                        if (pnt && pnt.padId === pad.id && (row[i] ?? 0) !== pnt.value) setStep(pad.id, i, pnt.value);
                      }}
                      onContextMenu={(e) => e.preventDefault()}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
