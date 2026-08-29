"use client";

import { usePathname } from "next/navigation";

/**
 * Elke routewissel remount deze laag, dus de binnenkomst-animatie speelt
 * opnieuw af. De veeg eroverheen maakt van een paginawissel een overgang.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const path = usePathname();

  return (
    <div key={path} className="page-in h-full">
      <span className="page-sweep" aria-hidden />
      {children}
    </div>
  );
}
