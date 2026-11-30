"use client";

// Het OMD-logo als levende meter: elke kolom van de letters is een band van een
// spectrum, met muziek die erdoorheen loopt (kick, snare, hihat, bas, akkoorden,
// zelf gerekend, zonder geluid). Wat onder het niveau zit licht op in de kleur
// van zijn rij, de rest blijft zwak zichtbaar zodat je het logo altijd leest.
// Getekend op een canvas en buiten React om, zestig keer per seconde.

import { useEffect, useRef } from "react";

const O = [".#####.", "##...##", "##...##", "##...##", "##...##", "##...##", "##...##", "##...##", ".#####."];
const M = ["##...##", "###.###", "#######", "##.#.##", "##...##", "##...##", "##...##", "##...##", "##...##"];
const D = ["######.", "##...##", "##...##", "##...##", "##...##", "##...##", "##...##", "##...##", "######."];
// Van boven naar onder, zoals in brand/make.py.
const ROW = ["#ff4b3e", "#ff4b3e", "#ff7a3c", "#f5c542", "#f5c542", "#5fe08a", "#5fe08a", "#5fe08a", "#5fe08a"];
const W = 7;
const H = 9;
const GAP = 1.4;
const LETTERS = [O, M, D];
const COLS = LETTERS.length * W;
const SPAN = LETTERS.length * W + (LETTERS.length - 1) * GAP;
// Ruimte rondom voor de gloed, in cellen, zodat die nergens hard ophoudt.
const PAD = 1.6;

// Een snelle aanslag die wegsterft: x is de tijd sinds de tik in tellen.
const hit = (x: number, decay: number) => (x >= 0 ? Math.exp(-x * decay) : 0);
// Zelfde ruis voor zelfde invoer, zodat elke maat net anders klinkt maar niet springt.
const hash = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Drie kanalen zoals faders op een mixer: de O is drums, de M bas en keys, de D
 * zang. Een nummer op 112 bpm met een opbouw per acht maten: maat 1 tot 6 de
 * groove, 7 een opbouw, 8 een fill, daarna weer vol. Elke letter krijgt het
 * niveau van zijn kanaal, met per kolom een klein verschil zoals links en rechts.
 */
function music(t: number, out: Float32Array) {
  const beat = 60 / 112;
  const b = t / beat;
  const bar = Math.floor(b / 4);
  const inBar = b - bar * 4; // 0 tot 4 tellen
  const section = bar % 8;
  const build = section === 6 ? inBar / 4 : section === 7 ? 1 : 0;
  const lift = 0.85 + 0.15 * build + (section === 0 && inBar < 1 ? 0.12 : 0); // de één na de fill knalt

  // Drums: kick op 1, 2-en en 3; snare op 2 en 4; hihat op de achtsten. In de fill zestienden.
  const e = inBar * 2; // achtsten
  const kick = Math.max(hit(inBar, 6), hit(inBar - 1.5, 6), hit(inBar - 2, 6), section === 7 ? hit(inBar - 3.5, 6) : 0);
  const snare = section === 7 && inBar >= 2
    ? hit((inBar * 4) % 1, 5) * (0.7 + 0.3 * (inBar - 2) / 2)
    : Math.max(hit(inBar - 1, 4.5), hit(inBar - 3, 4.5));
  const hat = hit(e % 1, 9) * 0.45;
  const drums = Math.min(1, 0.22 + 0.7 * kick + 0.62 * snare + hat) * lift;

  // Bas en keys: noten op de achtsten met wat sustain, de keys houden een akkoord per halve maat.
  const note = hit(e % 1, 2.2) * (0.75 + 0.25 * hash(Math.floor(e) + bar * 8));
  const keys = 0.5 + 0.12 * Math.sin(t * 5.1) + 0.1 * hit(inBar % 2, 1.4);
  const bass = Math.min(1, 0.3 * keys + 0.62 * note + 0.15 * kick) * lift;

  // Zang: zinnen van anderhalve maat met lettergrepen, ademhalen ertussen.
  const phrase = (bar % 2) * 4 + inBar; // 0 tot 8 tellen over twee maten
  const singing = phrase > 0.5 && phrase < 6.5;
  const syll = 0.5 + 0.5 * Math.abs(Math.sin(b * Math.PI * (1 + hash(Math.floor(b * 2) + bar) * 0.8)));
  const swell = Math.sin(((phrase - 0.5) / 6) * Math.PI);
  const vocal = singing ? Math.min(1, (0.38 + 0.42 * swell * syll + 0.12 * hash(Math.floor(b * 4)))) * (lift + 0.08 * build) : 0.08 + 0.05 * Math.sin(t * 3);

  const chan = [drums, bass, vocal];
  for (let c = 0; c < COLS; c++) {
    const li = Math.floor(c / W);
    const k = c % W;
    // Links en rechts wijken een beetje af, het midden het minst.
    const spread = 0.06 * Math.sin(t * (2.3 + li) + k * 1.7) * Math.abs(k - (W - 1) / 2) / 3;
    out[c] = Math.min(1, Math.max(0, chan[li] + spread));
  }
}

