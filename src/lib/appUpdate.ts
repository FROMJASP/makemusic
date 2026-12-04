// Bijwerken vanaf het foutscherm (bugjacht 4-12-2026): een kapotte versie moet zichzelf kunnen
// vervangen. In 0.130.0 liep elk scherm in de Mac-app vast en zat de updater (UpdateCheck) in een
// scherm dat niet meer laadde. Dit bestand hangt nergens van af behalve de updater zelf (dynamische
// imports), zodat het ook werkt als de rest van de studio niet laadt.

export type UpdateStatus =
  | { at: "checking" }
  | { at: "none" }
  | { at: "downloading"; version: string; pct: number | null }
  | { at: "restarting"; version: string }
  | { at: "failed"; message: string };

/** In de desktop-app (alleen daar is er een updater). */
export function canUpdate(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Zoeken, downloaden, installeren en opnieuw starten; één keer opnieuw bij een fout. */
export async function updateNow(onStatus: (s: UpdateStatus) => void): Promise<void> {
  try {
    onStatus({ at: "checking" });
    const { check } = await import("@tauri-apps/plugin-updater");
    let update = await check();
    if (!update) {
      onStatus({ at: "none" });
      return;
    }
    for (let attempt = 0; ; attempt++) {
      try {
        let total = 0;
        let got = 0;
        const version = update.version;
        onStatus({ at: "downloading", version, pct: null });
        await update.downloadAndInstall((e) => {
          if (e.event === "Started") total = e.data.contentLength ?? 0;
          if (e.event === "Progress") {
            got += e.data.chunkLength;
            onStatus({ at: "downloading", version, pct: total ? Math.min(100, Math.round((got / total) * 100)) : null });
          }
        });
        onStatus({ at: "restarting", version });
        const { relaunch } = await import("@tauri-apps/plugin-process");
        await relaunch();
        return;
      } catch (e) {
        if (attempt > 0) throw e;
        update = (await check().catch(() => null)) ?? update;
      }
    }
  } catch (e) {
    onStatus({ at: "failed", message: e instanceof Error ? e.message : String(e) });
  }
}
