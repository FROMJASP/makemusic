import { SpiritSpec } from "@/content/keys";

/**
 * Platte versie van hetzelfde figuur, voor lijsten en rails waar een WebGL-canvas
 * per rij te zwaar zou zijn. Zelfde onderdelen, zelfde kleuren, alleen getekend.
 */
export function SpiritPortrait({ spec, size = 48 }: { spec: SpiritSpec; size?: number }) {
  const [base, accent, glow] = spec.colors;
  const ink = "var(--ink)";
  const s = { stroke: ink, strokeWidth: 1.6, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

  const closed = spec.eyes === "closed" || spec.eyes === "sleepy";
  const eyeR = spec.eyes === "wide" ? 3.4 : 2.6;

  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      {/* aura */}
      {spec.aura !== "none" &&
        [0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2 + 0.5;
          return (
            <circle
              key={i}
              cx={24 + Math.cos(a) * 17}
              cy={24 + Math.sin(a) * 15}
              r={spec.aura === "smoke" ? 3.2 : 1.9}
              fill={glow}
              opacity={spec.aura === "smoke" ? 0.35 : 0.75}
            />
          );
        })}

      {/* lichaam per silhouet */}
      {spec.silhouette === "sage" && <path {...s} d="M24 20c6 0 9 10 10 20H14c1-10 4-20 10-20Z" fill={base} />}
      {spec.silhouette === "knight" && (
        <>
          <rect {...s} x="13" y="22" width="22" height="18" rx="3" fill={base} />
          <path {...s} d="M11 25c2-3 5-4 5-4M37 25c-2-3-5-4-5-4" fill={accent} />
        </>
      )}
      {spec.silhouette === "wisp" && <path {...s} d="M24 18c7 0 10 12 9 22-3-3-5-1-9-1s-6-2-9 1c-1-10 2-22 9-22Z" fill={base} opacity="0.92" />}
      {spec.silhouette === "beast" && (
        <>
          <ellipse {...s} cx="22" cy="30" rx="13" ry="8" fill={base} />
          <path {...s} d="M14 36v4M20 36v4M26 36v4M31 36v4" />
        </>
      )}
      {spec.silhouette === "tower" && <path {...s} d="M20 16h8l3 24H17Z" fill={base} />}
      {(spec.silhouette === "sprite" || !spec.silhouette) && (
        <ellipse {...s} cx="24" cy="31" rx="11" ry="9.5" fill={base} />
      )}

      {/* hoofd */}
      <ellipse
        {...s}
        cx={spec.silhouette === "beast" ? 34 : 24}
        cy={spec.silhouette === "tower" ? 12 : spec.silhouette === "beast" ? 24 : 17}
        rx={spec.face === "wide" ? 10 : spec.face === "long" ? 7 : 8.5}
        ry={spec.face === "long" ? 10 : spec.face === "wide" ? 7.5 : 8.5}
        fill={base}
      />

      {/* hoofddeksel */}
      {spec.head === "crown" && (
        <path {...s} d="M17 10l2.5 4 4.5-5 4.5 5 2.5-4v4H17Z" fill="#e2b54a" transform="translate(0,-2)" />
      )}
      {spec.head === "leaf" && (
        <>
          <ellipse {...s} cx="20" cy="8" rx="5" ry="2.6" fill="#88aa55" transform="rotate(-25 20 8)" />
          <ellipse {...s} cx="28" cy="8" rx="5" ry="2.6" fill="#a8c46d" transform="rotate(25 28 8)" />
        </>
      )}
      {spec.head === "halo" && <ellipse cx="24" cy="6" rx="8" ry="2.4" fill="none" stroke={glow} strokeWidth="2" />}
      {spec.head === "horns" && <path {...s} d="M17 11l-3-6 6 3M31 11l3-6-6 3" fill={accent} />}
      {spec.head === "antlers" && <path {...s} d="M18 10l-4-6M14 4l-4 1M18 10l-1-5M30 10l4-6M34 4l4 1M30 10l1-5" />}
      {spec.head === "hood" && <path {...s} d="M14 18c0-7 4-11 10-11s10 4 10 11c-3-3-6-4-10-4s-7 1-10 4Z" fill={accent} />}
      {spec.head === "veil" && <path d="M14 18c0-7 4-11 10-11s10 4 10 11l-2 8H16Z" fill={accent} opacity="0.55" stroke={ink} strokeWidth="1.2" />}
      {spec.head === "mask" && <rect x="15" y="14" width="18" height="6" rx="2" fill="#e8e2d4" stroke={ink} strokeWidth="1.4" />}
      {spec.head === "tophat" && (
        <>
          <rect {...s} x="15" y="8" width="18" height="2" fill="#3a3540" />
          <rect {...s} x="19" y="1" width="10" height="7" fill="#3a3540" />
        </>
      )}
      {spec.head === "flame" && <path {...s} d="M24 2c3 4 4 6 4 8h-8c0-2 1-4 4-8Z" fill={glow} />}

      {/* ogen */}
      {spec.head !== "mask" &&
        (closed ? (
          <path {...s} strokeWidth="1.5" d="M19 18c1.4 1.4 3 1.4 4 0M25 18c1.4 1.4 3 1.4 4 0" fill="none" />
        ) : (
          <>
            <circle cx={20.6} cy={17.5} r={eyeR} fill="#f6f2e8" stroke={ink} strokeWidth="1" />
            <circle cx={27.4} cy={17.5} r={eyeR} fill="#f6f2e8" stroke={ink} strokeWidth="1" />
            <circle cx={20.9} cy={17.7} r={eyeR * 0.55} fill={ink} />
            <circle cx={27.7} cy={17.7} r={eyeR * 0.55} fill={ink} />
          </>
        ))}
    </svg>
  );
}
