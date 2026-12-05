// Gedeelde workspaces openen en het Edit-venster aanmelden, zonder iets te importeren (docs/workspace-share.md). Het
// View-menu en het Customize-venster gebruiken dit; het zware deel (sharedTry.ts, SharedWorkspaces.tsx) laadt pas in
// de host. Zo blijft LayoutUI licht (verify:theory laadt het via RegionClip).

import type { WorkspaceStudio } from "./workspaceClean";

/** Het Edit-venster meldt zich hier (via het View-menu): zo kan een workspace ook linialen, raster en Click zetten. */
export type StudioHost = { apply(s: WorkspaceStudio): void; now(): WorkspaceStudio };
let host: StudioHost | null = null;
export function setStudioHost(h: StudioHost | null): void {
  host = h;
}
export function studioHost(): StudioHost | null {
  return host;
}

/** Het venster openen, vanuit elk menu (View, het Customize-venster). */
export function openSharedWorkspaces(mode: "browse" | "share" | "mine" = "browse"): void {
  window.dispatchEvent(new CustomEvent("studio:shared-ws", { detail: mode }));
}
