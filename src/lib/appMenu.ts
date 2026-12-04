"use client";

// De menubalk van het systeem (macOS) praat met de studio via dit register. Elk
// menu-item heeft een id ("cmd:play", "view:vertical", "file:new", "ws:voiceover");
// wie die handeling kent (Edit-venster, Projects, de vensters van Tools en Setup)
// meldt zich hier met een handler en eventueel een vinkje. Een item zonder handler is
// grijs. Eén bron: dezelfde commando's als de sneltoetsen en de menu's in het venster.

type Handler = (id: string) => void;

interface Owner {
  handlers: Record<string, Handler>;
  checked: Record<string, boolean>;
}

const owners = new Map<string, Owner>();
const listeners = new Set<() => void>();
let queued = false;

function notify() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    listeners.forEach((l) => l());
  });
}

/**
 * Handlers en vinkjes van één onderdeel zetten (vervangt de vorige van dat onderdeel).
 * Een sleutel die op ":" eindigt ("ws:") geldt voor elk id dat ermee begint.
 */
export function setMenuOwner(owner: string, handlers: Record<string, Handler>, checked: Record<string, boolean> = {}) {
  const prev = owners.get(owner);
  owners.set(owner, { handlers, checked });
  // Alleen melden als er iets veranderde dat het menu ziet: welke ids en welke vinkjes.
  const same =
    prev &&
    Object.keys(prev.handlers).join() === Object.keys(handlers).join() &&
    JSON.stringify(prev.checked) === JSON.stringify(checked);
  if (!same) notify();
}

export function dropMenuOwner(owner: string) {
  if (owners.delete(owner)) notify();
}

export function onMenuChange(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

function handlerFor(id: string): Handler | undefined {
  for (const o of owners.values()) {
    if (o.handlers[id]) return o.handlers[id];
    for (const k of Object.keys(o.handlers)) if (k.endsWith(":") && id.startsWith(k)) return o.handlers[k];
  }
  return undefined;
}

export function menuHas(id: string): boolean {
  return !!handlerFor(id);
}

export function menuChecked(id: string): boolean | undefined {
  for (const o of owners.values()) if (id in o.checked) return o.checked[id];
  return undefined;
}

// Een sneltoets die de pagina zelf al afhandelde (preventDefault) mag het menu niet
// nog eens doen: WKWebView geeft de toets eerst aan de pagina, dan pas aan het menu.
let lastKey = { t: -1e9, handled: false };
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => {
    // Na alle andere listeners kijken of iemand hem afhandelde.
    setTimeout(() => void (lastKey = { t: performance.now(), handled: e.defaultPrevented }), 0);
  });
}

/** Een menu-item gekozen: de handler uitvoeren, tenzij de toets net al door de pagina is gedaan. */
export function runMenu(id: string): boolean {
  if (lastKey.handled && performance.now() - lastKey.t < 150) return true;
  // In een tekstveld zijn sneltoetsen van het veld zelf (de pagina gaf ze door, dus niet afgehandeld).
  const el = document.activeElement as HTMLElement | null;
  const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
  if (typing && performance.now() - lastKey.t < 150) return true;
  const h = handlerFor(id);
  if (!h) return false;
  h(id);
  return true;
}

/** Een handeling uitvoeren zonder toets (MIDI-bediening, MidiControl.tsx). False als niemand hem kent. */
export function runCommand(id: string): boolean {
  const h = handlerFor(id);
  if (!h) return false;
  h(id);
  return true;
}

/** Hooggeschreven sneltoets ("Mod+Shift+Z") als accelerator voor het systeemmenu; null zonder Cmd/Ctrl/Alt. */
export function accelOf(combo: string | undefined): string | null {
  if (!combo) return null;
  const parts = combo.split("+");
  const key = parts.pop() ?? "";
  if (!parts.some((m) => m === "Mod" || m === "Ctrl" || m === "Alt")) return null;
  const mods = parts.map((m) => (m === "Mod" ? "CmdOrCtrl" : m === "Ctrl" ? "Control" : m));
  const k = key === "Up" || key === "Down" || key === "Left" || key === "Right" ? `Arrow${key}` : key;
  return [...mods, k].join("+");
}

/** Alle ids met een handler (voor de headless tests, testHook.ts). */
export function menuIds(): string[] {
  return [...owners.values()].flatMap((o) => Object.keys(o.handlers)).filter((k) => !k.endsWith(":"));
}
