"use client";

// Setup > Preferences > For nerds: welke muis je wilt. Elke keuze toont zijn
// pijl en zijn klikvorm; erboven bewegen laat hem meteen zien.

import { useState } from "react";
import { CURSORS, cursorSet, setCursorSet, type CursorSet } from "@/lib/cursor";
import type { STUDIO } from "@/i18n/studio";

type S = (typeof STUDIO)["en"];

export function CursorPicker({ s }: { s: S }) {
  const [cur, setCur] = useState<CursorSet>(() => (typeof window === "undefined" ? "system" : cursorSet()));
  return (
    <section className="nerds">
      <h3>{s.forNerds}</h3>
      <p className="lbl">{s.cursorTitle}</p>
      <div className="curs" role="radiogroup" aria-label={s.cursorTitle}>
        {CURSORS.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={cur === c}
            className={`cur ${cur === c ? "on" : ""}`}
            data-preview={c}
            onClick={() => {
              setCursorSet(c);
              setCur(c);
            }}
          >
            <span className="ico">
              {c === "system" ? (
                <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden>
                  <path d="M6 3v21l5-5 4 9 3-1.4-4-8.8h7z" fill="#fff" stroke="#000" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              ) : (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/cursors/${c}/default.svg`} alt="" width={22} height={22} />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/cursors/${c}/pointer.svg`} alt="" width={22} height={22} />
                </>
              )}
            </span>
            <span>{s.cursorNames[c]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
