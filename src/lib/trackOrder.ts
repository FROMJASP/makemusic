// De volgorde van de sporen zoals het scherm ze toont, en een spoor verplaatsen.
// Een groep staat met zijn leden eronder (ingeklapt: verborgen); de volgorde komt
// uit de lijst `tracks` zelf. Verplaatsen gebeurt in termen van wat je ziet: "zet
// dit spoor op plek k van de zichtbare rijen". Landt een spoor tussen de leden van
// een groep, of direct onder een open groepskop, dan wordt het lid van die groep;
// elders speelt het weer op de master. Een groep zit nooit in een groep, dus een
// groep landt alleen tussen rijen op het bovenste niveau, met al zijn leden mee.

import type { TrackSpec } from "./song";

export interface OrderedTrack {
  tr: TrackSpec;
  /** Plek in de lijst `tracks` (voor de standaardkleur). */
  i: number;
  depth: 0 | 1;
  hidden: boolean;
}

export function orderOf(list: TrackSpec[]): OrderedTrack[] {
  const groups = new Set(list.filter((t) => t.kind === "group").map((t) => t.id));
  const groupOf = (t: TrackSpec) => (t.kind !== "group" && t.group && groups.has(t.group) ? t.group : null);
  return list
    .map((tr, i) => ({ tr, i }))
    .filter(({ tr }) => !groupOf(tr))
    .flatMap(({ tr, i }) => [
      { tr, i, depth: 0 as const, hidden: false },
      ...(tr.kind === "group"
        ? list
            .map((m, j) => ({ tr: m, i: j, depth: 1 as const, hidden: !!tr.collapsed }))
            .filter(({ tr: m }) => groupOf(m) === tr.id)
        : []),
    ]);
}

/** Het spoor `id` op plek `k` van de zichtbare rijen zonder hemzelf (en zonder zijn leden). */
export function moveTo(list: TrackSpec[], id: string, k: number): TrackSpec[] {
  const me = list.find((t) => t.id === id);
  if (!me) return list;
  const isGroup = me.kind === "group";
  const rest = orderOf(list).filter((o) => !o.hidden && o.tr.id !== id && !(isGroup && o.tr.group === id));
  let at = Math.max(0, Math.min(rest.length, Math.round(k)));
  if (isGroup) while (rest[at] && rest[at].depth === 1) at++;
  const next = rest[at];
  const prev = rest[at - 1];
  const moved: TrackSpec = { ...me };
  if (!isGroup) {
    const join = next?.depth === 1 ? next.tr.group : prev?.tr.kind === "group" && !prev.tr.collapsed ? prev.tr.id : undefined;
    if (join) moved.group = join;
    else delete moved.group;
  }
  const out = list.filter((t) => t.id !== id);
  const pos = next ? out.findIndex((t) => t.id === next.tr.id) : out.length;
  out.splice(pos < 0 ? out.length : pos, 0, moved);
  return out;
}
