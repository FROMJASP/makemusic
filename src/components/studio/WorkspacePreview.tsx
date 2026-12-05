"use client";

// Een tekening van een workspace uit zijn instellingen (docs/workspace-share.md): waar de balk staat, welke panelen
// links en rechts, de spoorkoppen links of rechts, de linialen, liggend of staand. Geen schermafdruk: zo is een
// kaart in de galerij een paar honderd bytes en altijd scherp.

import type { SharedPreview } from "@/lib/workspaceShare";

const W = 160;
const H = 100;
const PANEL = 20;
const BAR = 9;
const LETTER: Record<string, string> = { inspector: "I", tracks: "T", panel: "P", browser: "B", notes: "N" };
const LANES = [
  [0.05, 0.4, 0.55, 0.85],
  [0.1, 0.3],
  [0.2, 0.7],
  [0, 0.25, 0.35, 0.6, 0.7, 0.95],
];

export function WorkspacePreview({ p, big = false }: { p: SharedPreview | null; big?: boolean }) {
  if (!p) return <svg className="wsprev" viewBox={`0 0 ${W} ${H}`} />;
  let x = 2;
  let y = 2;
  let w = W - 4;
  let h = H - 4;
  const bars = [];
  if (p.toolbar === "top" || p.toolbar === "bottom") {
    bars.push(<rect key="bar" className="wp-bar" x={x} y={p.toolbar === "top" ? y : y + h - BAR} width={w} height={BAR} rx={2} />);
    if (p.toolbar === "top") y += BAR + 2;
    h -= BAR + 2;
  } else {
    bars.push(<rect key="bar" className="wp-bar" x={p.toolbar === "left" ? x : x + w - BAR} y={y} width={BAR} height={h} rx={2} />);
    if (p.toolbar === "left") x += BAR + 2;
    w -= BAR + 2;
  }
  const panels = [];
  for (const [i, id] of p.left.entries()) {
    panels.push(panel(id, x + i * (PANEL + 2), y, h));
  }
  x += p.left.length * (PANEL + 2);
  w -= p.left.length * (PANEL + 2);
  for (const [i, id] of p.right.entries()) {
    panels.push(panel(id, x + w - (p.right.length - i) * (PANEL + 2) + 2, y, h));
  }
  w -= p.right.length * (PANEL + 2);
  // De rulers bovenaan (of onderaan als de tijd onderaan staat), dan de sporen.
  const rulers = Math.max(1, p.rulers.length);
  const rh = rulers * 3;
  const ry = y;
  const ty = y + rh + 1;
  const th = h - rh - 1;
  const hw = 18;
  const hx = p.headers === "left" ? x : x + w - hw;
  const lx = p.headers === "left" ? x + hw + 1 : x;
  const lw = w - hw - 1;
  const tracks = [];
  if (p.vertical) {
    for (let i = 0; i < 4; i++) {
      const cw = (lw + hw) / 4 - 2;
      const cx = x + i * (cw + 2);
      tracks.push(<rect key={`h${i}`} className="wp-head" x={cx} y={ty} width={cw} height={12} rx={1.5} />);
      for (let k = 0; k + 1 < LANES[i].length; k += 2) tracks.push(<rect key={`r${i}${k}`} className={`wp-clip c${i}`} x={cx + 2} y={ty + 14 + LANES[i][k] * (th - 16)} width={cw - 4} height={(LANES[i][k + 1] - LANES[i][k]) * (th - 16)} rx={1.5} />);
    }
  } else {
    const lh = th / 4;
    for (let i = 0; i < 4; i++) {
      const ly = ty + i * lh;
      tracks.push(<rect key={`h${i}`} className="wp-head" x={hx} y={ly + 0.5} width={hw} height={lh - 1.5} rx={1.5} />);
      for (let k = 0; k + 1 < LANES[i].length; k += 2) tracks.push(<rect key={`r${i}${k}`} className={`wp-clip c${i}`} x={lx + LANES[i][k] * lw} y={ly + 1.5} width={(LANES[i][k + 1] - LANES[i][k]) * lw} height={lh - 3.5} rx={1.5} />);
    }
  }
  const rulerLines = Array.from({ length: rulers }, (_, i) => <rect key={`ru${i}`} className="wp-ruler" x={p.vertical ? x : lx} y={ry + i * 3} width={p.vertical ? w : lw} height={2} rx={1} />);
  return (
    <svg className={`wsprev ${big ? "big" : ""}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-hidden>
      <rect className="wp-bg" x={0} y={0} width={W} height={H} rx={5} />
      {bars}
      {panels}
      {rulerLines}
      {tracks}
    </svg>
  );
}

function panel(id: string, x: number, y: number, h: number) {
  return (
    <g key={id}>
      <rect className="wp-panel" x={x} y={y} width={PANEL} height={h} rx={2} />
      <text className="wp-letter" x={x + PANEL / 2} y={y + 9} textAnchor="middle">
        {LETTER[id] ?? ""}
      </text>
    </g>
  );
}
