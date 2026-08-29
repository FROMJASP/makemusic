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
  place = "right",
  width = 340,
  interactive = false,
}: {
  anchor: DOMRect | null;
  children: React.ReactNode;
  place?: "right" | "below";
  width?: number;
  interactive?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !anchor) return null;

  const left =
    place === "below"
      ? Math.min(Math.max(12, anchor.left + anchor.width / 2 - width / 2), window.innerWidth - width - 12)
      : Math.min(anchor.right + 12, window.innerWidth - width - 16);
  const top =
    place === "below"
      ? Math.min(anchor.bottom + 2, window.innerHeight - 260)
      : Math.min(Math.max(12, anchor.top - 10), window.innerHeight - 320);

  return createPortal(
    <div
      className={`fixed z-[80] ${interactive ? "" : "pointer-events-none"}`}
      style={{ left, top, width }}
    >
      {children}
    </div>,
    document.body,
  );
}
