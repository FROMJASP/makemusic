"use client";

// Instellingen van het radial menu (RadialMenu.tsx): aan of uit en de zijknop in Setup > Preferences, en wat
// erin staat per plek in het sneltoetsenvenster (per sneltoetsenset, zoals de toetsen). Opslag in radialStore.ts.

import { useState, useSyncExternalStore } from "react";
import "./radial.css";
import type { StudioDict } from "@/i18n/studio";
import { RAD } from "@/i18n/radial";
import { COMMANDS, formatCombo, type CommandId } from "@/lib/hotkeys";
import { DEFAULT_LAYOUT, PLACE_ACTIONS, PLACES, RING, USER_SLOTS, type RadialPlace, type RadialSlot } from "@/lib/radial";
import { layoutFor, radialPrefs, serverRadial, setRadialPrefs, subscribeRadial } from "@/lib/radialStore";
import { Select } from "./Select";
import type { HotkeysApi } from "./Hotkeys";

const usePrefs = () => useSyncExternalStore(subscribeRadial, radialPrefs, serverRadial);

/** Setup > Preferences: aan of uit, en of de zijknop van de muis hem ook opent. */
export function RadialPrefsRow({ keyLabel }: { keyLabel: string }) {
  const p = usePrefs();
  return (
    <section className="radpref">
      <h3>{RAD.title}</h3>
      <label>
        <input type="checkbox" checked={!p.off} onChange={(e) => setRadialPrefs((x) => ({ ...x, off: !e.target.checked }))} />
        {RAD.prefOn}
      </label>
      <span className="hint">{RAD.prefHint(keyLabel || "`")}</span>
      <label>
        <input type="checkbox" checked={!!p.side} disabled={!!p.off} onChange={(e) => setRadialPrefs((x) => ({ ...x, side: e.target.checked }))} />
        {RAD.prefSide}
      </label>
      <span className="hint">{RAD.prefMiddle}</span>
    </section>
  );
}

/** In het sneltoetsenvenster: wat het menu per plek toont, voor de actieve set. */
export function RadialSection({ s, api }: { s: StudioDict; api: HotkeysApi }) {
  const p = usePrefs();
  const [place, setPlace] = useState<RadialPlace>("range");
  const setId = api.active.id;
  const layout = layoutFor(setId, p);
  const slots = layout[place];
  const put = (next: RadialSlot[]) => setRadialPrefs((x) => ({ ...x, layouts: { ...(x.layouts ?? {}), [setId]: { ...layoutFor(setId, x), [place]: next } } }));
  const cmdName = (c: string) => (s.appMenu.short as Record<string, string>)[c] ?? s.cmds[c as CommandId] ?? c;
  const options = (withGroup: boolean) => (
    <>
      <option value="">{RAD.empty}</option>
      {withGroup && <option value="group:more">{RAD.group}</option>}
      {PLACE_ACTIONS[place].length > 0 && (
        <optgroup label={RAD.places[place]}>
          {PLACE_ACTIONS[place].map((id) => <option key={id} value={id}>{RAD.actions[id]}</option>)}
        </optgroup>
      )}
      {(["edit", "transport", "tracks", "windows"] as const).map((g) => (
        <optgroup key={g} label={s.cmdGroups[g]}>
          {COMMANDS.filter((c) => c.group === g && c.id !== "radialMenu").map((c) => <option key={c.id} value={`cmd:${c.id}`}>{cmdName(c.id)}</option>)}
        </optgroup>
      ))}
    </>
  );
  const rows = Array.from({ length: USER_SLOTS }, (_, i) => slots[i] ?? { id: "" });
  const custom = !!p.layouts?.[setId];
  return (
    <section className="radset" data-hk-ui>
      <h3>{RAD.title}</h3>
      <p className="hint">{RAD.setupHint} {api.keys("radialMenu" as CommandId).map((k) => formatCombo(k, api.mac)).join(" / ")}</p>
      <div className="places seg">
        {PLACES.map((x) => (
          <button key={x} className={`b dark ${x === place ? "on" : ""}`} onClick={() => setPlace(x)}>{RAD.places[x]}</button>
        ))}
        <button className="b dark" disabled={!custom} onClick={() => setRadialPrefs((x) => { const l = { ...(x.layouts ?? {}) }; delete l[setId]; return { ...x, layouts: l }; })}>{RAD.reset}</button>
      </div>
      <div className="slots">
        {rows.map((slot, i) => (
          <SlotRow
            key={`${place}:${i}`}
            n={i + 1}
            slot={slot}
            options={options}
            onChange={(v) => {
              const next = rows.map((x) => ({ ...x }));
              next[i] = v.startsWith("group:") ? { id: v, sub: slot.sub ?? DEFAULT_LAYOUT[place].find((x) => x.sub)?.sub ?? [] } : { id: v };
              put(trimEnd(next));
            }}
            onSub={(k, v) => {
              const next = rows.map((x) => ({ ...x }));
              const sub = [...(slot.sub ?? [])];
              while (sub.length <= k) sub.push("");
              sub[k] = v;
              next[i] = { ...slot, sub: sub.filter((x, j) => x || j < RING).slice(0, RING) };
              put(trimEnd(next));
            }}
          />
        ))}
        <span className="sl">{RAD.slot(USER_SLOTS + 1)}</span>
        <span className="fixedslot">{RAD.off}</span>
      </div>
    </section>
  );
}

/** Lege vakken achteraan horen niet bewaard te worden. */
function trimEnd(list: RadialSlot[]): RadialSlot[] {
  const out = [...list];
  while (out.length && !out[out.length - 1].id) out.pop();
  return out;
}

function SlotRow({ n, slot, options, onChange, onSub }: { n: number; slot: RadialSlot; options: (withGroup: boolean) => React.ReactNode; onChange(v: string): void; onSub(k: number, v: string): void }) {
  const group = slot.id.startsWith("group:");
  return (
    <>
      <span className="sl">{RAD.slot(n)}</span>
      <Select value={slot.id} onChange={(e) => onChange(e.target.value)}>{options(true)}</Select>
      {group && (
        <div className="subslots">
          {Array.from({ length: RING }, (_, k) => (
            <Select key={k} value={slot.sub?.[k] ?? ""} onChange={(e) => onSub(k, e.target.value)}>{options(false)}</Select>
          ))}
        </div>
      )}
    </>
  );
}
