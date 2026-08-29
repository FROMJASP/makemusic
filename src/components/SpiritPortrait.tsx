import { SpiritSpec } from "@/content/keys";

/**
 * Platte versie van hetzelfde figuur, opgebouwd uit dezelfde onderdelen als de
 * 3D-scene en met dezelfde verhoudingen. Voor lijsten en rails waar een canvas
 * per rij te zwaar zou zijn.
 */

interface Layout {
  headX: number;
  headY: number;
  headR: number;
  shoulderY: number;
  armX: number;
}

const LAYOUT: Record<string, Layout> = {
  sprite: { headX: 50, headY: 33, headR: 17, shoulderY: 58, armX: 26 },
  sage: { headX: 50, headY: 26, headR: 13, shoulderY: 46, armX: 24 },
  knight: { headX: 50, headY: 27, headR: 14, shoulderY: 47, armX: 22 },
  wisp: { headX: 50, headY: 31, headR: 15, shoulderY: 55, armX: 25 },
  beast: { headX: 73, headY: 47, headR: 14, shoulderY: 60, armX: 0 },
  tower: { headX: 50, headY: 19, headR: 11, shoulderY: 36, armX: 20 },
};

export function SpiritPortrait({ spec, size = 48 }: { spec: SpiritSpec; size?: number }) {
  const [base, accent, glow] = spec.colors;
  const ink = "var(--ink)";
  const L = LAYOUT[spec.silhouette] ?? LAYOUT.sprite;
  const line = { stroke: ink, strokeWidth: 1.7, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  const dark = shade(accent, 0.82);

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      {/* aura, dezelfde soort als in 3D */}
      {spec.aura !== "none" &&
        AURA_POINTS.map(([ax, ay], i) => (
          <AuraBit key={i} kind={spec.aura} x={ax} y={ay} color={glow} i={i} />
        ))}

      <ellipse cx="50" cy="92" rx="26" ry="5" fill={ink} opacity="0.12" />

      {/* vleugels en mantel horen achter het lichaam */}
      {spec.shoulders === "wings" && (
        <>
          <path {...line} d={`M${L.armX + 4} ${L.shoulderY - 4} l-16 -14 l4 22 z`} fill={glow} opacity="0.8" />
          <path {...line} d={`M${100 - L.armX - 4} ${L.shoulderY - 4} l16 -14 l-4 22 z`} fill={glow} opacity="0.8" />
        </>
      )}
      {spec.shoulders === "cloak" && (
        <path {...line} d={`M28 ${L.shoulderY - 6} q22 -12 44 0 l6 40 h-56 z`} fill={dark} />
      )}

      {/* onderlichaam */}
      {spec.lower === "legs" && spec.silhouette !== "beast" && (
        <>
          <path {...line} d="M41 78v10M59 78v10" />
          <path {...line} d="M36 88h10M54 88h10" fill="none" />
        </>
      )}
      {spec.lower === "robe" && <path {...line} d={`M32 70 q18 -6 36 0 l4 20 h-44 z`} fill={dark} />}
      {spec.lower === "tail" && <path {...line} d="M36 74q14 12 28 0-4 14-14 16-10-2-14-16z" fill={base} opacity="0.75" />}
      {spec.lower === "float" && <circle cx="50" cy="86" r="5" fill={glow} stroke={ink} strokeWidth="1.3" />}

      {/* romp per silhouet, gelijk aan buildTorso */}
      {spec.silhouette === "sage" && <path {...line} d="M50 30 L28 82 h44 z" fill={base} />}
      {spec.silhouette === "knight" && (
        <>
          <rect {...line} x="30" y="42" width="40" height="36" rx="4" fill={base} />
          <rect {...line} x="38" y="68" width="24" height="12" rx="3" fill={accent} />
        </>
      )}
      {spec.silhouette === "wisp" && <path {...line} d="M50 26 L30 80 h40 z" fill={base} opacity="0.9" />}
      {spec.silhouette === "beast" && (
        <>
          <ellipse {...line} cx="44" cy="62" rx="27" ry="15" fill={base} />
          <path {...line} d="M26 74v12M38 76v10M54 76v10M64 74v12" />
        </>
      )}
      {spec.silhouette === "tower" && <path {...line} d="M40 24 h20 l7 58 h-34 z" fill={base} />}
      {spec.silhouette === "sprite" && <ellipse {...line} cx="50" cy="62" rx="24" ry="21" fill={base} />}

      {/* facet: één donkerder vlak, zodat het low-poly aanvoelt */}
      <path
        d={
          spec.silhouette === "beast"
            ? "M44 47 L71 62 L44 77 z"
            : spec.silhouette === "tower"
              ? "M50 24 L67 82 L50 82 z"
              : "M50 41 L74 62 L50 83 z"
        }
        fill={ink}
        opacity="0.07"
      />

      {/* armen */}
      {spec.silhouette !== "beast" && (
        <>
          <path {...line} d={`M${L.armX + 2} ${L.shoulderY} q-6 10 -3 18`} fill="none" />
          <path {...line} d={`M${98 - L.armX - 2} ${L.shoulderY} q6 10 3 18`} fill="none" />
          <circle cx={L.armX - 2} cy={L.shoulderY + 19} r="4" fill={accent} stroke={ink} strokeWidth="1.3" />
          <circle cx={100 - L.armX + 2} cy={L.shoulderY + 19} r="4" fill={accent} stroke={ink} strokeWidth="1.3" />
        </>
      )}

      {/* schouderstuk vóór het lichaam */}
      {spec.shoulders === "pauldrons" && (
        <>
          <path {...line} d={`M${L.armX - 6} ${L.shoulderY} a10 8 0 0 1 18 0z`} fill={accent} />
          <path {...line} d={`M${82 - L.armX} ${L.shoulderY} a10 8 0 0 1 18 0z`} fill={accent} />
        </>
      )}
      {spec.shoulders === "ruff" && (
        <ellipse {...line} cx="50" cy={L.headY + L.headR + 2} rx={L.headR + 9} ry="6" fill={accent} />
      )}

      {/* hoofd */}
      <ellipse
        {...line}
        cx={L.headX}
        cy={L.headY}
        rx={spec.face === "wide" ? L.headR * 1.2 : spec.face === "long" ? L.headR * 0.86 : L.headR}
        ry={spec.face === "long" ? L.headR * 1.2 : spec.face === "wide" ? L.headR * 0.86 : L.headR}
        fill={base}
      />
      {spec.face === "beak" && (
        <path {...line} d={`M${L.headX + L.headR - 2} ${L.headY} l12 4 -12 4z`} fill={accent} />
      )}

      <Headgear spec={spec} L={L} ink={ink} line={line} glow={glow} accent={accent} />
      <Eyes spec={spec} L={L} ink={ink} />
      <HeldItem spec={spec} L={L} ink={ink} accent={accent} glow={glow} />
    </svg>
  );
}

