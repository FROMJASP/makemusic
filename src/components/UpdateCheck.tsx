"use client";

// Bijwerken van de desktop-app. Het scherm zelf komt van onze server en is dus
// altijd nieuw; dit gaat over de app eromheen (het venster en de geluidsmotor).
// De app kijkt in de nieuwste GitHub-release naar latest.json en neemt alleen
// een versie aan die met onze sleutel ondertekend is (src-tauri/tauri.conf.json).
// In de browser doet dit niets.

import { useEffect, useState } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import { hasEngine } from "@/lib/engine";
import { useT } from "@/i18n/client";
import type { Lang } from "@/i18n/dict";

const TEXT = {
  nl: {
    available: (v: string) => `Er is een nieuwe versie van OhMyDAW: ${v}`,
    install: "Bijwerken",
    later: "Later",
    downloading: (pct: number | null) => (pct === null ? "Downloaden" : `Downloaden ${pct}%`),
    restarting: "Klaar, de app start opnieuw",
    failed: "Bijwerken lukte niet. Probeer het later nog eens, of download de nieuwste versie op de site.",
    // We bouwen nog volop: dat staat bij het versienummer (Jasper, 1-12-2026), niet overal.
    version: (v: string) => `Versie ${v} (pre-alpha)`,
    check: "Zoek naar updates",
    checking: "Zoeken",
    upToDate: "Je hebt de nieuwste versie.",
  },
  en: {
    available: (v: string) => `A new version of OhMyDAW is available: ${v}`,
    install: "Update",
    later: "Later",
    downloading: (pct: number | null) => (pct === null ? "Downloading" : `Downloading ${pct}%`),
    restarting: "Done, restarting the app",
    failed: "The update didn't work. Try again later, or download the latest version from the site.",
    version: (v: string) => `Version ${v} (pre-alpha)`,
    check: "Check for updates",
    checking: "Checking",
    upToDate: "You have the latest version.",
  },
} satisfies Record<Lang, unknown>;

type Phase =
  | { at: "idle" }
  | { at: "checking" }
  | { at: "none" }
  | { at: "available"; update: Update }
  | { at: "downloading"; pct: number | null }
  | { at: "restarting" }
  | { at: "failed" }
  | { at: "upToDate" };

async function findUpdate(): Promise<Update | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  return check();
}

