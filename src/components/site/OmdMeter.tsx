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

// Elke kolom tussen 0 en 1 als een band van laag naar hoog.
function band(c: number) {
  return c / (COLS - 1);
}

/** Het niveau per kolom op tijd t (seconden), 0 tot 1. Een groove op 112 bpm. */
function music(t: number, out: Float32Array) {
  const beat = 60 / 112;
  const b = t / beat;
  const inBeat = b % 1;
  const bar = Math.floor(b / 4);
  const step = Math.floor(b * 2) % 8; // achtsten in de maat
  const kick = (step === 0 || step === 3 || step === 4 || (step === 7 && bar % 2 === 1) ? 1 : 0) * Math.exp(-((b * 2) % 1) * 4);
  const snare = (Math.floor(b) % 4 === 1 || Math.floor(b) % 4 === 3 ? 1 : 0) * Math.exp(-inBeat * 5);
  const hat = Math.exp(-((b * 4) % 1) * 7) * (0.55 + 0.45 * Math.sin(b * 0.7));
  // Akkoorden en bas golven langzaam per maat, met een lichte zweving.
  const chord = 0.45 + 0.2 * Math.sin(t * 0.9 + bar) + 0.1 * Math.sin(t * 2.3);
  const bass = 0.5 + 0.25 * Math.sin(t * 1.7 + bar * 1.3);
  for (let c = 0; c < COLS; c++) {
    const f = band(c);
    const low = Math.max(0, 1 - f * 3.2);
    const mid = Math.exp(-((f - 0.45) ** 2) / 0.05);
    const high = Math.max(0, (f - 0.55) / 0.45);
    let v =
      low * (0.55 * kick + 0.45 * bass) +
      mid * (0.5 * chord + 0.55 * snare) +
      high * (0.75 * hat + 0.3 * snare) +
      0.08 * Math.sin(t * (3 + c * 0.37) + c);
    v *= 0.85 + 0.25 * Math.sin(t * 0.21 + 1.5); // het nummer ademt
    // Wat gevoelig, zoals een meter op een luid nummer: af en toe in het rood.
    out[c] = Math.min(1, Math.max(0, Math.pow(v * 1.25, 0.8)));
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
          const pk = still ? -1 : Math.min(H - 1, Math.round(peak[col] * H) - 1);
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
            ctx.shadowBlur = on || isPeak ? cell * 0.9 : 0;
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
        level[c] = v > level[c] ? level[c] + (v - level[c]) * Math.min(1, dt * 30) : level[c] - Math.min(level[c] - v, dt * 1.6);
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
