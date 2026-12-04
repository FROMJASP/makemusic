"use client";

// Muis per handeling (stap 9c van docs/regions-ux.md): in het sneltoetsenvenster per handeling de toetsen die je vasthoudt
// bij het slepen, en een template per DAW. Per computer (mouseMods.ts).

import { useSyncExternalStore } from "react";
import { clashes, MOD_CHOICES, MOUSE_ACTIONS, MOUSE_TEMPLATES, mouseMods, onMouseMods, setMouseMods } from "@/lib/mouseMods";
import { formatCombo, TEMPLATES, type TemplateId } from "@/lib/hotkeys";
import { MOUSE } from "@/i18n/mouse";
import { Select } from "./Select";
import "./mouse.css";

export function MouseMappings({ mac }: { mac: boolean }) {
  const m = useSyncExternalStore(onMouseMods, mouseMods, mouseMods);
  const bad = new Set(clashes(m).map(([a]) => a));
  // Een combinatie tonen zoals een toets, zonder toets erachter (⌥⌘ of Alt+Ctrl).
  const show = (c: string) => (c ? formatCombo(`${c}+X`, mac).replace(/\+?X$/, "") : MOUSE.never);
  const same = (Object.keys(MOUSE_TEMPLATES) as TemplateId[]).find((t) => MOUSE_ACTIONS.every((a) => MOUSE_TEMPLATES[t][a] === m[a]));
  return (
    <section className="mousemods">
      <h3 title={MOUSE.hint}>{MOUSE.title}</h3>
      <div className="row">
        <span>{MOUSE.template}</span>
        <Select value={same ?? ""} onChange={(e) => e.target.value && setMouseMods({ ...MOUSE_TEMPLATES[e.target.value as TemplateId] })}>
          {!same && <option value="">-</option>}
          {(Object.keys(MOUSE_TEMPLATES) as TemplateId[]).map((t) => (
            <option key={t} value={t}>{TEMPLATES[t].name}</option>
          ))}
        </Select>
      </div>
      {MOUSE_ACTIONS.map((a) => (
        <div key={a} className={`row ${bad.has(a) ? "clash" : ""}`} title={bad.has(a) ? MOUSE.clash : undefined}>
          <span>{MOUSE.actions[a]}</span>
          <Select value={m[a]} className={`mm-${a}`} onChange={(e) => setMouseMods({ ...m, [a]: e.target.value })}>
            {MOD_CHOICES.filter((c) => mac || !c.includes("Ctrl")).map((c) => (
              <option key={c} value={c}>{show(c)}</option>
            ))}
          </Select>
        </div>
      ))}
    </section>
  );
}
