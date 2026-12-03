// De menu's van een send-vak, gedeeld door het Mix-venster, de inspector en het
// losse Mix-venster (dat stuurt de handelingen naar het hoofdvenster).

import type { MenuItem } from "./ContextMenu";
import type { Send } from "@/lib/sends";
import { SENDS } from "@/i18n/sends";

export type SendOp =
  | { add: string }
  | { aux: "reverb" | "delay" }
  | { set: string; patch: Partial<Omit<Send, "id">> }
  | { remove: string }
  | { auto: string };

/** Een send zoals een strook hem toont. */
export interface SendView {
  id: string;
  to: string;
  name: string;
  color?: string;
  db: number;
  pan: number;
  pre?: boolean;
  off?: boolean;
}

const PANS = [
  { label: "L", value: -1 },
  { label: "<50", value: -0.5 },
  { label: "C", value: 0 },
  { label: "50>", value: 0.5 },
  { label: "R", value: 1 },
];

/** Leeg vak: naar welk spoor (alleen wat mag, geen kringen), of meteen een nieuwe aux. */
export function addSendMenu(targets: { id: string; name: string }[], run: (op: SendOp) => void): MenuItem[] {
  return [
    ...(targets.length ? [{ kind: "title" as const, label: SENDS.sendTo }, ...targets.map((t) => ({ label: t.name, onClick: () => run({ add: t.id }) })), { kind: "sep" as const }] : []),
    { label: SENDS.newAux.reverb, onClick: () => run({ aux: "reverb" }) },
    { label: SENDS.newAux.delay, onClick: () => run({ aux: "delay" }) },
  ];
}

/** Een send: ander doel, pre/post, aan/uit, pan, automation, weg. */
export function sendMenu(x: SendView, targets: { id: string; name: string }[], run: (op: SendOp) => void, withAuto: boolean): MenuItem[] {
  const others = targets.filter((t) => t.id !== x.to);
  return [
    { kind: "title", label: x.name },
    { label: SENDS.pre, checked: !!x.pre, onClick: () => run({ set: x.id, patch: { pre: !x.pre } }) },
    { label: SENDS.off, checked: !!x.off, onClick: () => run({ set: x.id, patch: { off: !x.off } }) },
    { kind: "choice", label: SENDS.pan, options: PANS, value: PANS.find((p) => Math.abs(p.value - x.pan) < 1e-6)?.value ?? null, onPick: (v) => run({ set: x.id, patch: { pan: Number(v) } }) },
    ...(withAuto ? [{ label: SENDS.showAuto, onClick: () => run({ auto: x.id }) }] : []),
    ...(others.length ? [{ kind: "sep" as const }, { kind: "title" as const, label: SENDS.sendTo }, ...others.map((t) => ({ label: t.name, onClick: () => run({ set: x.id, patch: { to: t.id } }) }))] : []),
    { kind: "sep" },
    { label: SENDS.remove, onClick: () => run({ remove: x.id }) },
  ];
}
