"use client";

// Undo History (zoals Pro Tools en Logic): alle stappen onder elkaar, de huidige
// gemarkeerd, wat je ongedaan maakte gedimd. Klik op een stap en je gaat daarheen,
// vooruit of terug. Een los venster, te slepen aan de kop.

import { useEffect, useRef } from "react";
import { ED } from "@/i18n/edits";
import type { Row } from "@/lib/undoHistory";
import { useDragWindow } from "./useDragWindow";
import "./edits.css";

export function UndoHistory({ rows, onJump, onClose }: {
  rows: Row[];
  /** Naar na stap `i` (0 = zoals geopend). */
  onJump(i: number): void;
  onClose(): void;
}) {
  const win = useDragWindow("undoHistory", 260);
  const list = useRef<HTMLDivElement>(null);
  const at = rows.filter((r) => r.done).length;

  // De huidige stap in beeld houden.
  useEffect(() => {
    list.current?.querySelector(".uh-row.cur")?.scrollIntoView({ block: "nearest" });
  }, [at, rows.length]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  const row = (i: number, label: string, done: boolean) => (
    <button key={i} className={`uh-row ${done ? "" : "undone"} ${i === at ? "cur" : ""}`} onClick={() => onJump(i)}>
      <span className="uh-n num">{i}</span>
      <span className="uh-l">{label}</span>
    </button>
  );
  return (
    <div className="edwin uh" role="dialog" aria-label={ED.history} style={{ ...win.style, width: 260 }}>
      <div className="edwin-h" {...win.handle}>
        <b>{ED.history}</b>
        <button className="x" title={ED.close} onClick={onClose}>×</button>
      </div>
      <div className="uh-list" ref={list}>
        {row(0, ED.historyOpen, true)}
        {rows.map((r, i) => row(i + 1, r.label, r.done))}
      </div>
    </div>
  );
}
