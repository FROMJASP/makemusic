"use client";

// Clips: alle opnames en geïmporteerde bestanden van dit project in één lijst, zoals
// de Clips-lijst van Pro Tools (Jasper, 3-12-2026). Nieuwste bovenaan; wat nergens op
// de tijdlijn ligt is gedimd, wat niet op deze computer staat is rood. Klik kiest,
// spatie of het knopje luistert voor, slepen naar een spoor (of dubbelklik, Enter)
// legt hem op de tijdlijn.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Take } from "@/db/schema";
import type { StudioDict } from "@/i18n/studio";
import { playTake, type CompTransport } from "@/lib/comp";
import { takeSeconds } from "@/lib/regions";
import type { MenuItem } from "./ContextMenu";

/** Het type bij slepen uit de lijst naar een spoor. */
export const TAKE_DRAG = "application/x-ohmydaw-take";

export interface ClipRow {
  take: Take;
  track: { name: string; color?: string } | null;
  used: boolean;
  missing: boolean;
}

const time = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};

export function ClipsList({ s, rows, onPlace, onRename, openMenu }: { s: StudioDict; rows: ClipRow[]; onPlace(take: Take): void; onRename(id: string, name: string): void; openMenu(e: React.MouseEvent, items: MenuItem[]): void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [onlyUnused, setOnlyUnused] = useState(false);
  const player = useRef<CompTransport | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => (!onlyUnused || !r.used) && (!needle || r.take.name.toLowerCase().includes(needle) || r.track?.name.toLowerCase().includes(needle)))
      .sort((a, b) => new Date(b.take.createdAt).getTime() - new Date(a.take.createdAt).getTime());
  }, [rows, q, onlyUnused]);

  const stop = () => {
    player.current?.stop();
    player.current = null;
    setPlaying(null);
  };
  useEffect(() => () => player.current?.stop(), []);
  const listen = async (id: string) => {
    if (playing === id) return stop();
    stop();
    setPlaying(id);
    const p = await playTake(id, () => setPlaying((cur) => (cur === id ? null : cur))).catch(() => null);
    if (!p) setPlaying(null);
    player.current = p;
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    const i = shown.findIndex((r) => r.take.id === sel);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const n = shown[Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (n) setSel(n.take.id);
    } else if (e.key === " " && sel) {
      e.preventDefault();
      e.stopPropagation();
      void listen(sel);
    } else if (e.key === "F2" && sel) {
      e.preventDefault();
      setEditing(sel);
    } else if (e.key === "Enter" && sel) {
      e.preventDefault();
      e.stopPropagation();
      const r = shown[i];
      if (r && !r.missing) onPlace(r.take);
    }
  };

  const unused = rows.filter((r) => !r.used).length;
  return (
    <div className="clipslist" tabIndex={0} ref={listRef} onKeyDown={onKey}>
      <div className="clh">
        <input className="field clq" placeholder={s.clipsSearch} value={q} onChange={(e) => setQ(e.target.value)} />
        {(unused > 0 || onlyUnused) && (
          <button className={`b dark clu ${onlyUnused ? "on" : ""}`} title={s.clipsUnused} onClick={() => setOnlyUnused((v) => !v)}>
            {unused}
          </button>
        )}
      </div>
      {shown.length === 0 && <div className="clempty">{rows.length ? s.clipsNone : s.clipsEmpty}</div>}
      <div className="clrows">
        {shown.map((r) => {
          const id = r.take.id;
          return (
            <div
              key={id}
              className={`clrow ${sel === id ? "on" : ""} ${r.used ? "" : "unused"} ${r.missing ? "missing" : ""}`}
              draggable={!r.missing && editing !== id}
              title={r.missing ? s.clipsMissing : r.used ? undefined : s.clipsUnused}
              onClick={() => {
                setSel(id);
                listRef.current?.focus();
              }}
              onDoubleClick={(e) => {
                // Dubbelklik op de naam hernoemt, elders legt hem op de tijdlijn.
                if ((e.target as Element).closest(".clname")) return setEditing(id);
                if (!r.missing) onPlace(r.take);
              }}
              onContextMenu={(e) => {
                setSel(id);
                openMenu(e, [
                  { kind: "title", label: r.take.name },
                  { label: s.clipsPlace, disabled: r.missing, onClick: () => onPlace(r.take) },
                  { label: s.clipsListen, disabled: r.missing, onClick: () => void listen(id) },
                  { label: s.clipsRename, hint: "F2", onClick: () => setEditing(id) },
                ]);
              }}
              onDragStart={(e) => {
                setSel(id);
                e.dataTransfer.setData(TAKE_DRAG, id);
                e.dataTransfer.effectAllowed = "copy";
              }}
            >
              <button
                className={`clplay ${playing === id ? "on" : ""}`}
                disabled={r.missing}
                onClick={(e) => {
                  e.stopPropagation();
                  setSel(id);
                  void listen(id);
                }}
              >
                {playing === id ? (
                  <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden><rect x="2" y="2" width="6" height="6" fill="currentColor" /></svg>
                ) : (
                  <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden><path d="M2.5 1.5v7l6-3.5z" fill="currentColor" /></svg>
                )}
              </button>
              <span className="cldot" style={{ background: r.track?.color ?? "#777" }} />
              {editing === id ? (
                <input
                  className="clname edit"
                  autoFocus
                  defaultValue={r.take.name}
                  maxLength={120}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    onRename(id, e.target.value);
                    setEditing(null);
                    listRef.current?.focus();
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") {
                      setEditing(null);
                      listRef.current?.focus();
                    }
                  }}
                />
              ) : (
                <span className="clname">{r.take.name}</span>
              )}
              <span className="cltrack">{r.track?.name ?? ""}</span>
              <span className="cllen num">{time(takeSeconds(r.take))}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