const AURA_POINTS: [number, number][] = [
  [16, 30], [84, 26], [12, 62], [88, 58], [26, 12], [74, 14],
];

function AuraBit({ kind, x, y, color, i }: { kind: string; x: number; y: number; color: string; i: number }) {
  if (kind === "rain") return <rect x={x} y={y} width="2" height="7" rx="1" fill={color} opacity="0.75" />;
  if (kind === "smoke") return <circle cx={x} cy={y} r="5" fill={color} opacity="0.28" />;
  if (kind === "petals")
    return <ellipse cx={x} cy={y} rx="4" ry="2" fill={color} opacity="0.8" transform={`rotate(${i * 37} ${x} ${y})`} />;
  if (kind === "embers") return <circle cx={x} cy={y} r="2" fill={color} opacity="0.95" />;
  if (kind === "rings")
    return i < 2 ? <ellipse cx="50" cy={40 + i * 22} rx={38 - i * 3} ry="7" fill="none" stroke={color} strokeWidth="1.6" opacity="0.6" /> : null;
  if (kind === "glow") return <circle cx={x} cy={y} r="3.4" fill={color} opacity="0.55" />;
  return <path d={`M${x} ${y - 4} l2.6 4 -2.6 4 -2.6 -4z`} fill={color} opacity="0.9" />;
}

type LineProps = { stroke: string; strokeWidth: number; strokeLinejoin: "round"; strokeLinecap: "round" };