export function OmdMeter({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const host = canvas.parentElement;

    const level = new Float32Array(COLS); // wat de meter toont (met naloop)
    const peak = new Float32Array(COLS);
    const peakAt = new Float32Array(COLS);
    const target = new Float32Array(COLS);
    let cell = 10;
    let dpr = 1;
    let w = 0;
    let h = 0;

    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      w = r.width;
      cell = w / (SPAN + 2 * PAD);
      h = cell * (H * 0.95 + 2 * PAD);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = `${h}px`;
    };

    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(cell * PAD, cell * PAD);
      const row = cell * 0.95;
      const seg = 0.7;
      let sum = 0;
      for (let li = 0; li < LETTERS.length; li++) {
        const L = LETTERS[li];
        const lx = li * (W + GAP) * cell;
        for (let c = 0; c < W; c++) {
          const col = li * W + c;
          const lit = still ? H : Math.round(level[col] * H);
          // De piek als een hele rij over de letter, niet als los blokje.
          let lp = 0;
          for (let k = 0; k < W; k++) lp = Math.max(lp, peak[li * W + k]);
          const pk = still ? -1 : Math.min(H - 1, Math.round(lp * H) - 1);
          sum += level[col];
          for (let r = 0; r < H; r++) {
            if (L[r][c] !== "#") continue;
            const fromBottom = H - 1 - r;
            const on = fromBottom < lit;
            const isPeak = fromBottom === pk && pk >= lit;
            const x = lx + c * cell + cell * 0.06;
            const y = r * row + (row * (1 - seg)) / 2;
            const sw = cell * 0.88;
            const sh = row * seg;
            ctx.globalAlpha = on ? 1 : isPeak ? 0.85 : 0.13;
            ctx.fillStyle = ROW[r];
            ctx.shadowColor = ROW[r];
            // Een zachte rand van licht, geen neon: de ledjes zelf doen het werk.
            ctx.shadowBlur = on || isPeak ? cell * 0.22 : 0;
            ctx.beginPath();
            ctx.roundRect(x, y, sw, sh, sh * 0.3);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      host?.style.setProperty("--lvl", (still ? 0.6 : sum / COLS).toFixed(3));
      void t;
    };

    size();
    const ro = new ResizeObserver(() => {
      size();
      draw(0);
    });
    ro.observe(canvas);

    if (still) {
      draw(0);
      return () => ro.disconnect();
    }

    let raf = 0;
    let visible = true;
    let last = performance.now();
    const t0 = last;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;
      music(t, target);
      for (let c = 0; c < COLS; c++) {
        // Meterballistiek: snel omhoog, langzaam terug, piek blijft even hangen.
        const v = target[c];
        level[c] = v > level[c] ? level[c] + (v - level[c]) * Math.min(1, dt * 30) : level[c] - Math.min(level[c] - v, dt * 2.4);
        if (level[c] >= peak[c]) {
          peak[c] = level[c];
          peakAt[c] = t;
        } else if (t - peakAt[c] > 0.7) {
          peak[c] = Math.max(level[c], peak[c] - dt * 0.9);
        }
      }
      draw(t);
      if (visible) raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => {
      const was = visible;
      visible = e.isIntersecting;
      if (visible && !was) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    });
    io.observe(canvas);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return <canvas ref={ref} className={className} role="img" aria-label="OhMyDAW" />;
}
