/**
 * Kleine getekende iconen. Bewust met de hand geschreven paden in plaats van
 * een iconenset: die zien er allemaal hetzelfde uit en dat past hier niet.
 */
export type GlyphName =
  | "note"
  | "triad"
  | "keys"
  | "cadence"
  | "neck"
  | "moon"
  | "stairs"
  | "quill";

const S = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function Glyph({ name, size = 22 }: { name: GlyphName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {name === "note" && (
        <g {...S}>
          <path d="M9 17V5.5l8-1.7V15" />
          <ellipse cx="7" cy="17.5" rx="2.6" ry="2" />
          <ellipse cx="15" cy="15.5" rx="2.6" ry="2" />
        </g>
      )}
      {name === "triad" && (
        <g {...S}>
          <circle cx="12" cy="5" r="2.2" />
          <circle cx="6" cy="18" r="2.2" />
          <circle cx="18" cy="18" r="2.2" />
          <path d="M11 7 7 15.8M13 7l4 8.8M8.4 18h7.2" />
        </g>
      )}
      {name === "keys" && (
        <g {...S}>
          <rect x="3" y="6" width="18" height="12" rx="2" />
          <path d="M8 6v8M13 6v8M18 6v8M3 14h18" />
        </g>
      )}
      {name === "cadence" && (
        <g {...S}>
          <path d="M4 16c3-9 6 4 8-3s5 4 8-1" />
          <path d="M19 17.5v3M4 18v3" />
        </g>
      )}
      {name === "neck" && (
        <g {...S}>
          <path d="M5 3v18M12 3v18M19 3v18" />
          <path d="M3 8h18M3 14h18" />
          <circle cx="8.5" cy="11" r="1.7" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="17" r="1.7" fill="currentColor" stroke="none" />
        </g>
      )}
      {name === "moon" && (
        <g {...S}>
          <path d="M16.5 4a8 8 0 1 0 3.4 12.2A8.6 8.6 0 0 1 16.5 4Z" />
          <path d="M8.5 7.5v.01M6.5 11v.01" />
        </g>
      )}
      {name === "stairs" && (
        <g {...S}>
          <path d="M3 19h5v-4h5v-4h5V7h3" />
          <path d="M17 4.5 20.5 7 17 9.5" />
        </g>
      )}
      {name === "quill" && (
        <g {...S}>
          <path d="M4 20c6-1 10-4 13-9 1.5-2.5 2-5 2-6-2 .3-5 1-7.5 3C8 10.5 5.5 14.5 4 20Z" />
          <path d="M4 20l6-6" />
        </g>
      )}
    </svg>
  );
}

/** Een klein sierlijntje naast een kop, zoals in het voorbeeld. */
export function Flourish({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      width="52"
      height="12"
      viewBox="0 0 52 12"
      aria-hidden
      style={{ transform: flip ? "scaleX(-1)" : undefined, color: "var(--sage-deep)" }}
    >
      <g fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
        <path d="M2 6h26c4 0 6-3 9-3s5 2 5 3-2 3-5 3-5-3-9-3" />
        <path d="M34 3.2c1.5-2 3.5-2.6 5-2.2M34 8.8c1.5 2 3.5 2.6 5 2.2" />
      </g>
    </svg>
  );
}
