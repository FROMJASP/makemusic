"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { hasEngine } from "@/lib/engine";
import { Character } from "./Character";

export function TopBar({
  labels,
  count,
}: {
  labels: { quests: string; keys: string; pieces: string; practice: string; engine: string; settings: string };
  count: string;
}) {
  const path = usePathname();
  // De motor bestaat alleen in de desktop-app; pas na het laden te zien.
  const [desktop, setDesktop] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- eenmalig vaststellen waar we draaien
  useEffect(() => setDesktop(hasEngine()), []);
  const tabs = [
    { href: "/quests", label: labels.quests, on: path.startsWith("/quests") || path.startsWith("/challenge") },
    { href: "/toonsoorten", label: labels.keys, on: path.startsWith("/toonsoorten") },
    {
      href: "/stukken",
      label: labels.pieces,
      on: path.startsWith("/stukken") || path.startsWith("/song"),
    },
    { href: "/oefenen", label: labels.practice, on: path.startsWith("/oefenen") },
    ...(desktop ? [{ href: "/motor", label: labels.engine, on: path.startsWith("/motor") }] : []),
    { href: "/instellingen", label: labels.settings, on: path.startsWith("/instellingen") },
  ];

  return (
    <header className="shrink-0 border-b-2 border-[var(--ink)] bg-[var(--parch-deep)]">
      <div className="flex items-end gap-1.5 px-4 pt-2 sm:px-7">
        <Link href="/quests" className="flex items-center gap-2 pb-2 pr-4">
          <Character name="quill" size={22} />
          <span className="display text-[16px] leading-none">makemusic</span>
        </Link>

        {tabs.map((tb) => (
          <Link key={tb.href} href={tb.href} className={`tab ${tb.on ? "tab-on" : ""}`}>
            {tb.label}
          </Link>
        ))}

        <span className="ml-auto flex items-center gap-2 pb-2">
          <span className="tile" style={{ width: 26, height: 26 }}>
            <Character name="sprout" size={16} />
          </span>
          <span className="text-[12px] font-extrabold text-[var(--ink-2)]">{count}</span>
        </span>
      </div>
    </header>
  );
}
