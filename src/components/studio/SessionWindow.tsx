"use client";

// Session View (docs/sessionview.md), zoals Ableton: sporen als kolommen, scènes als rijen. Een klik op een vak start de
// clip op de volgende maat, ▶ start een rij, ■ stopt een spoor. Het rekenwerk staat in src/lib/sessionView.ts; EditWindow
// laat de motor de starts als tijdlijn spelen en legt ze met ● (arrangement record) vast bij Stop.

import { SV } from "@/i18n/sessionView";
import type { Session } from "@/lib/sessionView";
import type { MenuItem } from "./ContextMenu";
import { useDragWindow } from "./useDragWindow";
import "./sessionview.css";

export function SessionWindow({ tracks, session, active, queued, rec, onLaunch, onScene, onStopAll, onBack, onAddScene, onRec, openMenu, onRemove, onClose }: {
  tracks: { id: string; name: string; color: string }[];
  session: Session;
  /** Per spoor de scène die (straks) speelt; null is gestopt; ontbreekt: zijn tijdlijn. */
  active: Record<string, string | null>;
  /** Sporen met een start die nog moet komen. */
  queued: Set<string>;
  rec: boolean;
  onLaunch(track: string, scene: string | null): void;
  onScene(scene: string): void;
  onStopAll(): void;
  onBack(): void;
  onAddScene(): void;
  onRec(): void;
  openMenu(e: React.MouseEvent, items: MenuItem[]): void;
  onRemove(track: string, scene: string): void;
  onClose(): void;
}) {
  const win = useDragWindow("session", 640);
  return (
    <div className="sesswin" role="dialog" aria-label={SV.title} style={win.style}>
      <div className="wt" {...win.handle}>
        <span>{SV.title}</span>
        <button className="b dark" onClick={onClose} aria-label={SV.close}>×</button>
      </div>
      <div className="sessbar">
        <button className={`b ${rec ? "rec on" : "dark"}`} title={SV.recHint} onClick={onRec}>● {SV.rec}</button>
        <button className="b dark" onClick={onStopAll}>{SV.stopAll}</button>
        <button className="b dark" onClick={onBack} title={SV.backHint}>{SV.back}</button>
        <button className="b dark" onClick={onAddScene}>{SV.addScene}</button>
      </div>
      <div className="sessgrid" style={{ gridTemplateColumns: `44px repeat(${tracks.length}, minmax(96px, 1fr))` }}>
        <div />
        {tracks.map((t) => (
          <div key={t.id} className="sesshd" style={{ ["--tc" as string]: t.color }}>{t.name}</div>
        ))}
        {session.scenes.map((sc) => (
          <div key={sc.id} className="sessrow">
            <button className="sessscene" title={SV.sceneHint} onClick={() => onScene(sc.id)}>▶ {sc.name}</button>
            {tracks.map((t) => {
              const c = session.slots[t.id]?.[sc.id];
              const on = active[t.id] === sc.id;
              return (
                <button
                  key={t.id}
                  className={`sessslot ${c ? "full" : ""} ${on ? "on" : ""} ${on && queued.has(t.id) ? "queued" : ""}`}
                  style={{ ["--tc" as string]: t.color }}
                  data-slot={`${t.id}:${sc.id}`}
                  onClick={() => (c ? onLaunch(t.id, sc.id) : onLaunch(t.id, null))}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (c) openMenu(e, [{ kind: "title", label: c.name }, { label: SV.remove, onClick: () => onRemove(t.id, sc.id) }]);
                  }}
                >
                  {c ? <><span className="tri">▶</span>{c.name}</> : null}
                </button>
              );
            })}
          </div>
        ))}
        <div />
        {tracks.map((t) => (
          <button key={t.id} className={`sessstop ${active[t.id] === null ? "on" : ""}`} title={SV.stopHint} onClick={() => onLaunch(t.id, null)}>■</button>
        ))}
      </div>
    </div>
  );
}
