"use client";

// Spraak naar tekst (docs/stt.md): voortgang van het ophalen van het model of het uitschrijven, met Annuleren.

import { STT } from "@/i18n/stt";
import type { SttProgress as P } from "@/lib/stt";
import "./stt.css";

export function SttProgress({ p, onCancel }: { p: P; onCancel(): void }) {
  const dl = p.phase === "download";
  const frac = dl ? (p.total ? p.done / p.total : 0) : p.percent / 100;
  const mb = (x: number) => Math.round(x / 1e6);
  return (
    <div className="sttover" role="dialog" aria-label={dl ? STT.downloading : STT.transcribing}>
      <div className="sttbox">
        <b>{dl ? STT.downloading : STT.transcribing}</b>
        <div className="sttbar"><span style={{ width: `${Math.round(Math.min(1, frac) * 100)}%` }} /></div>
        <div className="sttrow">
          <span>{dl ? `${mb(p.done)} / ${mb(p.total)} MB` : `${p.percent}%`}</span>
          <button className="b dark" onClick={onCancel}>{STT.cancel}</button>
        </div>
      </div>
    </div>
  );
}
