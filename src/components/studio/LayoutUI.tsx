"use client";

// De indeling van de studio aanpassen: het View-menu (panelen aan en uit,
// spoorkoppen rechts), de aanpas-stand (panelen slepen of verzetten, templates,
// accentkleur, exporteren en importeren) en hetzelfde in Preferences.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { StudioDict } from "@/i18n/studio";
import {
  ACCENTS, cleanLayout, defaultLayout, exportLayout, hidden, importLayout, layoutNow, LAYOUT_TEMPLATES, movePanel,
  setLayout, subscribeLayout, togglePanel, type Accent, type Layout, type LayoutTemplate, type PanelId,
  TRACK_PARTS, type TrackPart,
} from "@/lib/layout";

/** Knoppen die in de spoorkop een teken zijn, staan hier ook zo; de rest met hun naam. */
const PART_ICON: Partial<Record<TrackPart, string>> = { rec: "●", monitor: "I", solo: "S", mute: "M", phase: "Ø", lanes: "▸" };
import { announceMenu, onOtherMenu } from "@/lib/menus";

const SERVER = defaultLayout();
export function useLayout(): Layout {
  return useSyncExternalStore(subscribeLayout, layoutNow, () => SERVER);
}

const ACCENT_SWATCH: Record<Accent, string> = { neutral: "#d6d6da", blue: "#3d6fd1", green: "#4fcf7f", orange: "#f08a3c", purple: "#9273e6" };

function panelName(p: PanelId, s: StudioDict) {
  return p === "tracks" ? s.layTracks : p === "inspector" ? s.layInspector : s.layPanel;
}

/** Het View-menu in de kopbalk. */
export function ViewMenu({ s, onCustomize, hk }: { s: StudioDict; onCustomize(): void; hk: (cmd: "inspector" | "toggleTracks" | "togglePanel" | "customizeLayout") => { label: string; props: Record<string, unknown> } }) {
  const l = useLayout();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => onOtherMenu("view", () => setOpen(false)), []);
  useEffect(() => {
    if (!open) return;
    announceMenu("view");
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [open]);
  const shown = (p: PanelId) => l.left.includes(p) || l.right.includes(p);
  const item = (p: PanelId, cmd: "inspector" | "toggleTracks" | "togglePanel") => {
    const h = hk(cmd);
    return (
      <button {...h.props} onClick={() => setLayout(togglePanel(l, p))}>
        <span className="chk">{shown(p) ? "✓" : ""}</span>
        {panelName(p, s)}
        <kbd>{h.label}</kbd>
      </button>
    );
  };
  const cz = hk("customizeLayout");
  return (
    <span className="mw" ref={ref}>
      <button className={`m ${open ? "on" : ""}`} onClick={() => setOpen((v) => !v)}>{s.viewMenu}</button>
      {open && (
        <span className="drop viewdrop" onClick={() => setOpen(false)}>
          {item("tracks", "toggleTracks")}
          {item("inspector", "inspector")}
          {item("panel", "togglePanel")}
          <hr />
          <button onClick={() => setLayout({ ...l, headers: l.headers === "right" ? "left" : "right" })}>
            <span className="chk">{l.headers === "right" ? "✓" : ""}</span>
            {s.layHeadersRight}
          </button>
          <button onClick={() => setLayout({ ...l, parts: { ...l.parts, inserts: !l.parts.inserts } })}>
            <span className="chk">{l.parts.inserts ? "✓" : ""}</span>
            {s.layTrackInserts}
          </button>
          <button onClick={onCustomize}>
            <span className="chk" />
            {s.layTrackParts}…
          </button>
          <hr />
          <button {...cz.props} onClick={onCustomize}>
            <span className="chk" />
            {s.layCustomize}
            <kbd>{cz.label}</kbd>
          </button>
        </span>
      )}
    </span>
  );
}

