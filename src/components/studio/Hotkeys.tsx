"use client";

// Sneltoetsen instellen, zoals de Key Map-stand in Ableton: zet de mapping-stand
// aan, dan staat bij elke knop zijn toets. Klik een knop en druk een toets. Heeft
// een ander commando die toets al, dan zie je dat en kies je of je hem overneemt.
// Sets staan op deze computer (localStorage), zodat iedereen die hier werkt een
// eigen set kan kiezen. Het rekenwerk staat in src/lib/hotkeys.ts.

import { Select } from "./Select";
import { askConfirm, DialogHost } from "./Dialog";
import { installKeepInView } from "@/lib/keepInView";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  assign,
  Bindings,
  browserReserved,
  CommandId,
  COMMANDS,
  comboOf,
  conflictOf,
  formatCombo,
  normalize,
  removeKey,
  reservedFor,
  TemplateId,
  templateBindings,
  TEMPLATE_REV,
  withNewTemplateKeys,
  TEMPLATES,
} from "@/lib/hotkeys";
import { STUDIO, type StudioDict } from "@/i18n/studio";
import type { Lang } from "@/i18n/dict";

// ---------------------------------------------------------------- opslag

export interface HotkeySet {
  id: string;
  name: string;
  template: TemplateId;
  bindings: Bindings;
}
interface Stored {
  active: string;
  sets: HotkeySet[];
  /** De TEMPLATE_REV waarmee de sets voor het laatst zijn aangevuld. */
  rev?: number;
}

const KEY = "makemusic-hotkeys-v1";
const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

function fresh(mac: boolean): Stored {
  return { active: "default", rev: TEMPLATE_REV, sets: [{ id: "default", name: "OhMyDAW", template: "makemusic", bindings: templateBindings("makemusic", mac) }] };
}

let cache: Stored | null = null;
const listeners = new Set<() => void>();
function read(): Stored {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Stored) : null;
    if (parsed?.sets?.length) {
      const old = (parsed.rev ?? 1) < TEMPLATE_REV;
      cache = {
        ...parsed,
        rev: TEMPLATE_REV,
        sets: parsed.sets.map((x) => {
          const b = normalize(x.bindings as Record<string, string | string[]>);
          // Ronde 5: in de OhMyDAW-set wordt Mod+G groeperen (zoals Pro Tools); het raster schuift naar Mod+Alt+G.
          if ((parsed.rev ?? 1) < 5 && x.template === "makemusic" && b.gridCycle?.includes("Mod+G") && !b.groupTracks) {
            b.gridCycle = [...b.gridCycle.filter((c) => c !== "Mod+G"), "Mod+Alt+G"];
          }
          // Een set van voor de laatste ronde krijgt de nieuwe toetsen van zijn template erbij.
          return { ...x, bindings: old ? withNewTemplateKeys(b, templateBindings(x.template, isMac())) : b };
        }),
      };
      if (old) localStorage.setItem(KEY, JSON.stringify(cache));
    } else cache = fresh(isMac());
  } catch {
    cache = fresh(isMac());
  }
  return cache;
}
function write(next: Stored) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Geen opslag (privévenster): dan geldt het voor nu.
  }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const SERVER: Stored = fresh(false);

// ---------------------------------------------------------------- context

interface Pending {
  cmd: CommandId;
  combo: string;
  /** Wie de toets al heeft, of dat hij een akkoordletter is. */
  taken: CommandId | null;
  chordLetter: boolean;
  browser: boolean;
}

interface HotkeysApi {
  mac: boolean;
  sets: HotkeySet[];
  active: HotkeySet;
  bindings: Bindings;
  /** Alle toetsen van een commando, om te tonen. */
  label(cmd: CommandId): string;
  keys(cmd: CommandId): string[];
  commandFor(combo: string): CommandId | null;
  /** Props voor een knop: zo weet de mapping-stand welke knop wat doet. */
  hk(cmd: CommandId): { "data-cmd": CommandId; "data-key": string };
  mapping: boolean;
  setMapping(on: boolean): void;
  listening: CommandId | null;
  /** Luisteren naar een toets; "add" zet hem erbij in plaats van te vervangen. */
  listen(cmd: CommandId | null, mode?: "replace" | "add"): void;
  addMode: boolean;
  setAddMode(on: boolean): void;
  setActive(id: string): void;
  createSet(name: string, template: TemplateId): void;
  renameSet(id: string, name: string): void;
  deleteSet(id: string): void;
  resetSet(id: string): void;
  setBinding(cmd: CommandId, combo: string | null, mode?: "replace" | "add"): void;
  removeBinding(cmd: CommandId, combo: string): void;
}

