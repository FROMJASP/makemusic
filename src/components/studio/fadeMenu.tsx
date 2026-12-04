"use client";

// Fadevormen en crossfades in het regionmenu (stap 2 van docs/regions-ux.md). Een vorm geldt voor
// de aangeklikte region plus de andere gekozen regions op dat spoor.

import type { MenuItem } from "./ContextMenu";
import { FADE_PRESETS, presetOf, xfadeShape, type FadePreset, type XfadeKind } from "@/lib/fadeShape";
import { xfadeKindOf, type Region } from "@/lib/regions";
import { FD } from "@/i18n/fades";

const SHAPES: FadePreset[] = ["linear", "exp", "log", "s"];

export function fadeItems(o: {
  list: Region[];
  ids: Set<string>;
  /** De region ervoor als ze een crossfade hebben, anders null. */
  left: Region | null;
  right: Region;
  edit(fn: (l: Region[]) => Region[], label: string): void;
  auto: boolean;
  setAuto(v: boolean): void;
  setKind(k: XfadeKind): void;
}): MenuItem[] {
  const chosen = o.list.filter((x) => o.ids.has(x.id));
  if (!chosen.length) return [];
  const same = (get: (r: Region) => FadePreset | null) => (chosen.every((x) => get(x) === get(chosen[0])) ? get(chosen[0]) : null);
  const shapeRow = (key: "fadeInShape" | "fadeOutShape", label: string): MenuItem => ({
    kind: "choice",
    label,
    title: FD.shapeTitle,
    options: SHAPES.map((p) => ({ label: FD.shapes[p], value: p })),
    value: same((r) => presetOf(r[key])),
    onPick: (v) =>
      o.edit(
        (l) =>
          l.map((x) => {
            if (!o.ids.has(x.id)) return x;
            const y = { ...x };
            if (v === "linear") delete y[key];
            else y[key] = { ...FADE_PRESETS[v as FadePreset] };
            return y;
          }),
        label,
      ),
  });
  const items: MenuItem[] = [shapeRow("fadeInShape", FD.fadeIn), shapeRow("fadeOutShape", FD.fadeOut)];
  const left = o.left;
  if (left) {
    items.push({
      kind: "choice",
      label: FD.xfade,
      title: FD.xfadeTitle,
      options: [
        { label: FD.power, value: "power" },
        { label: FD.gain, value: "gain" },
      ],
      value: xfadeKindOf(left, o.right),
      onPick: (v) => {
        const shape = xfadeShape(v as XfadeKind);
        o.setKind(v as XfadeKind);
        o.edit(
          (l) =>
            l.map((x) => {
              if (x.id !== left.id && x.id !== o.right.id) return x;
              const key = x.id === left.id ? "fadeOutShape" : "fadeInShape";
              const y = { ...x };
              if (shape) y[key] = shape;
              else delete y[key];
              return y;
            }),
          FD.xfade,
        );
      },
    });
  }
  items.push({ label: FD.auto, checked: o.auto, onClick: () => o.setAuto(!o.auto) });
  return items;
}
