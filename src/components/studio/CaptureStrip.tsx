"use client";

// Altijd meeopnemen: een strook onder het Edit-venster met de golfvorm van wat
// er de laatste minuten op je ingangen binnenkwam, ook zonder op opnemen te
// drukken. Sleep over de golfvorm om een stuk te kiezen, sleep dat stuk naar een
// spoor (of Enter: het gekozen spoor op de cursor) en het wordt een gewone take.
//
// De motor schrijft het naar schijf en houdt pieken per 10 ms; deze strook vraagt
// acht keer per seconde alleen de nieuwe pieken op en tekent op een canvas, buiten
// React om. Wheel scrolt terug in de tijd, Ctrl/Cmd + wheel zoomt.

import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import { engine, type CapturePeaks } from "@/lib/engine";
import { ensureEngine } from "@/lib/nativePlayback";
import { CAPTURE_CHOICES, setCapture, useCaptureSettings } from "@/lib/captureSettings";
import type { MenuItem } from "./ContextMenu";

interface Data {
  sr: number;
  hop: number;
  total: number;
  oldest: number;
  first: number;
  peaks: number[];
}

export interface CaptureDrop {
  trackId: string;
  at: number;
  label: string;
}

const POLL_MS = 125;
const MIN_SPAN = 5;

const clock = (sec: number) => {
  const t = Math.max(0, Math.round(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

export function CaptureStrip({ s, channels, dropAt, onPlace, openMenu }: {
  s: StudioDict;
  /** De ingangen die de audiosporen gebruiken; die lopen mee. */
  channels: number[];
  /** Welk spoor en welke maat onder dit punt van het scherm ligt (null: geen audiospoor). */
  dropAt(x: number, y: number, alt: boolean): CaptureDrop | null;
  /** Een stuk (monsters van de capture-teller) als take op een spoor; zonder spoor het gekozen spoor op de cursor. */
  onPlace(from: number, to: number, oldest: number, drop: CaptureDrop | null): Promise<void>;
  openMenu(e: React.MouseEvent, items: MenuItem[]): void;
}) {
  const cfg = useCaptureSettings();
  const data = useRef<Data | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [state, setState] = useState<{ on: boolean; seconds: number; sr: number }>({ on: false, seconds: 0, sr: 0 });
  /** Het gekozen stuk, in monsters van de capture-teller. */
  const [sel, setSel] = useState<{ from: number; to: number } | null>(null);
  /** Rechterrand van het beeld in monsters; null is "nu" (loopt mee). */
  const [viewEnd, setViewEnd] = useState<number | null>(null);
  const [span, setSpan] = useState(60);
  const [ghost, setGhost] = useState<{ x: number; y: number; drop: CaptureDrop | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const view = useRef({ end: null as number | null, span: 60, sel: null as { from: number; to: number } | null });
  useEffect(() => {
    view.current = { end: viewEnd, span, sel };
  });

  const want = cfg.seconds > 0 && channels.length > 0;
  const chanKey = channels.join(",");

  // ------------------------------------------------------------------ tekenen
  const draw = useCallback(() => {
    const c = canvas.current;
    const d = data.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(c.clientWidth * dpr));
    const H = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    if (!d || !d.sr) return;
    const css = getComputedStyle(c);
    const wave = css.getPropertyValue("--cap-wave").trim() || "#8fb3d9";
    const old = css.getPropertyValue("--cap-gone").trim() || "#2a2a2d";
    const selc = css.getPropertyValue("--cap-sel").trim() || "rgba(120,170,255,.25)";
    const { end: vEnd, span: sp, sel: sl } = view.current;
    const end = vEnd ?? d.total;
    const spanF = sp * d.sr;
    const start = end - spanF;
    const fpx = spanF / W;
    const toX = (f: number) => ((f - start) / spanF) * W;
    // Wat niet meer bewaard is: donker.
    if (d.oldest > start) {
      ctx.fillStyle = old;
      ctx.fillRect(0, 0, Math.min(W, toX(d.oldest)), H);
    }
    if (sl) {
      ctx.fillStyle = selc;
      ctx.fillRect(toX(sl.from), 0, Math.max(1, toX(sl.to) - toX(sl.from)), H);
    }
    // De golfvorm: per kolom de hoogste piek, symmetrisch om het midden.
    ctx.fillStyle = wave;
    const mid = H / 2;
    for (let x = 0; x < W; x++) {
      const f0 = start + x * fpx;
      const f1 = f0 + fpx;
      if (f1 < d.oldest || f0 > d.total) continue;
      const i0 = Math.max(d.first, Math.floor(f0 / d.hop));
      const i1 = Math.min(d.first + d.peaks.length, Math.ceil(f1 / d.hop));
      let p = 0;
      for (let i = i0; i < i1; i++) p = Math.max(p, d.peaks[i - d.first]);
      if (!p) continue;
      const v = (p / 255) ** 2;
      const h = Math.max(1, v * (H / 2 - 2));
      ctx.fillRect(x, mid - h, 1, h * 2);
    }
    // Maatstreepjes in tijd terug: elke 10 s, 30 s of minuut, naar zoom.
    const step = sp <= 40 ? 5 : sp <= 120 ? 10 : sp <= 600 ? 60 : 300;
    ctx.fillStyle = "rgba(255,255,255,.35)";
    ctx.font = `${10 * dpr}px var(--font-inter), system-ui, sans-serif`;
    const agoEnd = (d.total - end) / d.sr;
    for (let t = Math.ceil(agoEnd / step) * step; t <= agoEnd + sp; t += step) {
      const x = toX(d.total - t * d.sr);
      ctx.fillRect(x, 0, 1, 5 * dpr);
      ctx.fillText(t === 0 ? s.captureNow : `-${clock(t)}`, x + 3 * dpr, 11 * dpr);
    }
  }, [s.captureNow]);

  // ------------------------------------------------------------------ ophalen
  useEffect(() => {
    if (unsupported) return;
    let live = true;
    let timer = 0;
    let lastSet = "";
    let wake = 0;
    const tick = async () => {
      if (!live) return;
      const d = data.current;
      try {
        const since = d ? d.first + d.peaks.length : 0;
        let r: CapturePeaks = await engine.capturePeaks(since);
        // Een nieuwe motor (andere samplerate, Setup > Audio) of opnieuw aangezet: van voren af aan.
        if (d && (r.total < d.total || r.sampleRate !== d.sr)) {
          data.current = null;
          r = await engine.capturePeaks(0);
        }
        const key = `${want ? chanKey : ""}|${want ? cfg.seconds : 0}`;
        const has = `${r.channels.join(",")}|${r.keepSeconds}`;
        if (key !== has && key !== lastSet) {
          lastSet = key;
          await engine.captureSet(want ? chanKey.split(",").map(Number) : [], want ? cfg.seconds : 0);
        } else if (key === has) {
          lastSet = key;
        }
        const cur = data.current;
        if (!cur) {
          data.current = { sr: r.sampleRate, hop: r.hop, total: r.total, oldest: r.oldest, first: r.first, peaks: [...r.peaks] };
        } else {
          cur.peaks.push(...r.peaks);
          cur.total = r.total;
          cur.oldest = r.oldest;
          // Wat de motor weggooide hier ook weg.
          const keepFrom = Math.floor(r.oldest / r.hop);
          if (keepFrom > cur.first) {
            cur.peaks.splice(0, Math.min(cur.peaks.length, keepFrom - cur.first));
            cur.first = keepFrom;
          }
        }
        setState((st) => (st.on === r.channels.length > 0 && st.seconds === r.keepSeconds && st.sr === r.sampleRate ? st : { on: r.channels.length > 0, seconds: r.keepSeconds, sr: r.sampleRate }));
        draw();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // Een app van voor 0.17.0 kent dit niet: dan geen strook.
        if (/not found|unknown|niet gevonden/i.test(msg)) {
          setUnsupported(true);
          return;
        }
        // De motor staat uit: aanzetten (met ingang), hoogstens elke vijf seconden.
        if (want && Date.now() > wake) {
          wake = Date.now() + 5000;
          void ensureEngine(true).catch(() => {});
        }
      }
      if (live) timer = window.setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [unsupported, want, chanKey, cfg.seconds, draw]);

  useEffect(() => {
    draw();
  }, [draw, sel, viewEnd, span]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(c);
    // Wiel: terug in de tijd scrollen, met Ctrl/Cmd zoomen. Niet passief, anders scrolt de pagina mee.
    const wheel = (e: WheelEvent) => {
      const d = data.current;
      if (!d) return;
      e.preventDefault();
      const { end, span: sp } = view.current;
      if (e.ctrlKey || e.metaKey) {
        const keep = Math.max(MIN_SPAN, (d.total - d.oldest) / d.sr);
        setSpan(Math.max(MIN_SPAN, Math.min(Math.max(60, keep), sp * Math.exp(e.deltaY * 0.002))));
        return;
      }
      const dx = (e.deltaX || e.deltaY) * (sp / c.clientWidth) * d.sr;
      const next = (end ?? d.total) + dx;
      setViewEnd(next >= d.total ? null : Math.max(d.oldest + sp * d.sr * 0.25, next));
    };
    c.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      c.removeEventListener("wheel", wheel);
    };
  }, [draw]);

  // ------------------------------------------------------------------ kiezen en slepen
  const frameAt = (clientX: number) => {
    const c = canvas.current!;
    const d = data.current!;
    const r = c.getBoundingClientRect();
    const end = view.current.end ?? d.total;
    const f = end - view.current.span * d.sr * (1 - (clientX - r.left) / r.width);
    return Math.max(d.oldest, Math.min(d.total, Math.round(f)));
  };

  const place = async (drop: CaptureDrop | null) => {
    const d = data.current;
    if (!sel || !d || busy) return;
    setBusy(true);
    try {
      await onPlace(sel.from, sel.to, d.oldest, drop);
    } finally {
      setBusy(false);
    }
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = data.current;
    if (e.button !== 0 || !d) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = frameAt(e.clientX);
    const x0 = e.clientX;
    const inside = sel && at >= sel.from && at <= sel.to;
    // Het beeld staat stil zolang je kiest; anders schuift je keuze onder je muis weg.
    if (viewEnd === null) setViewEnd(d.total);
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      if (inside) {
        setGhost({ x: ev.clientX, y: ev.clientY, drop: dropAt(ev.clientX, ev.clientY, ev.altKey) });
      } else {
        const b = frameAt(ev.clientX);
        setSel({ from: Math.min(at, b), to: Math.max(at, b) });
      }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setGhost(null);
      if (inside && moved) {
        const drop = dropAt(ev.clientX, ev.clientY, ev.altKey);
        if (drop) void place(drop);
        return;
      }
      if (!moved) {
        setSel(null);
        setViewEnd(null);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  if (unsupported || !cfg.visible) return null;
  const selLen = sel && state.sr ? (sel.to - sel.from) / state.sr : 0;

  const menu = (e: React.MouseEvent) => {
    e.preventDefault();
    openMenu(e, [
      { kind: "title", label: s.captureKeep.toUpperCase() },
      ...CAPTURE_CHOICES.map((sec): MenuItem => ({
        label: sec ? s.captureMinutes(sec / 60) : s.captureOff,
        checked: cfg.seconds === sec,
        onClick: () => setCapture({ seconds: sec }),
      })),
      { kind: "sep" },
      { label: s.captureHide, onClick: () => setCapture({ visible: false }) },
    ]);
  };

  return (
    <div
      className="capture"
      tabIndex={0}
      onContextMenu={menu}
      onKeyDown={(e) => {
        if (e.key === "Enter" && sel) {
          e.preventDefault();
          e.stopPropagation();
          void place(null);
        } else if (e.key === "Escape") {
          e.stopPropagation();
          setSel(null);
          setViewEnd(null);
        }
      }}
    >
      <div className="caph">
        <b>{s.capture}</b>
        <span className={`capdot ${state.on ? "on" : ""}`} title={state.on ? s.captureOnHint : s.captureOffHint} />
        <small>
          {!want ? (cfg.seconds ? s.captureNoTracks : s.captureOff) : state.on ? s.captureLast(Math.round(state.seconds / 60)) : s.captureStarting}
        </small>
        {sel && (
          <span className="capsel num">
            {clock(selLen)}
            <button className="b dark" disabled={busy} title={s.capturePlaceHint} onClick={() => void place(null)}>{s.capturePlace}</button>
          </span>
        )}
        {viewEnd !== null && !sel && (
          <button className="b dark caplive" onClick={() => setViewEnd(null)}>{s.captureNow}</button>
        )}
      </div>
      <canvas ref={canvas} className="capwave" onPointerDown={down} title={s.captureHint} />
      {ghost && (
        <div className="capghost" style={{ left: ghost.x + 12, top: ghost.y + 10 }}>
          {ghost.drop ? ghost.drop.label : s.captureDropHint}
        </div>
      )}
    </div>
  );
}
