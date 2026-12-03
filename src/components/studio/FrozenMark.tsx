"use client";

import { OFFLINE } from "@/i18n/offline";

/**
 * Het teken van een bevroren spoor (freeze): een sneeuwvlok, in de spoorkop en op het naambordje
 * in de mixer. Gestreept als het spoor sinds de freeze veranderd is (dan klinkt het live).
 */
export function FrozenMark({ state, onClick }: { state: "frozen" | "stale"; onClick?: (e: React.MouseEvent) => void }) {
  return (
    <span
      className={`frz ${state}`}
      title={state === "frozen" ? OFFLINE.frozen : OFFLINE.stale}
      onClick={onClick && ((e) => { e.stopPropagation(); onClick(e); })}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
        <path d="M6 .8v10.4M1.5 3.4l9 5.2M1.5 8.6l9-5.2M4.4 1.6 6 3l1.6-1.4M4.4 10.4 6 9l1.6 1.4" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}
