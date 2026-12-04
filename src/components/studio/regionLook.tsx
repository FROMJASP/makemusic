"use client";

// Kleur, dempen en vergrendelen per region (stap 1 van docs/regions-ux.md): de regels in het
// regionmenu. Geldt voor de aangeklikte region plus de andere gekozen regions op dat spoor.

import type { MenuItem } from "./ContextMenu";
import { PALETTE } from "./ColorPicker";
import type { Region } from "@/lib/regions";
import { RL } from "@/i18n/regionLook";

export function regionLookItems(o: {
  /** Alle regions van het spoor. */
  list: Region[];
  /** De gekozen regions (de aangeklikte erbij). */
  ids: Set<string>;
  edit(fn: (l: Region[]) => Region[], label: string): void;
  close(): void;
}): MenuItem[] {
  const chosen = o.list.filter((x) => o.ids.has(x.id));
  if (!chosen.length) return [];
  const set = (fn: (r: Region) => Region, label: string) => o.edit((l) => l.map((x) => (o.ids.has(x.id) ? fn({ ...x }) : x)), label);
  const allMuted = chosen.every((x) => x.mute);
  const allLocked = chosen.every((x) => x.locked);
  const color = chosen.every((x) => x.color === chosen[0].color) ? chosen[0].color : null;
  const pick = (c: string | undefined) => {
    set((x) => {
      if (c) x.color = c;
      else delete x.color;
      return x;
    }, RL.color);
    o.close();
  };
  return [
    {
      kind: "custom",
      render: () => (
        <div className="rgcolors" role="group" aria-label={RL.color}>
          <button className={`none ${color === undefined ? "on" : ""}`} title={RL.trackColor} onClick={() => pick(undefined)} />
          {PALETTE.slice(0, 23).map((c) => (
            <button key={c} className={color === c ? "on" : ""} style={{ background: c }} title={c} onClick={() => pick(c)} />
          ))}
        </div>
      ),
    },
    {
      label: allMuted ? RL.unmute : RL.mute,
      onClick: () => set((x) => {
        if (allMuted) delete x.mute;
        else x.mute = true;
        return x;
      }, allMuted ? RL.unmute : RL.mute),
    },
    {
      label: allLocked ? RL.unlock : RL.lock,
      onClick: () => set((x) => {
        if (allLocked) delete x.locked;
        else x.locked = true;
        return x;
      }, allLocked ? RL.unlock : RL.lock),
    },
  ];
}
