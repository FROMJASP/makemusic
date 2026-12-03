// Het menu van de automation-modus (Read, Touch, Latch, Write), gedeeld door de
// spoorkop, de automationbaan, het Mix-venster en het losse Mix-venster.

import type { MenuItem } from "./ContextMenu";
import { AUTO_MODES, type AutoMode } from "@/lib/automation";

export const AUTO_MODE_LABEL: Record<AutoMode, string> = { read: "Read", touch: "Touch", latch: "Latch", write: "Write" };

/** Eén regel met de vier standen, zoals de andere keuzes in de menu's. */
export function autoModeItem(cur: AutoMode, pick: (m: AutoMode) => void): MenuItem {
  return { kind: "choice", label: "Automation", options: AUTO_MODES.map((m) => ({ label: AUTO_MODE_LABEL[m], value: m })), value: cur, onPick: (v) => pick(v as AutoMode) };
}
