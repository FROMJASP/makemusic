"use client";

// Thema's in het scherm (docs/themes.md): welke geldt (Layout.theme, dus per workspace), je eigen thema's op deze computer en
// met een account in `users.prefs.themes` (samenvoegen zoals workspaces), en het toepassen:
// één <style id="omd-theme"> in <head>. De omgerekende CSS staat ook in localStorage, zodat
// THEME_SCRIPT hem vóór de eerste tekening zet (geen flits van het verkeerde thema).

import { useSyncExternalStore } from "react";
import { cleanThemeSync, cleanTheme, mergeThemes, themeCss, type Theme, type ThemeSync } from "./themeClean";
import { BUILT_IN_THEMES, DEFAULT_THEME } from "./themes";
import { api } from "./api";
import { layoutNow, setLayout, subscribeLayout } from "./layout";
import { notePrefsResponse, prefsAllowed } from "./prefsAccount";

export type { Theme } from "./themeClean";

const OWN = "ohmydaw-themes";
const DELETED = "ohmydaw-themes-deleted";
export const THEME_CSS_KEY = "ohmydaw-theme-css";

type Snap = { own: Theme[]; deleted: string[] };
const listeners = new Set<() => void>();
let snap: Snap | null = null;
/** Een thema dat je in de editor aan het maken bent: even tonen, niet bewaren. */
let preview: Theme | null = null;

function read(): Snap {
  if (snap) return snap;
  try {
    const sync = cleanThemeSync({ own: JSON.parse(localStorage.getItem(OWN) ?? "[]"), deleted: JSON.parse(localStorage.getItem(DELETED) ?? "[]") });
    snap = sync;
  } catch {
    snap = { own: [], deleted: [] };
  }
  return snap;
}

export function allThemes(): Theme[] {
  return [...BUILT_IN_THEMES, ...read().own];
}
export function themeById(id: string): Theme | undefined {
  return allThemes().find((t) => t.id === id);
}
export function activeThemeId(): string {
  return layoutNow().theme ?? DEFAULT_THEME.id;
}
export function activeTheme(): Theme {
  return themeById(activeThemeId()) ?? DEFAULT_THEME;
}

/** Het thema op de pagina zetten (ook in een extra venster: elk venster leest dezelfde opslag). */
export function applyTheme(t: Theme = preview ?? activeTheme()): void {
  if (typeof document === "undefined") return;
  const css = themeCss(t);
  let el = document.getElementById("omd-theme") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "omd-theme";
    document.head.appendChild(el);
  }
  if (!preview) {
    try {
      localStorage.setItem(THEME_CSS_KEY, css + `/*mode:${t.mode}*/`);
    } catch {}
  }
  if (el.textContent === css) return;
  el.textContent = css;
  document.documentElement.dataset.theme = t.mode;
  themeGen++;
  themeListeners.forEach((f) => f());
}

/** Telt op bij elk ander thema: canvassen lezen hun kleuren opnieuw (`themeColor`). */
let themeGen = 0;
const themeListeners = new Set<() => void>();
export function onThemeChange(f: () => void): () => void {
  themeListeners.add(f);
  return () => void themeListeners.delete(f);
}
const cache = new Map<string, string>();
let cacheGen = -1;
/** De waarde van een CSS-variabele (bv. "--bg23") voor op een canvas, per thema één keer gelezen. */
export function themeColor(name: string, fallback = "#808080"): string {
  if (typeof document === "undefined") return fallback;
  if (cacheGen !== themeGen) {
    cache.clear();
    cacheGen = themeGen;
  }
  let v = cache.get(name);
  if (v === undefined) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    cache.set(name, v);
  }
  return v;
}

function write(next: Snap, opts: { fromServer?: boolean; push?: boolean } = {}) {
  snap = next;
  try {
    localStorage.setItem(OWN, JSON.stringify(next.own));
    localStorage.setItem(DELETED, JSON.stringify(next.deleted));
  } catch {}
  applyTheme();
  listeners.forEach((l) => l());
  if (!opts.fromServer && opts.push !== false) {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void pushThemes(), 800);
  }
}

/** Een thema kiezen: het hoort bij de indeling, dus bij de workspace, en gaat met het account mee. */
export function setActiveTheme(id: string): void {
  if (!themeById(id)) return;
  setLayout({ ...layoutNow(), theme: id });
}

/** Een eigen thema bewaren (nieuw of bijgewerkt); geeft het schone thema terug. */
export function saveTheme(t: Theme): Theme | null {
  const c = cleanTheme(t);
  if (!c || BUILT_IN_THEMES.some((b) => b.id === c.id)) return null;
  const s = read();
  const own = s.own.some((o) => o.id === c.id) ? s.own.map((o) => (o.id === c.id ? c : o)) : [...s.own, c];
  write({ ...s, own });
  return c;
}

export function deleteTheme(id: string): void {
  const s = read();
  if (!s.own.some((o) => o.id === id)) return;
  write({ own: s.own.filter((o) => o.id !== id), deleted: [...s.deleted, id] });
}

/** Tijdens bewerken: dit thema tonen zonder het te bewaren (null zet het bewaarde terug). */
export function previewTheme(t: Theme | null): void {
  preview = t;
  applyTheme();
}

/** Een nieuw, vrij id voor een eigen thema. */
export function newThemeId(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "theme";
  return `${base}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------- account

let pushTimer: ReturnType<typeof setTimeout> | null = null;

async function pushThemes(): Promise<void> {
  if (!prefsAllowed()) return;
  const { own, deleted } = read();
  try {
    const r = notePrefsResponse(await api("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ themes: { own, deleted } }) }));
    if (!r.ok) return;
    const j = (await r.json()) as { themes?: unknown };
    if (j.themes) adopt(cleanThemeSync(j.themes));
  } catch {}
}

function adopt(server: ThemeSync) {
  const here = read();
  const merged = mergeThemes(here, server);
  if (JSON.stringify(merged) === JSON.stringify(here)) return;
  write(merged, { fromServer: true });
}

/** Bij het openen met een account: thema's van de server erbij, en die van hier erheen. */
export async function pullThemes(): Promise<void> {
  try {
    const r = await api("/api/prefs");
    if (!r.ok) return;
    const j = (await r.json()) as { themes?: unknown };
    const server = cleanThemeSync(j.themes);
    adopt(server);
    if (JSON.stringify(mergeThemes(server, read())) !== JSON.stringify(server)) void pushThemes();
  } catch {}
}

// ---------------------------------------------------------------- React

const SERVER: Snap = { own: [], deleted: [] };
export function useThemes(): Snap {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    read,
    () => SERVER,
  );
}

/** Andere vensters (Edit, Mix, paneel) van dezelfde app: een ander thema volgt meteen. */
if (typeof window !== "undefined") {
  // Een andere indeling (workspace, template, account) kan een ander thema hebben.
  subscribeLayout(() => applyTheme());
  window.addEventListener("storage", (e) => {
    if (e.key === OWN) {
      snap = null;
      applyTheme();
      listeners.forEach((l) => l());
    }
  });
}

// ---------------------------------------------------------------- bestand

/** Een thema als bestand (.omdtheme): gewoon de JSON. */
export function themeFile(t: Theme): string {
  const { builtIn: _b, ...rest } = t;
  void _b;
  return JSON.stringify(rest, null, 2);
}

/** Een bestand lezen: een thema met een nieuw id (een import overschrijft nooit iets). */
export function themeFromFile(text: string): Theme | null {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name : "Imported theme";
    return cleanTheme({ ...o, id: newThemeId(name), name });
  } catch {
    return null;
  }
}
