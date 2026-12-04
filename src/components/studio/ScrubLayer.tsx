"use client";

// Scrubben (stap 9d van docs/regions-ux.md): slepen met de scrub-toetsen (standaard Cmd+Shift, instelbaar in het
// sneltoetsenvenster) in de sporen of op een liniaal laat horen wat onder de muis ligt. De motor speelt steeds een kort
// stukje (scrub.ts); EditWindow geeft hoe (`onStart`, `onAt`, `onEnd`).

import { useEffect, useRef } from "react";
import { mouseIs } from "@/lib/mouseMods";
import { shouldPlay, snippetSeconds } from "@/lib/scrub";

export function ScrubLayer({ barW, enabled, onStart, onAt, onEnd }: {
  barW: number;
  enabled: boolean;
  /** Klaarzetten rond maat `bar`; false als scrubben hier niet kan (dan een melding). */
  onStart(bar: number): Promise<boolean>;
  /** Een stukje vanaf maat `bar`, `seconds` lang. */
  onAt(bar: number, seconds: number): void;
  onEnd(): void;
}) {
  const live = useRef({ barW, enabled, onStart, onAt, onEnd });
  useEffect(() => {
    live.current = { barW, enabled, onStart, onAt, onEnd };
  });
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const L = live.current;
      if (!L.enabled || e.button !== 0 || !mouseIs(e, "scrub", ["razor", "scrub", "slip", "stretch"])) return;
      const tl = (e.target as HTMLElement | null)?.closest<HTMLElement>(".tl");
      if (!tl || !tl.closest(".lane, .ruler, .rulers")) return;
      e.preventDefault();
      e.stopPropagation();
      const barAt = (x: number) => Math.max(0, (x - tl.getBoundingClientRect().left) / live.current.barW);
      let ready = false;
      let lastMs = 0;
      let lastBar: number | null = null;
      let pending: number | null = barAt(e.clientX);
      const play = (bar: number) => {
        const now = performance.now();
        if (!ready) return void (pending = bar);
        if (!shouldPlay(lastMs, now, lastBar, bar)) return;
        live.current.onAt(bar, snippetSeconds(lastBar === null ? NaN : now - lastMs));
        lastMs = now;
        lastBar = bar;
      };
      void live.current.onStart(pending).then((ok) => {
        ready = ok;
        if (ok && pending !== null) play(pending);
      });
      const move = (ev: PointerEvent) => play(barAt(ev.clientX));
      const up = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        if (ready) live.current.onEnd();
        ready = false;
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, []);
  return null;
}
