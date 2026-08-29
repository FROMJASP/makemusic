"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Zwevende kaart die buiten zijn ouder getekend wordt. Nodig omdat het
 * linkerpaneel scrollt en alles binnen zijn randen afknipt; via een portal in
 * de body kan de kaart er wel overheen.
 */
export function HoverCard({
  anchor,
  children,
}: {
  anchor: DOMRect | null;
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !anchor) return null;

  const width = 340;
  const left = Math.min(anchor.right + 12, window.innerWidth - width - 16);
  const top = Math.min(Math.max(12, anchor.top - 10), window.innerHeight - 320);

  return createPortal(
    <div
      className="pointer-events-none fixed z-[80]"
      style={{ left, top, width }}
    >
      {children}
    </div>,
    document.body,
  );
}