/** Downloaden, installeren en opnieuw starten, met de voortgang erbij. */
async function installOnce(update: Update, onPhase: (p: Phase) => void) {
  let total = 0;
  let got = 0;
  onPhase({ at: "downloading", pct: null });
  await update.downloadAndInstall((e) => {
    if (e.event === "Started") total = e.data.contentLength ?? 0;
    if (e.event === "Progress") {
      got += e.data.chunkLength;
      onPhase({ at: "downloading", pct: total ? Math.min(100, Math.round((got / total) * 100)) : null });
    }
  });
  onPhase({ at: "restarting" });
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

/**
 * Bijwerken naar wat er nu het nieuwst is (niet wat er bij het openen gevonden werd: dan
 * ging je soms in twee stappen), en bij een fout (download onderbroken) één keer opnieuw.
 */
async function install(found: Update, onPhase: (p: Phase) => void) {
  onPhase({ at: "downloading", pct: null });
  const latest = (await findUpdate().catch(() => null)) ?? found;
  try {
    await installOnce(latest, onPhase);
  } catch {
    const again = (await findUpdate().catch(() => null)) ?? latest;
    await installOnce(again, onPhase);
  }
}

const SEEN = "makemusic-update-later";

/**
 * Een melding rechtsonder als er een nieuwe versie is: bij het openen, elk half uur en
 * als je terugkomt in het venster. Later houdt die versie weg tot er een nieuwere is.
 */
export function UpdateNotice() {
  const { lang } = useT();
  const t = TEXT[lang];
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const shown = !(phase.at === "idle" || phase.at === "checking" || phase.at === "none");
  // Laat de melding van een nieuwe schermversie weten dat deze er al staat: één melding is genoeg.
  useEffect(() => {
    window.__ohmydawAppUpdate = shown;
    window.dispatchEvent(new Event("ohmydaw-app-update"));
  }, [shown]);

  // Bij het openen, daarna elk half uur en als je terugkomt in het venster (hooguit eens per tien minuten).
  // Sinds de studio in de app zit, komt een nieuwe versie alleen nog via de updater; een venster dat
  // dagen openstaat moet hem dus ook zien. Later geldt voor die ene versie, tot de volgende.
  useEffect(() => {
    if (!hasEngine()) return;
    let alive = true;
    let last = 0;
    const look = (force = false) => {
      const now = Date.now();
      if (!force && now - last < 10 * 60_000) return;
      last = now;
      findUpdate()
        .then((u) => {
          if (!alive || !u) return;
          let skipped: string | null = null;
          try {
            skipped = sessionStorage.getItem(SEEN);
          } catch {}
          if (skipped === u.version) return;
          // Een melding die al openstaat of bezig is, niet vervangen.
          setPhase((p) => (p.at === "idle" || p.at === "none" ? { at: "available", update: u } : p));
        })
        .catch(() => {});
    };
    const first = setTimeout(() => look(true), 3000);
    const every = setInterval(() => look(true), 30 * 60_000);
    const onFocus = () => document.visibilityState === "visible" && look();
    // Uit het menu (Check for updates…): meteen kijken, en zeggen als je al de nieuwste hebt.
    const onAsk = () => {
      last = Date.now();
      findUpdate()
        .then((u) => {
          if (!alive) return;
          if (u) setPhase({ at: "available", update: u });
          else {
            setPhase({ at: "upToDate" });
            setTimeout(() => alive && setPhase((p) => (p.at === "upToDate" ? { at: "idle" } : p)), 4000);
          }
        })
        .catch(() => alive && setPhase({ at: "failed" }));
    };
    window.addEventListener("ohmydaw:check-updates", onAsk);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(every);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("ohmydaw:check-updates", onAsk);
    };
  }, []);

  if (!shown) return null;

  const later = () => {
    try {
      if (phase.at === "available") sessionStorage.setItem(SEEN, phase.update.version);
    } catch {}
    setPhase({ at: "idle" });
  };

  return (
    <div
      role="status"
      style={{
        position: "fixed", right: 16, bottom: 16, zIndex: 1000, maxWidth: 360, padding: "12px 14px",
        background: "#1f1f21", color: "#e8e8e8", border: "1px solid #000", borderRadius: 6,
        boxShadow: "0 8px 24px rgba(0,0,0,.45)", font: "500 13px/1.4 system-ui, sans-serif",
      }}
    >
      {phase.at === "available" && (
        <>
          <div>{t.available(phase.update.version)}</div>
          <div style={{ display: "flex", gap: 8, marginTop: 10, justifyContent: "flex-end" }}>
            <button onClick={later} style={btn(false)}>{t.later}</button>
            <button
              onClick={() => void install(phase.update, setPhase).catch(() => setPhase({ at: "failed" }))}
              style={btn(true)}
            >
              {t.install}
            </button>
          </div>
        </>
      )}
      {phase.at === "downloading" && <div>{t.downloading(phase.pct)}</div>}
      {phase.at === "restarting" && <div>{t.restarting}</div>}
      {phase.at === "upToDate" && <div>{t.upToDate}</div>}
      {phase.at === "failed" && (
        <>
          <div>{t.failed}</div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
            <button onClick={later} style={btn(false)}>OK</button>
          </div>
        </>
      )}
    </div>
  );
}

function btn(primary: boolean): React.CSSProperties {
  return {
    padding: "5px 12px", borderRadius: 4, cursor: "var(--cur-pointer)", font: "600 12.5px/1.2 system-ui, sans-serif",
    border: "1px solid #000", color: primary ? "var(--acc-ink)" : "#e8e8e8",
    background: primary ? "linear-gradient(180deg,var(--acc-hi),var(--acc-lo))" : "linear-gradient(180deg,#5a5a5d,#444447)",
  };
}

/** Onder Instellingen: welke versie je hebt, en zelf zoeken naar een nieuwe. Alleen in de app. */
export function UpdateSettings() {
  const { lang } = useT();
  const t = TEXT[lang];
  const [version, setVersion] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ at: "idle" });

  useEffect(() => {
    if (!hasEngine()) return;
    void import("@tauri-apps/api/app").then(({ getVersion }) => getVersion()).then(setVersion).catch(() => {});
  }, []);

  if (!version) return null;

  async function lookNow() {
    setPhase({ at: "checking" });
    try {
      const u = await findUpdate();
      setPhase(u ? { at: "available", update: u } : { at: "none" });
    } catch {
      setPhase({ at: "failed" });
    }
  }

  return (
    <p className="mx-auto mt-3 flex max-w-md flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-[12.5px] text-[var(--ink-3)]">
      <span>{t.version(version)}</span>
      {phase.at === "available" ? (
        <button className="underline hover:text-[var(--ink)]" onClick={() => void install(phase.update, setPhase).catch(() => setPhase({ at: "failed" }))}>
          {t.install} ({phase.update.version})
        </button>
      ) : phase.at === "downloading" ? (
        <span>{t.downloading(phase.pct)}</span>
      ) : phase.at === "restarting" ? (
        <span>{t.restarting}</span>
      ) : (
        <button className="underline hover:text-[var(--ink)]" disabled={phase.at === "checking"} onClick={() => void lookNow()}>
          {phase.at === "checking" ? t.checking : t.check}
        </button>
      )}
      {phase.at === "none" && <span>{t.upToDate}</span>}
      {phase.at === "failed" && <span>{t.failed}</span>}
    </p>
  );
}
