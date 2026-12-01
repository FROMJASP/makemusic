"use client";

// Rijen die van plek wisselen glijden naar hun nieuwe plek in plaats van te
// springen (FLIP). Elk element met het attribuut `attr` wordt gevolgd op zijn
// waarde; verandert `key` (de volgorde), dan schuift elk element dat verplaatst
// is vanaf zijn oude plek terug naar nul. `skip` beweegt niet mee (dat volgt de muis).

import { useLayoutEffect, useRef } from "react";

export function useFlip(root: React.RefObject<HTMLElement | null>, attr: string, key: string, skip: string | null = null, axis: "y" | "x" = "y") {
  const last = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const now = new Map<string, number>();
    const nodes = el.querySelectorAll<HTMLElement>(`[${attr}]`);
    nodes.forEach((n) => now.set(n.getAttribute(attr)!, axis === "x" ? n.offsetLeft : n.offsetTop));
    if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      nodes.forEach((n) => {
        const id = n.getAttribute(attr)!;
        const before = last.current.get(id);
        const after = now.get(id)!;
        if (before === undefined || id === skip || Math.abs(before - after) < 1) return;
        n.animate([{ transform: `translate${axis === "x" ? "X" : "Y"}(${before - after}px)` }, { transform: "none" }], {
          duration: 180,
          easing: "cubic-bezier(.2,.8,.2,1)",
        });
      });
    }
    last.current = now;
    // Alleen bij een andere volgorde; `skip` hoort bij dezelfde wissel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
