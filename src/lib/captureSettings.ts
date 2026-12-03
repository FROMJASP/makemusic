// Altijd meeopnemen: hoeveel minuten terug en of de strook in beeld is. Hoort bij
// deze computer (hoeveel schijf je eraan kwijt wilt), niet bij het project.

import { useSyncExternalStore } from "react";

export interface CaptureSettings {
  /** Seconden terug; 0 is uit. */
  seconds: number;
  /** De strook onder het Edit-venster tonen. */
  visible: boolean;
}

export const CAPTURE_CHOICES = [0, 5 * 60, 10 * 60, 30 * 60, 60 * 60] as const;
const KEY = "ohmydaw-capture";
const DEFAULT: CaptureSettings = { seconds: 10 * 60, visible: true };

let current: CaptureSettings | null = null;
const listeners = new Set<() => void>();

function read(): CaptureSettings {
  if (current) return current;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<CaptureSettings> | null;
    current = {
      seconds: (CAPTURE_CHOICES as readonly number[]).includes(raw?.seconds as number) ? (raw!.seconds as number) : DEFAULT.seconds,
      visible: typeof raw?.visible === "boolean" ? raw.visible : DEFAULT.visible,
    };
  } catch {
    current = { ...DEFAULT };
  }
  return current;
}

/** De instelling van nu (buiten React). */
export function captureNow(): CaptureSettings {
  return { ...read() };
}

export function setCapture(next: Partial<CaptureSettings>) {
  current = { ...read(), ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Geen opslag (privévenster): dan alleen voor nu.
  }
  listeners.forEach((l) => l());
}

export function useCaptureSettings(): CaptureSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    read,
    () => DEFAULT,
  );
}