const Ctx = createContext<HotkeysApi | null>(null);

export function useHotkeys(): HotkeysApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useHotkeys buiten HotkeysProvider");
  return v;
}

export function HotkeysProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  const s = STUDIO[lang];
  // Menu's en vensters altijd binnen beeld, waar de panelen ook staan.
  useEffect(() => installKeepInView(), []);
  const store = useSyncExternalStore(subscribe, read, () => SERVER);
  const mac = useSyncExternalStore(subscribe, isMac, () => false);
  const active = store.sets.find((x) => x.id === store.active) ?? store.sets[0];
  const bindings = active.bindings;
  const [mapping, setMappingState] = useState(false);
  const [listening, setListening] = useState<CommandId | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Knoppen houden na een klik geen focus. Anders drukt de spatie (play en
  // stop) ook de knop in die je het laatst aanklikte: na een klik op opnemen
  // begon de volgende spatie zo een nieuwe opname.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const b = (e.target as HTMLElement | null)?.closest?.("button");
      if (!b || !b.closest(".studio")) return;
      // Een open tekstveld eerst afsluiten, zodat wat je typte vastgelegd wordt.
      const el = document.activeElement as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) el.blur();
      e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if ((e.key === " " || e.key === "Enter") && el?.tagName === "BUTTON" && el.closest(".studio") && !el.closest(".win-overlay")) {
        if (e.key === " ") {
          e.preventDefault();
          el.blur();
        }
      }
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  const update = useCallback(
    (fn: (st: Stored) => Stored) => write(fn(read())),
    [],
  );
  const setBinding = useCallback(
    (cmd: CommandId, combo: string | null, mode: "replace" | "add" = "replace") =>
      update((st) => ({ ...st, sets: st.sets.map((x) => (x.id === st.active ? { ...x, bindings: assign(x.bindings, cmd, combo, mode) } : x)) })),
    [update],
  );
  const removeBinding = useCallback(
    (cmd: CommandId, combo: string) =>
      update((st) => ({ ...st, sets: st.sets.map((x) => (x.id === st.active ? { ...x, bindings: removeKey(x.bindings, cmd, combo) } : x)) })),
    [update],
  );
  /** Vervangen (zoals Ableton) of een toets erbij zetten. */
  const [addMode, setAddMode] = useState(false);

  const setMapping = useCallback((on: boolean) => {
    setMappingState(on);
    setListening(null);
    setPending(null);
    setNotice(null);
  }, []);

  /** Een toets die je net drukte: vrij is meteen toewijzen, bezet vraagt eerst. */
  const offer = useCallback(
    (cmd: CommandId, combo: string) => {
      const taken = conflictOf(bindings, combo, cmd);
      const chordLetter = !!reservedFor(combo);
      const browser = browserReserved(combo);
      if (!taken && !chordLetter && !browser) {
        setBinding(cmd, combo, addMode ? "add" : "replace");
        setListening(null);
        setNotice(s.hkAssigned(s.cmds[cmd], formatCombo(combo, mac)));
        return;
      }
      setPending({ cmd, combo, taken, chordLetter, browser });
    },
    [bindings, setBinding, s, mac, addMode],
  );

  // Geen browsermenu (afbeelding opslaan, inspecteren) in de studio; waar het
  // zin heeft staat een eigen menu. In tekstvelden blijft knippen en plakken.
  useEffect(() => {
    const off = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.("input, textarea, [contenteditable]")) return;
      e.preventDefault();
    };
    window.addEventListener("contextmenu", off);
    return () => window.removeEventListener("contextmenu", off);
  }, []);

  // Klikken in de mapping-stand: niet de knop indrukken, maar hem kiezen.
  useEffect(() => {
    if (!mapping) return;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest?.("[data-cmd]") as HTMLElement | null;
      if (!el || el.closest("[data-hk-ui]")) return;
      e.preventDefault();
      e.stopPropagation();
      setPending(null);
      setNotice(null);
      setListening(el.dataset.cmd as CommandId);
    };
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, [mapping]);

  // Luisteren naar de nieuwe toets. Escape annuleert, Backspace haalt hem weg.
  useEffect(() => {
    if (!listening || pending) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") return setListening(null);
      const combo = comboOf(e, mac);
      if (combo) offer(listening, combo);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listening, pending, mac, offer, setBinding, s]);

  const api = useMemo<HotkeysApi>(
    () => ({
      mac,
      sets: store.sets,
      active,
      bindings,
      label: (cmd) => (bindings[cmd] ?? []).map((k) => formatCombo(k, mac)).join(" / "),
      keys: (cmd) => bindings[cmd] ?? [],
      commandFor: (combo) => conflictOf(bindings, combo),
      hk: (cmd) => ({ "data-cmd": cmd, "data-key": (bindings[cmd] ?? []).map((k) => formatCombo(k, mac)).join(" ") }),
      mapping,
      setMapping,
      listening,
      listen: (cmd, mode) => {
        setPending(null);
        setNotice(null);
        if (mode) setAddMode(mode === "add");
        setListening(cmd);
      },
      addMode,
      setAddMode,
      setActive: (id) => update((st) => ({ ...st, active: id })),
      createSet: (name, template) =>
        update((st) => {
          const id = crypto.randomUUID();
          return { ...st, active: id, sets: [...st.sets, { id, name, template, bindings: templateBindings(template, mac) }] };
        }),
      renameSet: (id, name) => update((st) => ({ ...st, sets: st.sets.map((x) => (x.id === id ? { ...x, name } : x)) })),
      deleteSet: (id) =>
        update((st) => {
          const sets = st.sets.filter((x) => x.id !== id);
          if (!sets.length) return fresh(mac);
          return { active: st.active === id ? sets[0].id : st.active, sets };
        }),
      resetSet: (id) =>
        update((st) => ({ ...st, sets: st.sets.map((x) => (x.id === id ? { ...x, bindings: templateBindings(x.template, mac) } : x)) })),
      setBinding,
      removeBinding,
    }),
    [mac, store.sets, active, bindings, mapping, setMapping, listening, update, setBinding, removeBinding, addMode],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <DialogHost />
      {(mapping || listening) && (
        <MapBar
          s={s}
          api={api}
          pending={pending}
          notice={notice}
          onAccept={() => {
            if (!pending) return;
            setBinding(pending.cmd, pending.combo, addMode ? "add" : "replace");
            setNotice(s.hkAssigned(s.cmds[pending.cmd], formatCombo(pending.combo, mac)));
            setPending(null);
            setListening(null);
          }}
          onCancel={() => {
            setPending(null);
            setListening(null);
          }}
        />
      )}
    </Ctx.Provider>
  );
}

