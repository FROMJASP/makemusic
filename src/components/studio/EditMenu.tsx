"use client";

// Het Edit-menu in de kopbalk, in Edit en Mix gelijk (5-12-2026: elke handeling in elke weergave). Undo, Redo en
// Undo History, met de sneltoets uit je set. Wat een commando doet staat in `cmdRun` van EditWindow; dit menu roept
// het alleen aan.

import { useEffect, useRef, useState } from "react";
import type { CommandId } from "@/lib/hotkeys";
import { announceMenu, onOtherMenu } from "@/lib/menus";

const ITEMS = ["undo", "redo", "undoHistory"] as const satisfies readonly CommandId[];

export function EditMenu({ title, names, run, hk }: {
  title: string;
  names: Record<(typeof ITEMS)[number], string>;
  run(cmd: CommandId): void;
  hk(cmd: CommandId): { label: string; props: Record<string, unknown> };
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => onOtherMenu("edit", () => setOpen(false)), []);
  useEffect(() => {
    if (!open) return;
    announceMenu("edit");
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [open]);
  return (
    <span className="mw" ref={ref}>
      <button className={`m ${open ? "on" : ""}`} onClick={() => setOpen((v) => !v)}>{title}</button>
      {open && (
        <span className="drop" onClick={() => setOpen(false)}>
          {ITEMS.map((c) => {
            const h = hk(c);
            return (
              <button key={c} {...h.props} onClick={() => run(c)}>
                {names[c]}
                <kbd>{h.label}</kbd>
              </button>
            );
          })}
        </span>
      )}
    </span>
  );
}
