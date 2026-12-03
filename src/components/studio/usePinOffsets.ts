"use client";

// Vastgezette sporen blijven staan (position: sticky); elk na de vorige. Na elke
// render meten we de maat van de vastgezette elementen en zetten we `--pin-at` op de
// opgetelde maat ervoor (trackPin.ts, edits.css). Bij een paar vastgezette sporen is
// dat niets; zonder vastgezette doet het niets.

import { useLayoutEffect } from "react";

export function usePinOffsets(root: React.RefObject<HTMLElement | null>, selector: string, axis: "x" | "y", extra?: { selector: string; prop: string }) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (extra) {
      const x = el.querySelector<HTMLElement>(extra.selector);
      const v = `${x ? (axis === "y" ? x.offsetHeight : x.offsetWidth) : 0}px`;
      if (el.style.getPropertyValue(extra.prop) !== v) el.style.setProperty(extra.prop, v);
    }
    // Per groep (bijvoorbeeld koppen en banen staand) apart tellen.
    for (const group of selector.split("|")) {
      let at = 0;
      const list = [...el.querySelectorAll<HTMLElement>(group)];
      list.forEach((p, i) => {
        const v = `${at}px`;
        if (p.style.getPropertyValue("--pin-at") !== v) p.style.setProperty("--pin-at", v);
        p.classList.toggle("pinlast", i === list.length - 1);
        at += axis === "y" ? p.offsetHeight : p.offsetWidth;
      });
    }
  });
}
