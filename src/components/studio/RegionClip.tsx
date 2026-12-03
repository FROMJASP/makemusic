"use client";

// Eén region op de tijdlijn, met de grepen van een slim gereedschap zoals in
// Pro Tools: het midden slepen verplaatst, een rand slepen snijdt bij, een
// bovenhoek slepen maakt een fade. Tijdens het slepen ziet alleen dit blokje de
// nieuwe stand; bij loslaten gaat hij in één keer het stuk in (en is het één
// stap om terug te draaien). Alt houdt hem los van het raster. Cmd/Ctrl op een rand
// rekt hem uit in plaats van bijsnijden (TCE, docs/stretch.md): dan wordt hij elastisch.

import { inkOn } from "@/lib/ink";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Take } from "@/db/schema";
import { takeIsHere } from "@/lib/comp";
import { rangePeaks } from "@/lib/wavePeaks";
import { barAfterFile, fileSec, Region, regionEnd, setFades, setGain, snap, stretchTo, takeSeconds, trimEnd, trimStart, type RegionTime } from "@/lib/regions";
import { regionName } from "@/i18n/stretch";
import { dbToFader, faderToDb, formatDb } from "@/lib/mixer";
import { waveHeight } from "@/lib/waveform";
import { useLayout } from "./LayoutUI";
import { cachedPeaks, useLaneDrag } from "./LaneCanvas";

export type Mode = "move" | "trimStart" | "trimEnd" | "stretchStart" | "stretchEnd" | "fadeIn" | "fadeOut" | "gain";
/** Waar de muis op een region staat, zoals de Smart Tool van Pro Tools. */
export type Zone = Mode | "select";

/**
 * De zone onder de muis. Boven in de hoeken een fade, boven in het midden het
 * volume, aan de randen bijsnijden, in de bovenste helft een tijdselectie, in de
 * onderste helft verplaatsen. Met de hand uitgerekend in verify:theory.
 */
export function zoneAt(x: number, y: number, w: number, h: number): Zone {
  const corner = Math.min(16, w * 0.25);
  const top = Math.max(14, h * 0.25);
  if (y < top) return x < corner ? "fadeIn" : x > w - corner ? "fadeOut" : "gain";
  if (x < 7) return "trimStart";
  if (x > w - 7) return "trimEnd";
  return y < top + (h - top) / 2 ? "select" : "move";
}

/** Met Cmd/Ctrl wordt bijsnijden uitrekken (TCE). */
export function withStretch(z: Zone, e: { metaKey: boolean; ctrlKey: boolean }): Zone {
  if (!(e.metaKey || e.ctrlKey)) return z;
  return z === "trimStart" ? "stretchStart" : z === "trimEnd" ? "stretchEnd" : z;
}

