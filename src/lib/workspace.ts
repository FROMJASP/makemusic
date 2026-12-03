"use client";

// Workspaces (3-12-2026, Jasper: "hoe OhMyDAW eruit ziet los van templates"): hoe de
// studio eruitziet en wat aan staat, los van wat er in een project zit. Een workspace
// is de indeling (panelen, spoorkoppen, gereedschapsbalk), de linialen, het raster,
// Click en Always recording, en de sporen waarmee een nieuw project begint. Wij
// leveren Default en Voice-over; je eigen workspaces bewaar je op deze computer.
// Een template (sporen, routing, plug-ins) is iets anders en hoort bij een project.

import { useSyncExternalStore } from "react";
import { cleanLayout, defaultLayout, layoutNow, setLayout, type Layout } from "./layout";
import { setCapture, type CaptureSettings } from "./captureSettings";

export type RulerId = "bars" | "minsec" | "key" | "chords" | "markers";
export type Rulers = Record<RulerId, boolean>;

export interface WorkspaceStudio {
  rulers: Rulers;
  /** Raster in maten; 0 is uit. */
  grid: number;
  /** Click aan. */
  click: boolean;
  /** Het Click-spoor verborgen. */
  hideClick: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  builtIn?: boolean;
  layout: Omit<Layout, "accent" | "updatedAt">;
  studio: WorkspaceStudio;
  capture: CaptureSettings;
  /** Sporen waarmee een nieuw project begint; leeg is het gewone eerste spoor. */
  starter?: { name: string }[];
}

const ALL_OFF: Rulers = { bars: false, minsec: false, key: false, chords: false, markers: false };

/** Een indeling zonder accentkleur (die is van jou, niet van de workspace). */
function strip(l: Layout): Omit<Layout, "accent" | "updatedAt"> {
  const c: Partial<Layout> = { ...l };
  delete c.accent;
  delete c.updatedAt;
  return c as Omit<Layout, "accent" | "updatedAt">;
}

function base(): Omit<Layout, "accent" | "updatedAt"> {
  return strip(defaultLayout());
}

export const BUILT_IN: Workspace[] = [
  {
    id: "default",
    name: "Default",
    builtIn: true,
    layout: base(),
    studio: { rulers: { ...ALL_OFF, bars: true, minsec: true }, grid: 1, click: true, hideClick: false },
    capture: { seconds: 10 * 60, visible: true },
  },
  {
    id: "voiceover",
    name: "Voice-over",
    builtIn: true,
    layout: { ...base(), timeBottom: false, toolbar: { place: "top", hide: ["grid", "tempo", "tap", "countIn", "loop"] } },
    studio: { rulers: { ...ALL_OFF, minsec: true }, grid: 0, click: false, hideClick: true },
    capture: { seconds: 0, visible: false },
    starter: [{ name: "VO" }],
  },
];

// ---------------------------------------------------------------- bewaren

const ACTIVE = "ohmydaw-workspace";
const OWN = "ohmydaw-workspaces";
const listeners = new Set<() => void>();
let snap: { active: string; own: Workspace[] } | null = null;

function cleanOwn(x: unknown): Workspace[] {
  if (!Array.isArray(x)) return [];
  return x
    .filter((w): w is Workspace => !!w && typeof w === "object" && typeof (w as Workspace).id === "string" && typeof (w as Workspace).name === "string")
    .map((w) => {
      const layout = strip(cleanLayout(w.layout));
      return {
        id: w.id,
        name: w.name.slice(0, 60),
        layout,
        studio: {
          rulers: { ...ALL_OFF, ...(w.studio?.rulers ?? {}) },
          grid: typeof w.studio?.grid === "number" ? w.studio.grid : 1,
          click: w.studio?.click !== false,
          hideClick: w.studio?.hideClick === true,
        },
        capture: { seconds: typeof w.capture?.seconds === "number" ? w.capture.seconds : 600, visible: w.capture?.visible !== false },
        starter: Array.isArray(w.starter) ? w.starter.filter((t) => t && typeof t.name === "string").slice(0, 64) : undefined,
      };
    });
}

function read() {
  if (snap) return snap;
  try {
    snap = { active: localStorage.getItem(ACTIVE) ?? "default", own: cleanOwn(JSON.parse(localStorage.getItem(OWN) ?? "[]")) };
  } catch {
    snap = { active: "default", own: [] };
  }
  return snap;
}

function write(next: { active: string; own: Workspace[] }) {
  snap = next;
  try {
    localStorage.setItem(ACTIVE, next.active);
    localStorage.setItem(OWN, JSON.stringify(next.own));
  } catch {}
  listeners.forEach((l) => l());
}

const SERVER = { active: "default", own: [] as Workspace[] };
export function useWorkspaces() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    read,
    () => SERVER,
  );
}

export function allWorkspaces(): Workspace[] {
  return [...BUILT_IN, ...read().own];
}

/** De workspace die nu geldt (voor de standaard van een nieuw project). */
export function activeWorkspace(): Workspace {
  const id = read().active;
  return allWorkspaces().find((w) => w.id === id) ?? BUILT_IN[0];
}

/**
 * Een workspace kiezen: indeling en Always recording (deze computer) meteen; wat bij
 * het open project hoort (linialen, raster, Click) doet de studio via `studio`.
 */
export function applyWorkspace(w: Workspace, studio?: (s: WorkspaceStudio) => void) {
  setLayout({ ...w.layout, accent: layoutNow().accent, updatedAt: 0 } as Layout);
  setCapture(w.capture);
  studio?.(w.studio);
  write({ ...read(), active: w.id });
}

/** De huidige stand bewaren als eigen workspace. */
export function saveWorkspace(name: string, studio: WorkspaceStudio, capture: CaptureSettings): Workspace {
  const layout = strip(layoutNow());
  const w: Workspace = { id: `own-${Date.now().toString(36)}`, name: name.slice(0, 60), layout, studio, capture };
  write({ active: w.id, own: [...read().own, w] });
  return w;
}

export function deleteWorkspace(id: string) {
  const cur = read();
  write({ active: cur.active === id ? "default" : cur.active, own: cur.own.filter((w) => w.id !== id) });
}
