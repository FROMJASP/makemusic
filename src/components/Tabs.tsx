"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Oefeningen", match: (p: string) => p === "/" || p.startsWith("/challenge") },
  { href: "/stukken", label: "Mijn stukken", match: (p: string) => p.startsWith("/stukken") || p.startsWith("/song") },
];

export function Tabs() {
  const path = usePathname();

  return (
    <nav className="flex items-end gap-1.5 pl-3">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={`tab ${t.match(path) ? "tab-on" : ""}`}>
          {t.label}
        </Link>
      ))}
      <span className="label ml-auto pb-2 pr-2">gitaar</span>
    </nav>
  );
}
