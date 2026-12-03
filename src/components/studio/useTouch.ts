"use client";

// Aanraken in het Edit-venster (touchscreen en tablet, 3-12-2026). Eén vinger doet wat de
// muis doet (tikken selecteert, slepen verplaatst een region of selecteert tijd), want
// pointer-events zijn voor beide gelijk. Hier alleen wat een muis niet heeft:
// - twee vingers: knijpen zoomt rond het punt tussen de vingers, schuiven scrolt;
// - lang drukken (500 ms stil): het menu van wat eronder ligt.
// Muis, pen en trackpad komen hier niet langs (alleen pointerType "touch").

import { useEffect, useRef } from "react";
import "./touch.css";

export interface TouchHandlers {
  /** Knijpen: de nieuwe breedte van een maat, met de maat die onder het punt `x` (px vanaf het begin van de tijdlijn) moet blijven. */
  pinch: (barW: number, anchorBar: number, x: number) => void;
  barW: () => number;
  /** Waar de tijdlijn begint in het venster (na de spoorkoppen). */
  timelineLeft: () => number;
  /** Lang drukken, vlak voor het menu: bv. de cursor op de vinger zetten. */
  onLongPress?: (clientX: number, clientY: number, target: Element) => void;
}

const LONG_MS = 500;
const SLOP = 10;
const mine = new WeakSet<Event>();

type Pt = { x: number; y: number; x0: number; y0: number; target: Element };

/** Een pointer-event dat wij zelf sturen (om een sleep van de eerste vinger af te sluiten). */
function fake(type: string, id: number, p: Pt) {
  const ev = new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: true, clientX: p.x0, clientY: p.y0, button: 0, buttons: 0, bubbles: true, cancelable: true, composed: true });
  mine.add(ev);
  p.target.dispatchEvent(ev);
  // Wie de pointer vasthield laat hem los, anders gaan de volgende bewegingen nog naar hem.
  for (let el: Element | null = p.target; el; el = el.parentElement) if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
}

export function useTouch(ref: React.RefObject<HTMLElement | null>, h: TouchHandlers, deps: unknown[] = []) {
  const hr = useRef(h);
  useEffect(() => {
    hr.current = h;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pts = new Map<number, Pt>();
    let mode: "none" | "one" | "two" | "press" = "none";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastTouch = 0;
    let g: { dist: number; bar: number; w: number; top: number; my: number } | null = null;

    const mid = () => {
      const [a, b] = [...pts.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };
    const xIn = (clientX: number) => clientX - el.getBoundingClientRect().left - hr.current.timelineLeft();
    const swallow = (e: Event) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || mine.has(e)) return;
      lastTouch = Date.now();
      const p: Pt = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, target: e.target as Element };
      if (mode === "none") {
        pts.set(e.pointerId, p);
        mode = "one";
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (mode !== "one") return;
          const [[id, q]] = [...pts.entries()];
          mode = "press";
          fake("pointerup", id, q);
          hr.current.onLongPress?.(q.x0, q.y0, q.target);
          navigator.vibrate?.(8);
          // Een beeld later, zodat het menu de cursor van onLongPress al kent.
          setTimeout(() => {
            const ctx = new MouseEvent("contextmenu", { clientX: q.x0, clientY: q.y0, button: 2, bubbles: true, cancelable: true, composed: true });
            mine.add(ctx);
            q.target.dispatchEvent(ctx);
          }, 30);
        }, LONG_MS);
        return;
      }
      swallow(e);
      if (mode === "one" && pts.size === 1) {
        // De tweede vinger: wat de eerste begon wordt een tik op zijn beginplek (geen verschuiving).
        clearTimeout(timer);
        const [[id, q]] = [...pts.entries()];
        fake("pointerup", id, q);
        pts.set(e.pointerId, p);
        mode = "two";
        const m = mid();
        const w = hr.current.barW();
        g = { dist: m.d, w, bar: (el.scrollLeft + xIn(m.x)) / w, top: el.scrollTop, my: m.y };
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || mine.has(e)) return;
      const p = pts.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (mode === "one") {
        if (Math.hypot(p.x - p.x0, p.y - p.y0) > SLOP) clearTimeout(timer);
        return;
      }
      swallow(e);
      if (mode !== "two" || !g || pts.size < 2) return;
      const m = mid();
      const w = Math.max(24, Math.min(240, g.w * (m.d / g.dist)));
      const x = xIn(m.x);
      if (Math.abs(w - hr.current.barW()) > 0.01) hr.current.pinch(w, g.bar, x);
      else el.scrollLeft = Math.max(0, g.bar * w - x);
      el.scrollTop = Math.max(0, g.top - (m.y - g.my));
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || mine.has(e)) return;
      lastTouch = Date.now();
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (mode === "one") {
        clearTimeout(timer);
        mode = "none";
        return;
      }
      swallow(e);
      // Eén vinger van twee los: de rest van het gebaar doet niets meer, tot alles los is.
      if (mode === "two") g = null;
      if (!pts.size) mode = "none";
    };
    // Het eigen menu van de browser bij lang drukken: dat doen wij al.
    const ctx = (e: MouseEvent) => {
      if (mine.has(e)) return;
      if (pts.size || Date.now() - lastTouch < 800) swallow(e);
    };
    const o = { capture: true, passive: false } as const;
    el.addEventListener("pointerdown", down, o);
    el.addEventListener("pointermove", move, o);
    // Loslaten op window: een tik op iets dat bij het indrukken verdwijnt (een menu) laat anders een vinger achter.
    window.addEventListener("pointerup", up, o);
    window.addEventListener("pointercancel", up, o);
    el.addEventListener("contextmenu", ctx, o);
    return () => {
      clearTimeout(timer);
      el.removeEventListener("pointerdown", down, o);
      el.removeEventListener("pointermove", move, o);
      window.removeEventListener("pointerup", up, o);
      window.removeEventListener("pointercancel", up, o);
      el.removeEventListener("contextmenu", ctx, o);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