function Headgear({
  spec,
  L,
  ink,
  line,
  glow,
  accent,
}: {
  spec: SpiritSpec;
  L: Layout;
  ink: string;
  line: LineProps;
  glow: string;
  accent: string;
}) {
  const top = L.headY - L.headR;
  const x = L.headX;

  switch (spec.head) {
    case "crown":
      return (
        <path {...line} d={`M${x - 12} ${top + 2} l3 -8 4 5 5 -7 5 7 4 -5 3 8z`} fill="#e2b54a" />
      );
    case "leaf":
      return (
        <>
          <ellipse {...line} cx={x - 8} cy={top - 1} rx="9" ry="4.5" fill="#88aa55" transform={`rotate(-22 ${x - 8} ${top - 1})`} />
          <ellipse {...line} cx={x + 8} cy={top - 1} rx="9" ry="4.5" fill="#a8c46d" transform={`rotate(22 ${x + 8} ${top - 1})`} />
        </>
      );
    case "hood":
      return <path {...line} d={`M${x - L.headR - 3} ${L.headY} a${L.headR + 3} ${L.headR + 4} 0 0 1 ${(L.headR + 3) * 2} 0 q-${L.headR} -7 -${(L.headR + 3) * 2 - L.headR} 0z`} fill={accent} />;
    case "veil":
      return <path d={`M${x - L.headR - 2} ${L.headY + 3} a${L.headR + 2} ${L.headR + 3} 0 0 1 ${(L.headR + 2) * 2} 0 l3 16 h-${(L.headR + 2) * 2 + 6}z`} fill={accent} opacity="0.5" stroke={ink} strokeWidth="1.3" />;
    case "mask":
      return <rect x={x - L.headR} y={L.headY - 5} width={L.headR * 2} height="10" rx="3" fill="#e8e2d4" stroke={ink} strokeWidth="1.5" />;
    case "horns":
      return <path {...line} d={`M${x - 9} ${top + 3} l-6 -10 9 4M${x + 9} ${top + 3} l6 -10 -9 4`} fill={accent} />;
    case "antlers":
      return (
        <path {...line} fill="none" d={`M${x - 7} ${top + 2} l-6 -11M${x - 13} ${top - 9} l-6 2M${x - 11} ${top - 5} l-2 -7M${x + 7} ${top + 2} l6 -11M${x + 13} ${top - 9} l6 2M${x + 11} ${top - 5} l2 -7`} />
      );
    case "halo":
      return <ellipse cx={x} cy={top - 7} rx="13" ry="4" fill="none" stroke={glow} strokeWidth="2.4" />;
    case "tophat":
      return (
        <>
          <rect {...line} x={x - 15} y={top - 2} width="30" height="3.5" rx="1.5" fill="#3a3540" />
          <rect {...line} x={x - 9} y={top - 15} width="18" height="13" rx="2" fill="#3a3540" />
        </>
      );
    case "straw":
      return (
        <>
          <ellipse {...line} cx={x} cy={top + 1} rx={L.headR + 9} ry="5" fill="#d9c187" />
          <path {...line} d={`M${x - 10} ${top + 1} a10 9 0 0 1 20 0z`} fill="#e3cd99" />
        </>
      );
    case "crest":
      return (
        <path {...line} d={`M${x - 11} ${top + 4} q3 -12 5 0 q3 -15 5 0 q3 -12 5 0 q3 -9 5 0z`} fill={glow} />
      );
    case "flame":
      return <path {...line} d={`M${x} ${top - 12} q6 8 4 12h-8q-2 -4 4 -12z`} fill={glow} />;
    default:
      return null;
  }
}

