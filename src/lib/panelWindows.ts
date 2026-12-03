// Een paneel in een eigen venster (docs/vensters.md, 4-12-2026; Jasper: "een scherm die je of ergens
// naast kan zetten zoals inspector of als aparte scherm(en), dat zou voor alle schermen moeten werken").
// Algemeen: elk paneel uit PANELS (inspector, tracks, het zijpaneel, de Files-browser, en wat er nog
// bijkomt) kan los. Een paneelvenster is een extra venster met label `panel-<id>` (winLink.ts) dat het
// gewone Edit-venster draait met alleen dat paneel; zolang het open is, laat het hoofdvenster dat
// paneel weg. Sluiten zet het terug op zijn plek. Een nieuw paneel hoeft niets te doen: een element
// met `data-panel="<id>"` en een kop `.ph` krijgt het menu vanzelf.

import { PANELS, type Layout, type PanelId } from "./layout";

const PREFIX = "panel-";

/** Het paneel van een paneelvenster (`panel-inspector`), anders null. */
export function soloPanelOf(win: string | null | undefined): PanelId | null {
  if (!win?.startsWith(PREFIX)) return null;
  const p = win.slice(PREFIX.length);
  return (PANELS as readonly string[]).includes(p) ? (p as PanelId) : null;
}

export const panelLabel = (p: PanelId) => `${PREFIX}${p}`;

/** Welke panelen nu in een eigen venster staan, uit de labels van de open vensters. */
export function awayPanels(labels: readonly string[]): PanelId[] {
  return labels.map(soloPanelOf).filter((p): p is PanelId => !!p);
}

/**
 * De indeling van een paneelvenster: alleen zijn paneel. (Het hoofdvenster houdt zijn indeling en
 * verbergt een los paneel alleen met CSS, zodat het bij terugkomen op zijn plek staat en niets
 * van de indeling verloren gaat.)
 */
export function panelLayout(l: Layout, solo: PanelId): Layout {
  return { ...l, left: [solo], right: [] };
}

/** Het paneel van de kop waarop geklikt werd (`[data-panel] > .ph`, of `.dtab` van het zijpaneel), of null. */
export function panelOfHeader(target: EventTarget | null): PanelId | null {
  const el = target instanceof Element ? target.closest(".ph, .dtab") : null;
  const p = el?.parentElement?.closest("[data-panel]")?.getAttribute("data-panel");
  return p && (PANELS as readonly string[]).includes(p) ? (p as PanelId) : null;
}

/** De opmaak: een paneelvenster toont alleen zijn paneel over de hele breedte; het hoofdvenster verbergt wat los staat. */
export function panelCss(solo: PanelId | null, away: readonly PanelId[]): string {
  if (solo)
    return `.studio.solo-panel .tools, .studio.solo-panel .main > :not([data-panel]), .studio.solo-panel .lpanel .hidep, .studio.solo-panel .lpanel .pres { display: none !important; }
.studio.solo-panel .appbar > :not(.winbtns) { display: none !important; }
.studio.solo-panel .appbar { min-height: 28px; justify-content: flex-end; }
.studio.solo-panel .main > [data-panel] { flex: 1 1 auto !important; width: auto !important; max-width: none !important; min-width: 0 !important; order: 0 !important; }`;
  return away.map((p) => `.studio .main > [data-panel="${p}"] { display: none !important; }`).join("\n");
}