/** De balk onderin tijdens de mapping-stand: wat je doet, en de keuze bij een conflict. */
function MapBar({ s, api, pending, notice, onAccept, onCancel }: {
  s: StudioDict; api: HotkeysApi; pending: Pending | null; notice: string | null; onAccept(): void; onCancel(): void;
}) {
  const key = pending ? formatCombo(pending.combo, api.mac) : "";
  return (
    <div className="mapbar" data-hk-ui>
      <span className="mtag">{s.hkMapping}</span>
      <Select value={api.active.id} onChange={(e) => api.setActive(e.target.value)} title={s.hkSet}>
        {api.sets.map((x) => (
          <option key={x.id} value={x.id}>{x.name}</option>
        ))}
      </Select>
      {pending ? (
        <span className="msg warn">
          {pending.taken && <>{s.hkTaken(key, s.cmds[pending.taken])} </>}
          {pending.chordLetter && <>{s.hkChordLetter(key)} </>}
          {pending.browser && <>{s.hkBrowser(key)} </>}
          <b>{s.hkUseFor(key, s.cmds[pending.cmd])}</b>
          <button className="b on" onClick={onAccept}>{pending.taken ? s.hkReplace : s.hkUse}</button>
          <button className="b" onClick={onCancel}>{s.hkCancel}</button>
        </span>
      ) : api.listening ? (
        <span className="msg live">
          {s.hkPress(s.cmds[api.listening])}
          <label className="add">
            <input type="checkbox" checked={api.addMode} onChange={(e) => api.setAddMode(e.target.checked)} />
            {s.hkAddExtra}
          </label>
          {api.keys(api.listening).length > 0 && (
            <button className="b" onClick={() => { api.setBinding(api.listening!, null); api.listen(null); }}>{s.hkRemoveAll}</button>
          )}
        </span>
      ) : (
        <span className="msg">{notice ?? s.hkIntro}</span>
      )}
      <span className="sp" />
      <button className="b dark" onClick={() => window.dispatchEvent(new CustomEvent("studio:open", { detail: "hotkeys" }))}>{s.hkAll}</button>
      {api.mapping && <button className="b on" onClick={() => api.setMapping(false)}>{s.hkDone}</button>}
    </div>
  );
}