function Eyes({ spec, L, ink }: { spec: SpiritSpec; L: Layout; ink: string }) {
  if (spec.head === "mask") return null;
  const closed = spec.eyes === "closed" || spec.eyes === "sleepy";
  const gap = L.headR * 0.42;
  const r = spec.eyes === "wide" ? L.headR * 0.3 : L.headR * 0.22;
  const cy = L.headY + 1;
  const cx = spec.face === "beak" ? L.headX - 1 : L.headX;

  if (closed) {
    return (
      <path
        d={`M${cx - gap - r} ${cy} q${r} ${r * 1.3} ${r * 2} 0M${cx + gap - r} ${cy} q${r} ${r * 1.3} ${r * 2} 0`}
        fill="none"
        stroke={ink}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    );
  }

  return (
    <>
      {[-gap, gap].map((dx) => (
        <g key={dx}>
          <ellipse
            cx={cx + dx}
            cy={cy}
            rx={r}
            ry={spec.eyes === "sharp" ? r * 0.6 : r}
            fill="#f6f2e8"
            stroke={ink}
            strokeWidth="1.2"
          />
          <circle cx={cx + dx + 0.4} cy={cy + (spec.eyes === "sharp" ? 0 : 0.6)} r={r * 0.52} fill={ink} />
        </g>
      ))}
    </>
  );
}

function HeldItem({
  spec,
  L,
  ink,
  accent,
  glow,
}: {
  spec: SpiritSpec;
  L: Layout;
  ink: string;
  accent: string;
  glow: string;
}) {
  if (spec.item === "none" || spec.silhouette === "beast") return null;
  const x = 100 - L.armX + 2;
  const y = L.shoulderY + 19;
  const line = { stroke: ink, strokeWidth: 1.5, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

  switch (spec.item) {
    case "sword":
      return (
        <>
          <path {...line} d={`M${x} ${y} l0 -26`} stroke="#c8ced6" strokeWidth="4" />
          <path {...line} d={`M${x - 5} ${y - 3} h10`} stroke="#8a6a34" strokeWidth="3" />
        </>
      );
    case "staff":
      return (
        <>
          <path {...line} d={`M${x} ${y + 8} l0 -34`} stroke="#7a6244" strokeWidth="3" />
          <circle cx={x} cy={y - 28} r="5" fill={glow} stroke={ink} strokeWidth="1.3" />
        </>
      );
    case "lantern":
      return (
        <>
          <path {...line} d={`M${x} ${y} v6`} />
          <rect {...line} x={x - 6} y={y + 6} width="12" height="13" rx="2" fill={accent} />
          <circle cx={x} cy={y + 12} r="3" fill={glow} />
        </>
      );
    case "flower":
      return (
        <>
          <path {...line} d={`M${x} ${y + 6} v-16`} stroke="#7c9a52" />
          {[0, 1, 2, 3, 4].map((i) => {
            const a = (i / 5) * Math.PI * 2;
            return <circle key={i} cx={x + Math.cos(a) * 4.5} cy={y - 10 + Math.sin(a) * 4.5} r="3.2" fill={glow} stroke={ink} strokeWidth="1" />;
          })}
          <circle cx={x} cy={y - 10} r="2.4" fill="#e7c44f" />
        </>
      );
    case "book":
      return <rect {...line} x={x - 7} y={y - 6} width="14" height="16" rx="2" fill={accent} />;
    case "bell":
      return (
        <>
          <path {...line} d={`M${x} ${y + 2} l-6 12h12z`} fill="#dcb64c" />
          <circle cx={x} cy={y + 16} r="2.4" fill="#8a6a34" stroke={ink} strokeWidth="1" />
        </>
      );
    case "chain":
      return (
        <>
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={x} cy={y + 5 + i * 7} r="3.4" fill="none" stroke="#6c6a70" strokeWidth="2" />
          ))}
        </>
      );
    case "kite":
      return (
        <>
          <path {...line} d={`M${x} ${y} q6 -14 10 -26`} fill="none" />
          <path {...line} d={`M${x + 10} ${y - 32} l7 6 -7 6 -7 -6z`} fill={glow} />
        </>
      );
    case "hourglass":
      return (
        <>
          <path {...line} d={`M${x - 6} ${y - 4} h12 l-12 14 h12z`} fill={accent} opacity="0.75" />
          <path {...line} d={`M${x - 7} ${y - 4} h14M${x - 7} ${y + 10} h14`} stroke="#8a6a34" />
        </>
      );
    default:
      return null;
  }
}

/** Donkerder maken zonder een kleurbibliotheek: werkt op de hex uit de spec. */
function shade(hex: string, factor: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = Math.round(((n >> 16) & 255) * factor);
  const g = Math.round(((n >> 8) & 255) * factor);
  const b = Math.round((n & 255) * factor);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}
