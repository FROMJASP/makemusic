"use client";

// Command palette (docs/palette.md): één veld, typen zoekt in alle commando's, Enter voert uit. Zoals de Actions-lijst
// van REAPER. Zoeken en ordenen in src/lib/palette.ts; wat een commando doet zit in `cmdRun` van EditWindow.

import { useEffect, useMemo, useRef, useState } from "react";
import { rankItems, readRecent, remember, writeRecent, type PaletteItem } from "@/lib/palette";

export function CommandPalette({ items, placeholder, onRun, onClose }: { items: PaletteItem[]; placeholder: string; onRun: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [recent] = useState(readRecent);
  const list = useMemo(() => rankItems(q, items, recent), [q, items, recent]);
  const listRef = useRef<HTMLDivElement>(null);
  const pick = Math.min(at, Math.max(0, list.length - 1));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${pick}"]`)?.scrollIntoView({ block: "nearest" });
  }, [pick]);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    writeRecent(remember(recent, item.id));
    onClose();
    // Eerst dicht, dan uitvoeren: een commando dat zelf een venster opent of de focus wil, krijgt die dan.
    setTimeout(() => onRun(item.id), 0);
  };

  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = list.length;
      if (n) setAt((pick + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(list[pick]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className="cpal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cpal" role="dialog">
        <input
          className="cpal-q"
          autoFocus
          data-noemoji
          spellCheck={false}
          value={q}
          placeholder={placeholder}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKey}
        />
        <div className="cpal-list" ref={listRef}>
          {list.map((x, i) => (
            <button key={x.id} data-i={i} data-cmd-id={x.id} className={`cpal-row${i === pick ? " on" : ""}`} onMouseMove={() => i !== pick && setAt(i)} onClick={() => run(x)}>
              <span className="cpal-name">{x.name}</span>
              <span className="cpal-group">{x.group}</span>
              <kbd>{x.keys}</kbd>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
