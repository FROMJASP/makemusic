"use client";

// Eén baan van het Edit-venster, gememoïseerd (docs/lanes-memo.md). De inhoud tekent `draw` (renderLane in EditWindow, via
// een doorgever naar de nieuwste versie). De baan rendert alleen opnieuw als de generatie (alle state behalve de
// selectie) verandert, of zijn eigen selectie of rij; bij het kiezen van een spoor renderen dus alleen de twee banen
// die het merken.

import { memo, type ReactNode } from "react";

export interface LaneRow {
  tr: { id: string };
  i: number;
  depth: number;
}

interface Props<R extends LaneRow> {
  draw(row: R, rowIx: number): ReactNode;
  row: R;
  rowIx: number;
  /** De diepte van de volgende rij (de laatste van een groep sluit af). */
  next: number | undefined;
  /** Nieuw object bij elke wijziging buiten de selectie. */
  gen: object;
  sel: boolean;
  ch: boolean;
}

function Lane<R extends LaneRow>({ draw, row, rowIx }: Props<R>) {
  return <>{draw(row, rowIx)}</>;
}

export const TrackLane = memo(
  Lane,
  (a, b) => a.gen === b.gen && a.sel === b.sel && a.ch === b.ch && a.row.tr === b.row.tr && a.row.i === b.row.i && a.row.depth === b.row.depth && a.rowIx === b.rowIx && a.next === b.next,
) as typeof Lane;

/** Een deel van een baan dat alleen opnieuw rendert als `k` (stap voor stap vergeleken) verandert; `render` wordt dan
 *  niet eens aangeroepen. De spoorkop gebruikt het: zoomen verandert de tijdlijn, niet de kop (5-12-2026). */
function Part({ render }: { render: () => ReactNode; k: readonly unknown[] }) {
  return <>{render()}</>;
}
export const LanePart = memo(Part, (a, b) => a.k.length === b.k.length && a.k.every((x, i) => x === b.k[i]));
