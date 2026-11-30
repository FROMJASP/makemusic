"use client";

// Na een deploy draait een open venster nog de oude versie tot je herlaadt; de
// desktop-app laat het scherm van de site zien en heeft geen herlaadknop. Dit
// kijkt elke minuut en elke keer dat het venster weer in beeld komt of er een
// nieuwe versie is, en biedt dan herladen aan. Herladen wacht tot de laatste
// wijziging opgeslagen is (de studio zet window.__makemusicSaving zolang er
// iets onderweg is), zodat er nooit werk verloren gaat.

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";

const TEXT = {
  nl: {
    ready: "Er staat een nieuwe versie van OhMyDAW klaar.",
    reload: "Bijwerken",
    saving: "Je project wordt opgeslagen, daarna werkt hij bij…",
    stuck: "Opslaan lukt nu niet. Toch bijwerken? Je laatste wijzigingen kunnen dan weg zijn.",
    anyway: "Toch bijwerken",
  },
  en: {
    ready: "A new version of OhMyDAW is ready.",
    reload: "Update",
    saving: "Saving your project, then updating…",
    stuck: "Saving doesn't work right now. Update anyway? Your latest changes may be lost.",
    anyway: "Update anyway",
  },
};

declare global {
  interface Window {
    __makemusicSaving?: boolean;
  }
}

async function current(): Promise<string | null> {
  try {
    const res = await fetch("/api/version", { cache: "no-store" });
    if (!res.ok) return null;
    return ((await res.json()) as { version: string }).version;
  } catch {
    return null;
  }
}

export function NewVersion() {
  const { lang } = useT();
  const t = TEXT[lang];
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    let start: string | null = null;
    let alive = true;
    const check = async () => {
      const v = await current();
      if (!alive || !v) return;
      if (start === null) start = v;
      else if (v !== start) setReady(true);
    };
    void check();
    const timer = window.setInterval(check, 60_000);
    const onShow = () => document.visibilityState === "visible" && void check();
    window.addEventListener("focus", onShow);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onShow);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  if (!ready) return null;

  /** Pas herladen als de server de pagina echt geeft (niet midden in een deploy een foutpagina). */
  async function reloadWhenUp() {
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(window.location.pathname, { method: "HEAD", cache: "no-store" });
        if (r.ok) break;
      } catch {
        // Server even weg: even wachten en opnieuw.
      }
      await new Promise((res) => setTimeout(res, 1500));
    }
    window.location.reload();
  }

  function reload() {
    setWaiting(true);
    // Wachten tot je project opgeslagen is. Lukt dat na twintig seconden nog
    // niet, dan niet stilletjes herladen (dan was je werk weg), maar vragen.
    const until = Date.now() + 20_000;
    const go = () => {
      if (window.__makemusicSaving && Date.now() < until) return void window.setTimeout(go, 150);
      if (window.__makemusicSaving) return setStuck(true);
      void reloadWhenUp();
    };
    go();
  }

  return (
    <div
      role="status"
      style={{
        position: "fixed", left: "50%", top: 34, transform: "translateX(-50%)", zIndex: 1000, display: "flex", alignItems: "center", gap: 12,
        padding: "7px 8px 7px 14px", background: "#202022", color: "#ececee", border: "1px solid #3a3a3e", borderRadius: 6,
        boxShadow: "0 8px 24px rgba(0,0,0,.45)", font: "500 13px/1.3 system-ui, sans-serif",
      }}
    >
      <span>{stuck ? t.stuck : waiting ? t.saving : t.ready}</span>
      <button
        onClick={stuck ? () => void reloadWhenUp() : reload}
        disabled={waiting && !stuck}
        style={{
          padding: "5px 12px", borderRadius: 4, cursor: "var(--cur-pointer)", font: "600 12.5px/1.2 system-ui, sans-serif",
          border: "1px solid #000", color: "var(--acc-ink)", background: "linear-gradient(180deg,var(--acc-hi),var(--acc-lo))",
        }}
      >
        {stuck ? t.anyway : t.reload}
      </button>
    </div>
  );
}
