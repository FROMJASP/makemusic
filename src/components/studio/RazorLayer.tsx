"use client";

// Razor-gebieden (stap 9b van docs/regions-ux.md), zoals REAPER: Alt+Shift slepen (instelbaar, mouseMods.ts) in de sporen maakt een gebied op de
// sporen waar je overheen gaat (los van de tijdselectie), met Cmd/Ctrl erbij komt er een gebied bij. Een gewone klik in
// de sporen of Esc haalt ze weg. Delete, knippen, kopiëren, plakken en dupliceren gaan dan over de gebieden (EditWindow).
// Deze laag tekent de gebieden als vlakken in de banen zelf (geen React in de banen) en vangt het slepen op.

import { useEffect, useRef } from "react";
import { tracksBetween, withArea, type RazorArea } from "@/lib/razor";
import { mouseHolds, mouseIs } from "@/lib/mouseMods";
import "./razor.css";

const LANES = ".lane.trk[data-track]:not(.special):not(.autolane):not(.masterlane)";

/** De sporen in schermvolgorde, zoals ze in de tijdlijn staan. */
export function razorOrder(): string[] {
  return [...document.querySelectorAll<HTMLElement>(LANES)].map((l) => l.dataset.track ?? "").filter(Boolean);
}

export function RazorLayer({ areas, barW, snap, onChange, enabled }: {
  areas: RazorArea[];
  barW: number;
  /** Op het raster zetten (maten). */
  snap(bar: number): number;
  onChange(a: RazorArea[]): void;
  enabled: boolean;
}) {
  const live = useRef({ areas, barW, snap, onChange, enabled });
  useEffect(() => {
    live.current = { areas, barW, snap, onChange, enabled };
  });

  // Vangen vóór de banen en regions het slepen zien.
  useEffect(() => {
    const laneAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(LANES) ?? null;
    const barAt = (lane: HTMLElement, x: number) => {
      const tl = lane.querySelector<HTMLElement>(":scope > .tl");
      const r = tl?.getBoundingClientRect();
      return r ? Math.max(0, (x - r.left) / live.current.barW) : 0;
    };
    const down = (e: PointerEvent) => {
      const L = live.current;
      if (!L.enabled || e.button !== 0) return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest(".tl")) return;
      const lane = t.closest<HTMLElement>(LANES);
      if (mouseIs(e, "scrub", ["razor", "scrub"])) return;
      if (!lane || !mouseHolds(e, "razor")) {
        // Een gewone klik in de tijdlijn (sporen of linialen): de gebieden weg (de klik zelf gaat gewoon door).
        if (L.areas.length) L.onChange([]);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const add = mouseHolds(e, "razorAdd");
      const base = add ? L.areas : [];
      const first = lane.dataset.track!;
      const from = L.snap(barAt(lane, e.clientX));
      const move = (ev: PointerEvent) => {
        const over = laneAt(ev.clientX, ev.clientY) ?? lane;
        const to = live.current.snap(barAt(lane, ev.clientX));
        live.current.onChange(withArea(base, tracksBetween(razorOrder(), first, over.dataset.track!), from, to, true));
      };
      const up = (ev: PointerEvent) => {
        move(ev);
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && live.current.areas.length) live.current.onChange([]);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, []);

  // Tekenen: een vlak per gebied in de baan van zijn spoor. Na elke render opnieuw, want banen komen en gaan.
  useEffect(() => {
    document.querySelectorAll(".razor").forEach((el) => el.remove());
    for (const a of areas) {
      const tl = document.querySelector<HTMLElement>(`${LANES.replace("[data-track]", `[data-track="${CSS.escape(a.track)}"]`)} > .tl`);
      if (!tl) continue;
      const el = document.createElement("div");
      el.className = "razor";
      el.style.left = `${a.from * barW}px`;
      el.style.width = `${Math.max(1, (a.to - a.from) * barW)}px`;
      tl.appendChild(el);
    }
  });
  useEffect(() => () => document.querySelectorAll(".razor").forEach((el) => el.remove()), []);
  return null;
}
