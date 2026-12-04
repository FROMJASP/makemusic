"use client";

// Spot (stap 4 van docs/regions-ux.md): bovenin de inspector de plek, het eind en de lengte van de gekozen
// region of het gekozen blok, om te typen zoals de infolijn van Cubase of Spot in Pro Tools. Enter zet,
// Esc zet terug, Tab gaat naar het volgende veld. Wat er getypt mag worden (maat.tel.tick, 1:23.5, 250 ms,
// +1, -10 ms ...) leest src/lib/nudge.ts. Onderaan de nudge-stap.

import { useEffect, useRef, useState } from "react";
import { SPOT } from "@/i18n/spot";
import "./spot.css";

export interface SpotRow {
  key: string;
  label: string;
  value: string;
  /** Een getypte waarde zetten; false als hij niet te lezen was. Zonder: alleen tonen. */
  set?(text: string): boolean;
}

export function SpotPanel({ head, rows, nudge, nudgeTitle, onNudge }: {
  head?: string;
  rows: SpotRow[];
  nudge: string;
  nudgeTitle: string;
  onNudge(e: React.MouseEvent): void;
}) {
  return (
    <div className="spotp" data-noemoji="">
      {head && <div className="sphead" title={head}>{head}</div>}
      {rows.map((r) => <SpotField key={r.key} row={r} />)}
      <div className="sprow">
        <span>{SPOT.nudge}</span>
        <button className="spnudge" title={nudgeTitle} onClick={onNudge} onContextMenu={(e) => { e.preventDefault(); onNudge(e); }}>
          {nudge}
          <svg viewBox="0 0 8 5" width="8" height="5" aria-hidden><path d="M0.5 0.5 4 4 7.5 0.5" fill="none" stroke="currentColor" /></svg>
        </button>
      </div>
    </div>
  );
}

function SpotField({ row }: { row: SpotRow }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const el = useRef<HTMLInputElement>(null);
  // Fout getypt: even rood, het veld blijft open.
  useEffect(() => {
    if (!bad) return;
    const t = setTimeout(() => setBad(false), 700);
    return () => clearTimeout(t);
  }, [bad]);
  // Enter zet en laat dan los; de blur daarna mag niet nog eens zetten (een +1 zou dubbel tellen).
  const draftRef = useRef<string | null>(null);
  const commit = (keep: boolean) => {
    const draft = draftRef.current;
    draftRef.current = null;
    if (draft === null || draft === row.value || !row.set) {
      setDraft(null);
      return true;
    }
    if (row.set(draft)) {
      setDraft(null);
      return true;
    }
    setBad(true);
    if (keep) draftRef.current = draft;
    else setDraft(null);
    return false;
  };
  return (
    <label className="sprow">
      <span>{row.label}</span>
      <input
        ref={el}
        data-spot={row.key}
        className={bad ? "bad" : ""}
        value={draft ?? row.value}
        readOnly={!row.set}
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          draftRef.current = e.target.value;
          setDraft(e.target.value);
        }}
        onBlur={() => commit(false)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            if (commit(true)) el.current?.blur();
          } else if (e.key === "Escape") {
            draftRef.current = null;
            setDraft(null);
            requestAnimationFrame(() => el.current?.blur());
          }
        }}
      />
    </label>
  );
}
