"use client";

// De studio draait in de desktop-app, niet in een gewone browser (Jasper,
// 30-11-2026: de browserversie gaat weg). De app laadt zijn scherm wel van
// ohmydaw.com; een browser die daar komt krijgt een downloadscherm. Op dev,
// mini en localhost blijft de studio in de browser open voor ontwikkelen en
// voor de automatische tests.

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Brand } from "@/components/Brand";
import { hasEngine } from "@/lib/engine";
import { STUDIO } from "@/i18n/studio";
import type { Lang } from "@/i18n/dict";

const PUBLIC_HOSTS = ["ohmydaw.com", "www.ohmydaw.com"];
const noop = () => () => {};
// Inloggen mag wel in de browser: de app logt via de browser in (/login/app),
// en de link uit een mail om je wachtwoord te herstellen opent daar ook.
const where = () => (hasEngine() || !PUBLIC_HOSTS.includes(location.hostname) || location.pathname.startsWith("/login") ? "app" : "browser");

export function AppOnly({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  const s = STUDIO[lang];
  const at = useSyncExternalStore(noop, where, () => "pending" as const);
  if (at === "app") return <>{children}</>;
  if (at === "pending") return <div className="studio" />;
  return (
    <div className="studio appgate">
      <div className="box">
        <Brand />
        <h1>{s.appOnlyTitle}</h1>
        <p>{s.appOnlyBody}</p>
        <Link href="/#download" className="b on big">{s.appOnlyDownload}</Link>
      </div>
    </div>
  );
}
