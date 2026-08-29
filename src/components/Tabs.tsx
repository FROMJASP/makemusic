"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function Tabs({
  labels,
  brand,
}: {
  labels: { quests: string; pieces: string; settings: string };
  brand: string;
}) {
  const path = usePathname();
  const tabs = [
    { href: "/", label: labels.quests, on: path === "/" || path.startsWith("/challenge") },
    { href: "/stukken", label: labels.pieces, on: path.startsWith("/stukken") || path.startsWith("/song") },
    { href: "/instellingen", label: labels.settings, on: path.startsWith("/instellingen") },
  ];

  return (
    <nav className="flex items-end gap-1.5 pl-3">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className={`tab ${t.on ? "tab-on" : ""}`}>
          {t.label}
        </Link>
      ))}
      <span className="label ml-auto pb-2 pr-2">{brand}</span>
    </nav>
  );
}
