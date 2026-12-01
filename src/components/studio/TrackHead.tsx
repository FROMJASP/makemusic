"use client";

// De inhoud van een spoorkop, één opbouw voor elke hoogte. Wie hem tekent geeft
// de onderdelen mee (knoppen, ingang, takes, pan, fader, inserts); wat uit staat
// of niet past bij deze hoogte laat je weg of valt hier weg. Zo zien de echte
// spoorkop en de voorbeelden in "Customize track headers" er precies hetzelfde uit.
//
// Drie soorten dingen, drie vormen, zodat je ze niet door elkaar haalt:
// - een keuzelijst (ingang): verzonken vak met een stekkerbusje ervoor;
// - een knop die iets openklapt (takes): bolle pil met een stapel-icoon;
// - alleen uitleg (Group, Drum track): kale grijze tekst.

import type { TrackPart } from "@/lib/layout";

export type HeadSize = "xs" | "s" | "m" | "l";

/** Lager dan 36 px één smalle rij, tot 50 één rij, tot 90 twee rijen, daarboven drie. */
export function headSize(h: number): HeadSize {
  return h < 36 ? "xs" : h < 50 ? "s" : h < 90 ? "m" : "l";
}

/** Op welke hoogtes een onderdeel past. */
export const PART_SIZES: Record<TrackPart, HeadSize[]> = {
  rec: ["xs", "s", "m", "l"],
  monitor: ["s", "m", "l"],
  solo: ["xs", "s", "m", "l"],
  mute: ["xs", "s", "m", "l"],
  phase: ["m", "l"],
  lanes: ["m", "l"],
  input: ["m", "l"],
  takeCount: ["s", "m", "l"],
  volume: ["xs", "s", "m", "l"],
  pan: ["m", "l"],
  inserts: ["m", "l"],
  meter: ["xs", "s", "m", "l"],
};

export interface HeadSlots {
  rec?: React.ReactNode;
  monitor?: React.ReactNode;
  solo?: React.ReactNode;
  mute?: React.ReactNode;
  phase?: React.ReactNode;
  /** De knop naast M: takebanen, groep open/dicht of de sequencer. */
  extra?: React.ReactNode;
  input?: React.ReactNode;
  takes?: React.ReactNode;
  /** Uitleg in plaats van ingang en takes (Group · 2 tracks). */
  kind?: React.ReactNode;
  pan?: React.ReactNode;
  fader?: React.ReactNode;
  inserts?: React.ReactNode;
}

export function TrackHeadBody({ size, name, slots: x }: { size: HeadSize; name: React.ReactNode; slots: HeadSlots }) {
  const fits = (k: TrackPart) => PART_SIZES[k].includes(size);
  const btns = (
    <div className="th-btns">
      {fits("rec") && x.rec}
      {fits("monitor") && x.monitor}
      {x.solo}
      {x.mute}
      {fits("phase") && x.phase}
      {size !== "xs" && size !== "s" && x.extra}
    </div>
  );
  if (size === "xs" || size === "s") {
    return (
      <div className="th-main one">
        <div className="th-r">
          {name}
          {size === "s" && x.takes}
          {btns}
          {x.fader && <div className="th-hfader">{x.fader}</div>}
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="th-main">
        <div className="th-r">
          {name}
          {x.takes}
          {x.kind}
        </div>
        <div className="th-r">
          {btns}
          {x.input}
        </div>
        {size === "l" && x.inserts && <div className="th-r th-insrow">{x.inserts}</div>}
      </div>
      {size === "m" && x.inserts && <div className="th-inscol">{x.inserts}</div>}
      {(x.pan || x.fader) && (
        <div className="th-mix">
          {x.pan}
          {x.fader}
        </div>
      )}
    </>
  );
}

/** Het takes-knopje: een stapel, het aantal, een pijltje dat openklapt. */
export function TakesChip({ count, hidden, open, disabled, title, label, onClick }: {
  count: number; hidden?: string; open: boolean; disabled?: boolean; title: string; label: string; onClick?: (e: React.MouseEvent) => void;
}) {
  return (
    <button className={`th-takes ${open ? "on" : ""} ${count ? "" : "none"}`} disabled={disabled} title={title} onClick={onClick}>
      <svg className="stack" viewBox="0 0 12 12" aria-hidden>
        <path d="M1.5 4 6 1.8 10.5 4 6 6.2z" fill="currentColor" />
        <path d="M1.5 6.4 6 8.6l4.5-2.2M1.5 8.6 6 10.8l4.5-2.2" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
      <span className="n">{count}</span>
      <span className="tk">{label}</span>
      {hidden && <small>{hidden}</small>}
      {count > 1 && (
        <svg className="chev" viewBox="0 0 10 10" aria-hidden><path d={open ? "M1.5 3.5h7L5 7.5z" : "M3.5 1.5v7L7.5 5z"} fill="currentColor" /></svg>
      )}
    </button>
  );
}
