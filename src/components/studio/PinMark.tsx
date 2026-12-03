"use client";

import { ED } from "@/i18n/edits";

/** Het speldje van een vastgezet spoor; een klik zet het los. */
export function PinMark({ onClick }: { onClick?: () => void }) {
  return (
    <svg
      className={`pinmark ${onClick ? "btn" : ""}`}
      viewBox="0 0 10 10"
      role={onClick ? "button" : "img"}
      aria-label={ED.pinned}
      onClick={onClick && ((e) => (e.stopPropagation(), onClick()))}
      onPointerDown={onClick && ((e) => e.stopPropagation())}
    >
      <title>{onClick ? ED.unpin : ED.pinned}</title>
      <path d="M3.2 1h3.6l-.5 3 1.7 1.6v.9H2v-.9L3.7 4z" fill="currentColor" />
      <path d="M5 6.5V9.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}
