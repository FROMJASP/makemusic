"use client";

// Het Edit-venster als plek waar scripts draaien (docs/scripting.md): meldt `run` aan bij scripting.ts en luistert naar
// de toetsen van scripts (niet in een tekstveld, en nooit een toets die een commando al heeft).

import { useEffect, useLayoutEffect, useRef } from "react";
import { comboOf } from "@/lib/hotkeys";
import { setScriptHost, userScripts, type UserScript } from "@/lib/scripting";
import { useHotkeys } from "./Hotkeys";

export function ScriptHost({ run }: { run(s: UserScript): void }) {
  const hot = useHotkeys();
  const ref = useRef(run);
  const hotRef = useRef(hot);
  // De nieuwste `run` en sneltoetsen, na elke render (niet tijdens: dat mag React niet).
  useLayoutEffect(() => {
    ref.current = run;
    hotRef.current = hot;
  });
  useEffect(() => {
    setScriptHost((s) => ref.current(s));
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      const combo = comboOf(e, hotRef.current.mac);
      if (!combo || hotRef.current.commandFor(combo) || hotRef.current.listening) return;
      const sc = userScripts().find((x) => x.key === combo);
      if (!sc) return;
      e.preventDefault();
      ref.current(sc);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      setScriptHost(null);
    };
  }, []);
  return null;
}
