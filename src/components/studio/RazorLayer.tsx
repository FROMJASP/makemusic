"use client";

// Razor-gebieden (stap 9b van docs/regions-ux.md), zoals REAPER: Alt+Shift slepen (instelbaar, mouseMods.ts) in de sporen
// of op hun automation-banen maakt een gebied op de banen waar je overheen gaat (los van de tijdselectie), met Cmd/Ctrl
// erbij komt er een gebied bij. Een gewone sleep binnen een gebied versleept het met zijn inhoud (met Cmd/Ctrl erbij: een
// kopie); een gewone klik in de tijdlijn of Esc haalt de gebieden weg. Delete, knippen, kopiëren, plakken en dupliceren
// gaan over de gebieden (EditWindow). Deze laag tekent de gebieden als vlakken in de banen zelf en vangt het slepen op.

import { useEffect, useRef } from "react";
import { autoRow, autoTrack, tracksBetween, withArea, type RazorArea } from "@/lib/razor";
import { mouseHolds, mouseIs } from "@/lib/mouseMods";
import "./razor.css";

const TRACKS = ".lane.trk[data-track]:not(.special):not(.autolane):not(.masterlane)";
const AUTOS = ".lane.autolane[data-auto]";
const ROWS = `${TRACKS}, ${AUTOS}`;

/** De rij-id van een baan: het spoor, of `auto:<spoor>` voor een automation-baan. */
const rowOf = (lane: HTMLElement) => (lane.dataset.auto ? autoRow(lane.dataset.auto) : (lane.dataset.track ?? ""));
/** De banen in schermvolgorde, zoals ze in de tijdlijn staan (sporen en hun automation-banen). */
export function razorOrder(): string[] {
  return [...document.querySelectorAll<HTMLElement>(ROWS)].map(rowOf).filter(Boolean);
}
const laneEl = (row: string) => {
  const t = autoTrack(row);
  return document.querySelector<HTMLElement>(t ? `.lane.autolane[data-auto="${CSS.escape(t)}"]` : TRACKS.replace("[data-track]", `[data-track="${CSS.escape(row)}"]`));
};

export function RazorLayer({ areas, barW, snap, onChange, onMove, keyOf, enabled }: {
  areas: RazorArea[];
  barW: number;
  /** Op het raster zetten (maten). */
  snap(bar: number): number;
  onChange(a: RazorArea[]): void;
  /** Verslepen: `dBars` maten en `dRows` banen verder, `copy` laat het origineel staan. */
  onMove(dBars: number, dRows: number, copy: boolean): void;
  /** De lijn die een automation-baan nu toont. */
  keyOf(row: string): string | undefined;
  enabled: boolean;
}) {
  const live = useRef({ areas, barW, snap, onChange, onMove, keyOf, enabled });
  useEffect(() => {
    live.current = { areas, barW, snap, onChange, onMove, keyOf, enabled };
  });

  // Vangen vóór de banen en regions het slepen zien.
  useEffect(() => {
    const laneAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(ROWS) ?? null;
    const barAt = (lane: HTMLElement, x: number) => {
      const r = lane.querySelector<HTMLElement>(":scope > .tl")?.getBoundingClientRect();
      return r ? Math.max(0, (x - r.left) / live.current.barW) : 0;
    };
    const follow = (move: (e: PointerEvent) => void, end: (e: PointerEvent) => void) => {
      const up = (ev: PointerEvent) => {
        move(ev);
        end(ev);
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
    };
    const startDraw = (e: PointerEvent, lane: HTMLElement) => {
      e.preventDefault();
      e.stopPropagation();
      const L = live.current;
      const base = mouseHolds(e, "razorAdd") ? L.areas : [];
      const first = rowOf(lane);
      const from = L.snap(barAt(lane, e.clientX));
      const move = (ev: PointerEvent) => {
        const over = laneAt(ev.clientX, ev.clientY) ?? lane;
        const to = live.current.snap(barAt(lane, ev.clientX));
        live.current.onChange(withArea(base, tracksBetween(razorOrder(), first, rowOf(over)), from, to, true, live.current.keyOf));
      };
      follow(move, () => {});
    };
    const startMove = (e: PointerEvent, lane: HTMLElement, row: string) => {
      e.preventDefault();
      e.stopPropagation();
      const L = live.current;
      const x0 = e.clientX;
      const start = Math.min(...L.areas.map((a) => a.from));
      const order = razorOrder();
      let dBars = 0;
      let dRows = 0;
      let moved = false;
      const els = () => [...document.querySelectorAll<HTMLElement>(".razor")];
      const move = (ev: PointerEvent) => {
        const over = laneAt(ev.clientX, ev.clientY);
        if (!moved && Math.abs(ev.clientX - x0) < 4 && (!over || over === lane)) return;
        moved = true;
        dBars = Math.max(-start, live.current.snap(start + (ev.clientX - x0) / live.current.barW) - start);
        if (over) dRows = order.indexOf(rowOf(over)) - order.indexOf(row);
        // Voorbeeld: de vlakken schuiven mee (de inhoud verschuift pas bij loslaten).
        for (const el of els()) el.style.transform = `translateX(${dBars * live.current.barW}px)`;
      };
      const end = (ev: PointerEvent) => {
        for (const el of els()) el.style.transform = "";
        if (!moved) return void live.current.onChange([]);
        live.current.onMove(dBars, dRows, mouseHolds(ev, "razorAdd"));
      };
      follow(move, end);
    };
    const down = (e: PointerEvent) => {
      const L = live.current;
      if (!L.enabled || e.button !== 0) return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest(".tl")) return;
      if (mouseIs(e, "scrub", ["razor", "scrub"])) return;
      const lane = t.closest<HTMLElement>(ROWS);
      if (lane && mouseHolds(e, "razor")) return startDraw(e, lane);
      // Een sleep binnen een gebied (zonder of met de kopieertoetsen): verslepen. Anders de gebieden weg.
      if (lane && L.areas.length) {
        const row = rowOf(lane);
        const bar = barAt(lane, e.clientX);
        if (L.areas.some((a) => a.track === row && bar >= a.from && bar <= a.to)) return startMove(e, lane, row);
      }
      if (L.areas.length) L.onChange([]);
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
      const tl = laneEl(a.track)?.querySelector<HTMLElement>(":scope > .tl");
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
