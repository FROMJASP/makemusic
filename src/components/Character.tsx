/**
 * Elke quest heeft een eigen karaktertje. Met de hand geschreven paden in plaats
 * van een iconenset: die zien er allemaal hetzelfde uit en dat past hier niet.
 */
export type CharacterName =
  | "bloom"
  | "sprout"
  | "compass"
  | "lantern"
  | "vine"
  | "moon"
  | "bird"
  | "quill";

const ink = "var(--ink)";

export function Character({ name, size = 26 }: { name: CharacterName; size?: number }) {
  const common = { stroke: ink, strokeWidth: 1.3, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      {name === "bloom" && (
        <g {...common}>
          <path d="M16 21c-4 3-9 2-9-2 0-3 4-4 7-3" fill="var(--sage)" />
          <path d="M16 21c4 3 9 2 9-2 0-3-4-4-7-3" fill="var(--sage)" />
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse
              key={a}
              cx="16"
              cy="8.5"
              rx="4.1"
              ry="5.4"
              fill="var(--blush)"
              transform={`rotate(${a} 16 13.5)`}
            />
          ))}
          <circle cx="16" cy="13.5" r="3.2" fill="var(--gold)" />
          <path d="M16 17v11" />
        </g>
      )}

      {name === "sprout" && (
        <g {...common}>
          <path d="M16 29V12" />
          <path d="M16 17c-6 0-8-3-8-7 4-1 8 1 8 7Z" fill="var(--sage)" />
          <path d="M16 21c6 0 8-3 8-7-4-1-8 1-8 7Z" fill="var(--sage)" />
          <path d="M16 12c0-4 2-6 5-7 .5 3-1 6-5 7Z" fill="var(--sage-deep)" />
        </g>
      )}

      {name === "compass" && (
        <g {...common}>
          <circle cx="16" cy="16" r="11" fill="var(--lavender)" />
          <circle cx="16" cy="16" r="8" fill="var(--parch-lit)" />
          <path d="M20.5 11.5 17.4 17.4 11.5 20.5 14.6 14.6Z" fill="var(--gold)" />
          <circle cx="16" cy="16" r="1.1" fill={ink} stroke="none" />
          <path d="M16 3v2M16 27v2M3 16h2M27 16h2" />
        </g>
      )}

      {name === "lantern" && (
        <g {...common}>
          <path d="M16 3v3" />
          <path d="M11 8h10l-1.5 3h-7Z" fill="var(--sage-deep)" />
          <path d="M12.5 11h7l1.5 13c0 2-2 3-5 3s-5-1-5-3Z" fill="var(--gold)" />
          <path d="M16 15c1.6 1.6 2.4 3 2.4 4.2 0 1.5-1.1 2.6-2.4 2.6s-2.4-1.1-2.4-2.6c0-1.2.8-2.6 2.4-4.2Z" fill="var(--parch-lit)" />
        </g>
      )}

      {name === "vine" && (
        <g {...common}>
          <path d="M5 27c2-8 6-12 10-14s7-6 8-10" fill="none" />
          <ellipse cx="9.5" cy="19.5" rx="4" ry="2.6" fill="var(--sage)" transform="rotate(-35 9.5 19.5)" />
          <ellipse cx="16" cy="14" rx="4" ry="2.6" fill="var(--sage-deep)" transform="rotate(20 16 14)" />
          <ellipse cx="21.5" cy="8.5" rx="3.6" ry="2.4" fill="var(--sage)" transform="rotate(-30 21.5 8.5)" />
        </g>
      )}

      {name === "moon" && (
        <g {...common}>
          <path d="M21 5a11 11 0 1 0 5 14.5A11.6 11.6 0 0 1 21 5Z" fill="var(--lavender)" />
          <circle cx="15" cy="15" r="1" fill={ink} stroke="none" />
          <path d="M12.5 19c1.5 1.2 3.5 1.2 5 0" />
          <path d="M25 8.5 26 6l1 2.5L29.5 9.5 27 10.5 26 13l-1-2.5L22.5 9.5Z" fill="var(--gold)" />
        </g>
      )}

      {name === "bird" && (
        <g {...common}>
          <path d="M7 22c3-9 9-14 17-15-1 9-7 15-17 15Z" fill="var(--sky)" />
          <path d="M11.5 18.5c3.5-1 6.5-3.5 8.5-7" />
          <circle cx="19.5" cy="10.5" r="1" fill={ink} stroke="none" />
          <path d="M7 22c-1 2-2 3.5-3 4.5" />
          <path d="M24 24.5v-5.5l4-.8v5.5" />
          <ellipse cx="22.6" cy="24.6" rx="1.5" ry="1.2" fill="var(--gold)" />
        </g>
      )}

      {name === "quill" && (
        <g {...common}>
          <path d="M5 27c8-1.5 13.5-5.5 17.5-12C24.5 11.5 25.5 8 25.5 6c-3 .5-6.5 1.5-10 4.5C10 15 7 20 5 27Z" fill="var(--sage)" />
          <path d="M5 27 13 19" />
        </g>
      )}
    </svg>
  );
}

