"use client";

// Een gedeelde workspace toepassen, proberen en terugzetten (docs/workspace-share.md). Alles lokaal: de server geeft
// alleen tekst, die opnieuw door `cleanSharedPayload` gaat voor er iets mee gebeurt. Try onthoudt eerst je eigen stand
// (indeling, Always recording, sneltoetsen, muis, welke workspace actief is, en linialen/raster/Click van het project)
// in localStorage, zodat Revert ook na herladen alles terugzet.

import { useSyncExternalStore } from "react";
import { layoutNow, setLayout, type Layout } from "./layout";
import { captureNow, setCapture, type CaptureSettings } from "./captureSettings";
import { mouseMods, setMouseMods, type MouseMods } from "./mouseMods";
import { activeWorkspace, activeWorkspaceId, addOwnWorkspace, setActiveWorkspaceId, type WorkspaceStudio } from "./workspace";
import { strip } from "./workspaceClean";
import { cleanSharedPayload, type SharedPayload } from "./workspaceShare";
import { addHotkeySet, hotkeysNow, restoreHotkeys, type HotkeyStore } from "@/components/studio/Hotkeys";
import { studioHost } from "./sharedOpen";

export { openSharedWorkspaces, setStudioHost } from "./sharedOpen";

// ---------------------------------------------------------------- wat je deelt

/** De stand van nu als gedeelde workspace (schoongemaakt, dus precies wat de server ook zou bewaren). */
export function currentPayload(opts: { keys: boolean; mouse: boolean }): SharedPayload | null {
  const ws = activeWorkspace();
  const hk = hotkeysNow();
  const set = hk.sets.find((s) => s.id === hk.active) ?? hk.sets[0];
  return cleanSharedPayload({
    workspace: { layout: strip(layoutNow()), studio: studioHost()?.now() ?? ws.studio, capture: captureNow(), starter: ws.starter, loudness: ws.loudness },
    ...(opts.keys && set ? { keys: { template: set.template, bindings: set.bindings } } : {}),
    ...(opts.mouse ? { mouse: mouseMods() } : {}),
  });
}

// ---------------------------------------------------------------- toepassen

function apply(p: SharedPayload, id: string, name: string) {
  setLayout({ ...p.workspace.layout, accent: layoutNow().accent, updatedAt: 0 } as Layout);
  setCapture(p.workspace.capture);
  studioHost()?.apply(p.workspace.studio);
  if (p.keys) addHotkeySet({ id: `shared-${id.slice(0, 8)}`, name: name.slice(0, 40), template: p.keys.template, bindings: p.keys.bindings });
  if (p.mouse) setMouseMods(p.mouse);
}

// ---------------------------------------------------------------- proberen

const KEY = "ohmydaw-ws-try";
interface Trying {
  id: string;
  name: string;
  before: { layout: Layout; capture: CaptureSettings; keys: HotkeyStore; mouse: MouseMods; active: string; studio: WorkspaceStudio | null };
  payload: SharedPayload;
}
const listeners = new Set<() => void>();
let cache: Trying | null | undefined;
function readTry(): Trying | null {
  if (cache !== undefined) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "null") as Trying | null;
  } catch {
    cache = null;
  }
  return cache;
}
function writeTry(t: Trying | null) {
  cache = t;
  try {
    if (t) localStorage.setItem(KEY, JSON.stringify(t));
    else localStorage.removeItem(KEY);
  } catch {}
  listeners.forEach((l) => l());
}

/** Wat er nu geprobeerd wordt (voor de balk met Keep en Revert). */
export function useTrying(): { id: string; name: string } | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    readTry,
    () => null,
  );
}

/** Proberen: eerst je eigen stand onthouden (alleen de eerste keer: een tweede Try zet later toch alles terug). */
export function tryShared(id: string, name: string, raw: unknown): boolean {
  const p = cleanSharedPayload(raw);
  if (!p) return false;
  const before = readTry()?.before ?? { layout: layoutNow(), capture: captureNow(), keys: hotkeysNow(), mouse: mouseMods(), active: activeWorkspaceId(), studio: studioHost()?.now() ?? null };
  writeTry({ id, name, before, payload: p });
  apply(p, id, name);
  return true;
}

/** Alles terug zoals voor Try. */
export function revertTry(): void {
  const t = readTry();
  if (!t) return;
  setLayout(t.before.layout);
  setCapture(t.before.capture);
  restoreHotkeys(t.before.keys);
  setMouseMods(t.before.mouse);
  if (t.before.studio) studioHost()?.apply(t.before.studio);
  setActiveWorkspaceId(t.before.active);
  writeTry(null);
}

/** Houden: bewaren als eigen workspace en actief zetten. */
export function keepTry(): void {
  const t = readTry();
  if (!t) return;
  const own = addOwnWorkspace({ name: t.name, ...t.payload.workspace });
  setActiveWorkspaceId(own.id);
  writeTry(null);
}

/** Meteen bewaren als eigen workspace en gebruiken (zonder proberen). */
export function saveShared(id: string, name: string, raw: unknown): boolean {
  const p = cleanSharedPayload(raw);
  if (!p) return false;
  if (readTry()) writeTry(null);
  apply(p, id, name);
  const own = addOwnWorkspace({ name, ...p.workspace });
  setActiveWorkspaceId(own.id);
  return true;
}