export function RegionClip({
  region, take, color, barW, rt, h, grid, selected, rev, hint, missingLabel, locateLabel,
  onSelect, onCommit, onLocate, onMenu, onDrag, follow = 0, canvas: cv = false,
}: {
  region: Region;
  take: Take | undefined;
  color: string;
  barW: number;
  /** Hoe regions in de tijd liggen (tempokaart en tape-stand). */
  rt: RegionTime;
  h: number;
  grid: number;
  selected: boolean;
  /** Verandert als er geluid teruggezet is: dan opnieuw kijken en tekenen. */
  rev: number;
  hint: string;
  missingLabel: string;
  locateLabel: string;
  onSelect(atBar: number): void;
  /** Bij loslaten; `mode` zegt wat er gesleept is, zodat fades en volume een crossfade laten staan. */
  onCommit(r: Region, mode: Mode): void;
  onLocate(): void;
  onMenu(e: React.MouseEvent): void;
  /** Tijdens verplaatsen: hoeveel maten hij verschoven is (null bij loslaten), voor de rest van de selectie. */
  onDrag?(deltaBars: number | null): void;
  /** Meeschuiven met een ander geselecteerd stuk dat gesleept wordt (in maten). */
  follow?: number;
  /**
   * De baan tekent hem (LaneCanvas): dan alleen een doorzichtig klikvlak, behalve
   * tijdens slepen, want dan tekent hij zichzelf en slaat het canvas hem over.
   */
  canvas?: boolean;
}) {
  const [drag, setDrag] = useState<{ mode: Mode; x: number; y: number; h: number; orig: Region; cur: Region; moved: boolean } | null>(null);
  const r = drag?.cur ?? region;
  const end = regionEnd(r, rt);
  const left = r.start * barW;
  const width = Math.max(3, (end - r.start) * barW);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [here, setHere] = useState(true);
  const scale = useLayout().waveform ?? "db";
  const laneDrag = useLaneDrag();
  /** Tekent hij zichzelf? Zonder canvas altijd, met canvas alleen tijdens slepen. */
  const own = !cv || !!drag;
  const dragging = !!drag;
  useLayoutEffect(() => {
    if (!cv || !dragging) return;
    laneDrag(region.id, true);
    return () => laneDrag(region.id, false);
  }, [cv, dragging, laneDrag, region.id]);

  // De golfvorm van precies dit stuk van het bestand.
  useEffect(() => {
    let alive = true;
    if (!take) return;
    // Wat het canvas van de baan al had: meteen tekenen, dan geen lege region bij het oppakken.
    const early = cachedPeaks(take, r.offset, r.length, rev);
    if (own && early && canvas.current) paint(canvas.current, early);
    void takeIsHere(take).then((ok) => {
      if (!alive) return;
      setHere(ok);
      if (!ok || !own) return;
      // Precies het stuk van het bestand dat deze region speelt, op de breedte van het canvas.
      const c0 = canvas.current;
      const cols = Math.max(1, Math.round((c0?.clientWidth ?? width) * (window.devicePixelRatio || 1)));
      void rangePeaks(take, r.offset, r.offset + r.length, Math.min(20000, cols)).then((lanes) => {
        const c = canvas.current;
        if (!alive || !c || !lanes.length) return;
        paint(c, lanes);
      }).catch(() => {});
    });
    function paint(c: HTMLCanvasElement, lanes: Float32Array[]) {
        const dpr = window.devicePixelRatio || 1;
        c.width = Math.max(1, Math.round(c.clientWidth * dpr));
        c.height = Math.max(1, Math.round(c.clientHeight * dpr));
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.fillStyle = "rgba(0,0,0,.62)";
        // Het volume van de region zie je terug in de golfvorm, zoals clip gain in Pro Tools.
        const level = Math.min(2, Math.pow(10, (r.gainDb ?? 0) / 20));
        const rows = Math.min(2, lanes.length);
        const rowH = c.height / rows;
        for (let k = 0; k < rows; k++) {
          const lane = lanes[k];
          const n = lane.length;
          const mid = rowH * k + rowH / 2;
          for (let x = 0; x < c.width; x++) {
            const v = lane[Math.min(n - 1, Math.floor((x / c.width) * n))] ?? 0;
            const hh = Math.max(1, waveHeight(v * level, scale) * (rowH - 2));
            ctx.fillRect(x, mid - hh / 2, 1, hh);
          }
          if (k > 0) ctx.fillRect(0, Math.round(rowH * k), c.width, 1);
        }
    }
    return () => {
      alive = false;
    };
  }, [take, r.offset, r.length, r.gainDb, width, h, rev, scale, own]);

  function down(mode: Mode) {
    return (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const el = e.currentTarget.closest(".rg") as HTMLElement;
      const b = el.getBoundingClientRect();
      const zone = withStretch(mode === "move" ? zoneAt(e.clientX - b.left, e.clientY - b.top, b.width, b.height) : mode, e);
      // Bovenste helft: een tijdselectie, zoals de tijdlijn zelf (die krijgt de klik).
      if (zone === "select") return;
      mode = zone;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const box = (e.currentTarget.closest(".rg") as HTMLElement).getBoundingClientRect();
      setDrag({ mode, x: e.clientX, y: e.clientY, h: box.height - 12, orig: region, cur: region, moved: false });
    };
  }
  function moveTo(e: React.PointerEvent<HTMLElement>) {
    if (!drag) return;
    const dx = (e.clientX - drag.x) / barW;
    const g = e.altKey ? 0 : grid;
    const o = drag.orig;
    let cur = o;
    const oEnd = regionEnd(o, rt);
    if (drag.mode === "move") cur = { ...o, start: snap(o.start + dx, g, rt.map) };
    if (drag.mode === "trimStart") cur = trimStart(o, snap(o.start + dx, g, rt.map), rt);
    if (drag.mode === "trimEnd") cur = trimEnd(o, snap(oEnd + dx, g, rt.map), rt, take ? takeSeconds(take) : o.offset + o.length);
    if (drag.mode === "stretchEnd") cur = stretchTo(o, o.start, Math.max(o.start + 1e-3, snap(oEnd + dx, g, rt.map)), rt);
    if (drag.mode === "stretchStart") cur = stretchTo(o, Math.min(oEnd - 1e-3, snap(o.start + dx, g, rt.map)), oEnd, rt, true);
    if (drag.mode === "fadeIn") cur = setFades(o, o.fadeIn + fileSec(rt, o, o.start, o.start + dx), o.fadeOut);
    if (drag.mode === "fadeOut") cur = setFades(o, o.fadeIn, o.fadeOut - fileSec(rt, o, oEnd, oEnd + dx));
    if (drag.mode === "gain") {
      // Omhoog is harder, langs dezelfde curve als de fader; met Shift fijner.
      // Altijd minstens 160 pixels voor het hele bereik, ook op een laag spoor.
      const p = dbToFader(o.gainDb ?? 0) - ((e.clientY - drag.y) / Math.max(160, drag.h)) * (e.shiftKey ? 0.25 : 1);
      cur = setGain(o, faderToDb(Math.max(0, Math.min(1, p))));
    }
    const moved = drag.moved || Math.abs(e.clientX - drag.x) > 2 || Math.abs(e.clientY - drag.y) > 2;
    setDrag({ ...drag, cur, moved });
    if (drag.mode === "move" && moved) onDrag?.(cur.start - drag.orig.start);
  }
  function up(e: React.PointerEvent<HTMLElement>) {
    e.stopPropagation();
    if (!drag) return;
    const { moved, cur, orig, mode } = drag;
    setDrag(null);
    if (mode === "move" && moved) onDrag?.(null);
    if (moved) onCommit(cur, mode);
    else {
      const box = e.currentTarget.closest(".rg")!.getBoundingClientRect();
      onSelect(orig.start + (e.clientX - box.left) / barW);
    }
  }

  const fi = (barAfterFile(rt, r, r.start, r.fadeIn) - r.start) * barW;
  const fo = (end - barAfterFile(rt, r, end, -r.fadeOut)) * barW;
  const missing = !take || !here;
  const handlers = (mode: Mode) => ({ onPointerDown: down(mode), onPointerMove: moveTo, onPointerUp: up });
  // De muis volgt de zone, ook zonder te klikken.
  const [zone, setZone] = useState<Zone>("move");
  const hover = (e: React.PointerEvent<HTMLElement>) => {
    if (drag) return;
    const b = e.currentTarget.getBoundingClientRect();
    const z = withStretch(zoneAt(e.clientX - b.left, e.clientY - b.top, b.width, b.height), e);
    if (z !== zone) setZone(z);
  };
  // Op het canvas: randjes en volumelijn alleen als de muis erop staat (minder HTML).
  const [hot, setHot] = useState(false);
  const bare = !own && !hot;
  // De volumelijn: bovenaan is +12 dB, zoals de fader.
  const gainY = 12 + (1 - dbToFader(r.gainDb ?? 0)) * Math.max(0, h - 4 - 12);

  return (
    <div
      className={`clip rg ${own ? "" : "cv"} ${selected ? "selected" : ""} ${missing ? "away" : ""} ${drag ? "dragging" : ""}`}
      style={{ left, width, ...(own ? { background: `color-mix(in srgb, ${color} 62%, #262628)` } : {}), ...(follow ? { transform: `translateX(${follow * barW}px)` } : {}) }}
      title={missing ? `${take?.name ?? ""}: ${missingLabel}` : (take?.name ?? "")}
      data-zone={drag ? drag.mode : zone}
      {...handlers("move")}
      onPointerMove={(e) => (drag ? moveTo(e) : hover(e))}
      onPointerEnter={cv ? () => setHot(true) : undefined}
      onPointerLeave={cv ? () => setHot(false) : undefined}
      onContextMenu={onMenu}
    >
      {own && <span className="cn" style={{ background: color, color: inkOn(color), ["--tc" as string]: color }}>{regionName(take?.name ?? "", r)}</span>}
      {own && <canvas ref={canvas} />}
      {/* de fades: een lijn van stil naar vol, met de stilte erboven donker */}
      {own && (fi > 0 || fo > 0) && (
        <svg className="fades" viewBox={`0 0 ${width} 100`} preserveAspectRatio="none">
          {fi > 0 && <polygon points={`0,0 ${fi},0 0,100`} />}
          {fo > 0 && <polygon points={`${width - fo},0 ${width},0 ${width},100`} />}
          {fi > 0 && <line x1="0" y1="100" x2={fi} y2="0" />}
          {fo > 0 && <line x1={width - fo} y1="0" x2={width} y2="100" />}
        </svg>
      )}
      {missing ? (
        <button className="locate" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onLocate(); }}>
          {locateLabel}
        </button>
      ) : null}
      {!missing && !bare && (
        <span className={`gain ${drag?.mode === "gain" || zone === "gain" ? "on" : ""}`} style={{ top: gainY - 3 }}>
          <i />
          {(drag?.mode === "gain" || (r.gainDb ?? 0) !== 0) && <b className="num">{formatDb(r.gainDb ?? 0)} dB</b>}
        </span>
      )}
      {/* de zones zijn alleen beeld: de klik bepaalt zelf wat hij doet (zoneAt) */}
      {!bare && <span className={`edge l ${zone === "trimStart" ? "on" : zone === "stretchStart" ? "on tce" : ""}`} />}
      {!bare && <span className={`edge r ${zone === "trimEnd" ? "on" : zone === "stretchEnd" ? "on tce" : ""}`} />}
    </div>
  );
}