/** Templates, spoorkoppen, accentkleur, bestand: gedeeld door de aanpas-balk en Preferences. */
function LayoutControls({ s, l }: { s: StudioDict; l: Layout }) {
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <label className="lc">
        <span>{s.layTemplate}</span>
        <select
          value=""
          onChange={(e) => {
            const t = e.target.value as LayoutTemplate;
            if (t) setLayout({ ...l, ...LAYOUT_TEMPLATES[t].parts });
          }}
        >
          <option value="">{s.layPick}</option>
          {(Object.keys(LAYOUT_TEMPLATES) as LayoutTemplate[]).map((t) => (
            <option key={t} value={t}>{LAYOUT_TEMPLATES[t].name}</option>
          ))}
        </select>
      </label>
      <span className="lc">
        <span>{s.layHeaders}</span>
        <span className="seg">
          <button className={`b ${l.headers === "left" ? "on" : ""}`} onClick={() => setLayout({ ...l, headers: "left" })}>{s.layLeft}</button>
          <button className={`b ${l.headers === "right" ? "on" : ""}`} onClick={() => setLayout({ ...l, headers: "right" })}>{s.layRight}</button>
        </span>
      </span>
      <span className="lc">
        <span>{s.layAccent}</span>
        <span className="acc">
          {ACCENTS.map((a) => (
            <button key={a} className={l.accent === a ? "on" : ""} style={{ background: ACCENT_SWATCH[a] }} title={s.accentNames[a]} onClick={() => setLayout({ ...l, accent: a })} />
          ))}
        </span>
      </span>
      <span className="lc parts">
        <span>{s.layTrackParts}</span>
        {TRACK_PARTS.map((k) => (
          <button key={k} className={`b ${l.parts[k] ? "on" : ""}`} title={s.partNames[k]} onClick={() => setLayout({ ...l, parts: { ...l.parts, [k]: !l.parts[k] } })}>
            {PART_ICON[k] ?? s.partNames[k]}
          </button>
        ))}
      </span>
      <span className="lc files">
        <button
          className="b dark"
          onClick={() => {
            const url = URL.createObjectURL(exportLayout(l));
            const a = document.createElement("a");
            a.href = url;
            a.download = "ohmydaw-layout.json";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >{s.layExport}</button>
        <button className="b dark" onClick={() => file.current?.click()}>{s.layImport}</button>
        <button className="b dark" onClick={() => setLayout({ ...cleanLayout(null), accent: l.accent })}>{s.layReset}</button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            importLayout(f).then((x) => { setErr(null); setLayout(x); }).catch(() => setErr(s.layImportBad));
          }}
        />
        {err && <small className="err">{err}</small>}
      </span>
    </>
  );
}

/** De balk bovenin in de aanpas-stand. */
export function LayoutBar({ s, onDone, account }: { s: StudioDict; onDone(): void; account: boolean }) {
  const l = useLayout();
  const off = hidden(l);
  return (
    <div className="laybar">
      <b>{s.layCustomize}</b>
      <LayoutControls s={s} l={l} />
      {off.length > 0 && (
        <span className="lc">
          <span>{s.layHidden}</span>
          {off.map((p) => (
            <button key={p} className="b dark" onClick={() => setLayout(togglePanel(l, p))}>+ {panelName(p, s)}</button>
          ))}
        </span>
      )}
      <small className="sync">{account ? s.laySynced : s.layLocal}</small>
      <button className="b on done" onClick={onDone}>{s.layDone}</button>
    </div>
  );
}

/**
 * Over een paneel in de aanpas-stand: zijn naam, verzetten en verbergen, en
 * slepen (laat los aan de linker- of rechterkant van de studio).
 */
