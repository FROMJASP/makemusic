"use client";

// Het gekoppelde rack van plug-ins van anderen (docs/rack.md): zolang het rack een spoor toont,
// staan de vensters van zijn plug-ins open in de host, naast of onder elkaar vast. Een ander spoor
// of het rack dicht: de vensters van daarvoor gaan dicht (hun toestand gaat het project in).

import { useEffect, useRef } from "react";
import { engine } from "./engine";

export function usePluginRack(on: boolean, list: { id: string; title: string }[], vertical: boolean, closed: (id: string) => void) {
  const shown = useRef<string[]>([]);
  const closedRef = useRef(closed);
  useEffect(() => {
    closedRef.current = closed;
  });
  const key = on ? `${vertical ? "v" : "h"}|${list.map((x) => `${x.id}\u0001${x.title}`).join("\u0002")}` : "";
  useEffect(() => {
    const ids = on ? list.map((x) => x.id) : [];
    for (const id of shown.current) {
      if (ids.includes(id)) continue;
      void engine.pluginEditor(id, false, "").catch(() => {});
      closedRef.current(id);
    }
    shown.current = ids;
    // Altijd sturen, ook leeg: dan laat de host het vorige rack los.
    void engine.pluginRack(on ? list.map((x) => [x.id, x.title] as [string, string]) : [], vertical).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // Weg (venster dicht, ander project): de vensters ook dicht.
  useEffect(
    () => () => {
      for (const id of shown.current) void engine.pluginEditor(id, false, "").catch(() => {});
      if (shown.current.length) void engine.pluginRack([], false).catch(() => {});
      shown.current = [];
    },
    [],
  );
}
