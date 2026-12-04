// Voor de headless tests (tests/e2e/commands.mjs): met localStorage "ohmydaw-test" = "1" kan een test
// elke handeling uitvoeren, ook wat er later bijkomt: de menu-items (appMenu) en elk commando van de
// sneltoetsen (via dezelfde weg als MIDI-bediening). Zonder die vlag gebeurt hier niets.

import { COMMANDS } from "@/lib/hotkeys";
import { menuIds, runCommand } from "@/lib/appMenu";
import { controlHost } from "@/lib/controlHost";

export function installTestHook(): void {
  if (typeof window === "undefined") return;
  try {
    if (localStorage.getItem("ohmydaw-test") !== "1") return;
  } catch {
    return;
  }
  (window as unknown as { __ohmydawTest?: unknown }).__ohmydawTest = {
    commands: () => COMMANDS.map((c) => c.id),
    menuIds,
    menu: (id: string) => runCommand(id),
    cmd: (id: string) => {
      const h = controlHost();
      if (!h) return false;
      h.act({ kind: "cmd", cmd: id });
      return true;
    },
  };
}