/** Het venster met alle sneltoetsen, per groep, en het beheer van de sets. */
export function HotkeysPanel({ s }: { s: StudioDict }) {
  const api = useHotkeys();
  const [template, setTemplate] = useState<TemplateId>("protools");
  const groups = ["transport", "windows", "tracks", "edit"] as const;
  return (
    <div className="hkpanel">
      <div className="sets">
        <label>
          <span>{s.hkSet}</span>
          <Select value={api.active.id} onChange={(e) => api.setActive(e.target.value)}>
            {api.sets.map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </Select>
        </label>
        <input
          key={api.active.id}
          className="name"
          defaultValue={api.active.name}
          title={s.hkRenameSet}
          onBlur={(e) => e.target.value.trim() && api.renameSet(api.active.id, e.target.value.trim())}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <button className="b dark" title={s.hkResetHint(TEMPLATES[api.active.template].name)} onClick={async () => (await askConfirm(s.hkResetAsk, { ok: s.hkReset, cancel: s.askCancel })) && api.resetSet(api.active.id)}>{s.hkReset}</button>
        <button className="b dark" disabled={api.sets.length < 2} onClick={async () => (await askConfirm(s.hkDeleteAsk(api.active.name), { danger: true, ok: s.askDelete, cancel: s.askCancel })) && api.deleteSet(api.active.id)}>{s.hkDelete}</button>
      </div>
      <div className="sets">
        <span>{s.hkNewFrom}</span>
        <Select value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)}>
          {(Object.keys(TEMPLATES) as TemplateId[]).map((t) => (
            <option key={t} value={t}>{TEMPLATES[t].name}</option>
          ))}
        </Select>
        <button className="b" onClick={() => api.createSet(TEMPLATES[template].name, template)}>{s.hkCreate}</button>
        <span className="hint">{s.hkTemplateNote}</span>
      </div>
      <p className="hint">{s.hkPanelHint}</p>
      <div className="groups">
        {groups.map((g) => (
          <section key={g}>
            <h3>{s.cmdGroups[g]}</h3>
            {COMMANDS.filter((c) => c.group === g).map((c) => (
              <div key={c.id} className={`row ${api.listening === c.id ? "listening" : ""}`}>
                <span>{s.cmds[c.id]}</span>
                <span className="chips">
                  {api.keys(c.id).map((k) => (
                    <span key={k} className="chip">
                      <button className="key" data-hk-ui title={s.hkChangeKey} onClick={() => api.listen(c.id, "replace")}>{formatCombo(k, api.mac)}</button>
                      <button className="x" data-hk-ui title={s.hkRemove} onClick={() => api.removeBinding(c.id, k)}>×</button>
                    </span>
                  ))}
                  {api.listening === c.id ? (
                    <span className="key live">{s.hkPressShort}</span>
                  ) : (
                    <button className="key add" data-hk-ui title={s.hkAddExtra} onClick={() => api.listen(c.id, "add")}>+</button>
                  )}
                </span>
              </div>
            ))}
          </section>
        ))}
        <section>
          <h3>{s.cmdGroups.fixed}</h3>
          <div className="row"><span>{s.hkTypeChord}</span><span className="key fixed">A … G</span></div>
          <div className="row"><span>{s.hkCancelKey}</span><span className="key fixed">Esc</span></div>
        </section>
      </div>
    </div>
  );
}