export function PanelOverlay({ p, s }: { p: PanelId; s: StudioDict }) {
  const l = useLayout();
  const side = l.left.includes(p) ? "left" : "right";
  const list = side === "left" ? l.left : l.right;
  const i = list.indexOf(p);
  return (
    <div
      className="layov"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/ohmydaw-panel", p);
        e.dataTransfer.effectAllowed = "move";
      }}
    >
      <span className="grip">⠿</span>
      <b>{panelName(p, s)}</b>
      <span className="row">
        <button className="b dark" title={s.layMoveLeft} onClick={() => setLayout(side === "left" ? movePanel(l, p, "left", Math.max(0, i - 1)) : i === 0 ? movePanel(l, p, "left") : movePanel(l, p, "right", i - 1))}>←</button>
        <button className="b dark" title={s.layMoveRight} onClick={() => setLayout(side === "right" ? movePanel(l, p, "right", i + 1) : i === list.length - 1 ? movePanel(l, p, "right", 0) : movePanel(l, p, "left", i + 1))}>→</button>
        <button className="b dark" title={s.layHide} onClick={() => setLayout(movePanel(l, p, null))}>×</button>
      </span>
    </div>
  );
}

/** Een plek om een gesleept paneel los te laten: buiten aan een kant, of binnen naast de tijdlijn. */
export function DropZone({ side, inner = false, s }: { side: "left" | "right"; inner?: boolean; s: StudioDict }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`layzone ${side} ${inner ? "inner" : ""} ${over ? "over" : ""}`}
      style={{ order: side === "left" ? (inner ? 49 : -1) : inner ? 51 : 999 }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("text/ohmydaw-panel")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const p = e.dataTransfer.getData("text/ohmydaw-panel") as PanelId;
        if (!p) return;
        e.preventDefault();
        const l = layoutNow();
        // Buiten links is plek 0, binnen links het eind; binnen rechts plek 0, buiten rechts het eind.
        const outer = !inner;
        setLayout(movePanel(l, p, side, side === "left" ? (outer ? 0 : undefined) : outer ? undefined : 0));
      }}
    >
      <span>{side === "left" ? s.layDropLeft : s.layDropRight}</span>
    </div>
  );
}

/** Een paneel oppakken aan zijn kop: zet de plekken om los te laten aan. */
export function panelDragProps(p: PanelId, onDragging: (on: boolean) => void) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent<HTMLElement>) => {
      // Knoppen in de kop slepen niets mee.
      if ((e.target as Element).closest?.("button, input, select")) {
        e.preventDefault();
        return;
      }
      e.dataTransfer.setData("text/ohmydaw-panel", p);
      e.dataTransfer.effectAllowed = "move";
      // Na deze tekening pas de plekken tonen, anders breekt de browser het slepen af.
      requestAnimationFrame(() => onDragging(true));
    },
    onDragEnd: () => onDragging(false),
  };
}

/** Preferences > Layout. */
export function LayoutPrefs({ s, onCustomize }: { s: StudioDict; onCustomize?: () => void }) {
  const l = useLayout();
  return (
    <section className="nerds layprefs">
      <h3>{s.layTitle}</h3>
      <div className="lcs">
        <LayoutControls s={s} l={l} />
      </div>
      {onCustomize && <button className="b" onClick={onCustomize}>{s.layCustomize}…</button>}
    </section>
  );
}

/**
 * Een smalle rand waar een verborgen paneel zit: klik en het is terug. Zo raak je
 * een paneel nooit kwijt, ook als je het View-menu niet kent.
 */
export function PanelRail({ side, s }: { side: "left" | "right"; s: StudioDict }) {
  const l = useLayout();
  const home = (p: PanelId) => (LAYOUT_TEMPLATES.default.parts.right.includes(p) ? "right" : "left");
  const off = hidden(l).filter((p) => home(p) === side);
  if (!off.length) return null;
  return (
    <div className={`prail ${side}`} style={{ order: side === "left" ? -1 : 999 }}>
      {off.map((p) => (
        <button key={p} title={s.showPanel(panelName(p, s))} onClick={() => setLayout(togglePanel(l, p))}>
          <span>{p === "tracks" ? s.tracks : p === "inspector" ? s.layInspectorShort : s.layPanelShort}</span>
        </button>
      ))}
    </div>
  );
}
