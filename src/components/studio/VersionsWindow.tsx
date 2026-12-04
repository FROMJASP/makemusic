"use client";

// Versies van het project (docs/versions.md): de eerdere versies uit `Session File Backups` onder elkaar, nieuwste
// bovenaan. Kies er een, zie wat erin zit, en zet hem terug (één undo-stap; wat er nu staat wordt eerst een versie).

import { useEffect, useState } from "react";
import { VER } from "@/i18n/versions";
import type { SongData } from "@/lib/song";
import { versionLabel, versionSummary, type ProjectVersion } from "@/lib/versions";
import { useDragWindow } from "./useDragWindow";
import "./edits.css";

export function VersionsWindow({ load, read, onRestore, onClose }: {
  load(): Promise<ProjectVersion[]>;
  read(name: string): Promise<{ title: string; data: SongData }>;
  onRestore(data: SongData, label: string): Promise<void> | void;
  onClose(): void;
}) {
  const win = useDragWindow("versions", 300);
  const [list, setList] = useState<ProjectVersion[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [sum, setSum] = useState<{ name: string; data: SongData | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    void load().then((l) => alive && setList(l)).catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [load]);
  useEffect(() => {
    if (!pick) return;
    let alive = true;
    void read(pick).then((v) => alive && setSum({ name: pick, data: v.data })).catch(() => alive && setSum({ name: pick, data: null }));
    return () => {
      alive = false;
    };
  }, [pick, read]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  const chosen = list?.find((v) => v.name === pick) ?? null;
  const data = sum && sum.name === pick ? sum.data : undefined;
  const info = data ? versionSummary(data) : null;
  return (
    <div className="edwin uh ver" role="dialog" aria-label={VER.title} style={{ ...win.style, width: 300 }}>
      <div className="edwin-h" {...win.handle}>
        <b>{VER.title}</b>
        <button className="x" title={VER.close} onClick={onClose}>×</button>
      </div>
      <div className="uh-list">
        <div className="uh-row now">
          <span className="uh-l">{VER.now}</span>
        </div>
        {(list ?? []).map((v) => (
          <button key={v.name} className={`uh-row ${v.name === pick ? "cur" : ""}`} data-version={v.name} onClick={() => setPick(v.name)} onDoubleClick={() => setPick(v.name)}>
            <span className="uh-l">{versionLabel(v.modified, now)}</span>
            <span className="ver-s num">{Math.max(1, Math.round(v.bytes / 1024))} KB</span>
          </button>
        ))}
      </div>
      <div className="ver-sum">{data === null ? VER.failed : info ? VER.tracks(info.tracks, info.regions) : ""}</div>
      <div className="rm-b">
        <button
          className="b"
          disabled={!chosen || !data || busy}
          onClick={async () => {
            if (!chosen || !data) return;
            setBusy(true);
            try {
              await onRestore(data, versionLabel(chosen.modified, now));
            } finally {
              setBusy(false);
            }
          }}
        >
          {VER.restore}
        </button>
      </div>
    </div>
  );
}