/** Sierlijntje met een bloemetje, naast een kop. */
export function Flourish({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      width="62"
      height="14"
      viewBox="0 0 62 14"
      aria-hidden
      style={{ transform: flip ? "scaleX(-1)" : undefined }}
    >
      <g fill="none" stroke="var(--sage-deep)" strokeWidth="1.2" strokeLinecap="round">
        <path d="M2 7h30c5 0 7-3.5 11-3.5" />
        <path d="M32 7c4 0 6 3.5 10 3.5" />
      </g>
      <ellipse cx="47" cy="3.6" rx="4.4" ry="2.6" fill="var(--sage)" stroke="var(--sage-deep)" strokeWidth="1" transform="rotate(-18 47 3.6)" />
      <ellipse cx="47" cy="10.4" rx="4.4" ry="2.6" fill="var(--sage)" stroke="var(--sage-deep)" strokeWidth="1" transform="rotate(18 47 10.4)" />
      <circle cx="57" cy="7" r="3" fill="var(--blush)" stroke="var(--ink)" strokeWidth="1" />
      <circle cx="57" cy="7" r="1" fill="var(--gold)" />
    </svg>
  );
}

/** Rankje in een hoek van het paneel. */
export function CornerVine({ corner }: { corner: "tl" | "tr" | "bl" | "br" }) {
  const flipX = corner === "tr" || corner === "br";
  const flipY = corner === "bl" || corner === "br";
  const pos: React.CSSProperties = {
    position: "absolute",
    [corner.includes("t") ? "top" : "bottom"]: -6,
    [corner.includes("l") ? "left" : "right"]: -6,
    transform: `scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})`,
    pointerEvents: "none",
    opacity: 0.85,
  };

  return (
    <svg width="86" height="74" viewBox="0 0 86 74" style={pos} aria-hidden>
      <g fill="none" stroke="var(--sage-deep)" strokeWidth="1.3" strokeLinecap="round">
        <path d="M4 70C6 44 16 24 40 12c14-7 28-8 42-8" />
        <path d="M20 40c-4-3-6-7-6-11" />
        <path d="M38 22c-2-4-2-8 0-12" />
      </g>
      <ellipse cx="14" cy="47" rx="6" ry="3.6" fill="var(--sage)" stroke="var(--sage-deep)" strokeWidth="1" transform="rotate(-40 14 47)" />
      <ellipse cx="28" cy="29" rx="6" ry="3.6" fill="var(--sage)" stroke="var(--sage-deep)" strokeWidth="1" transform="rotate(-25 28 29)" />
      <ellipse cx="48" cy="13" rx="6.5" ry="3.8" fill="var(--sage-deep)" stroke="var(--sage-deep)" strokeWidth="1" transform="rotate(-8 48 13)" />
      <circle cx="66" cy="7" r="4" fill="var(--blush)" stroke="var(--ink)" strokeWidth="1" />
      <circle cx="66" cy="7" r="1.4" fill="var(--gold)" />
      <circle cx="12" cy="63" r="3.2" fill="var(--lavender)" stroke="var(--ink)" strokeWidth="1" />
    </svg>
  );
}
