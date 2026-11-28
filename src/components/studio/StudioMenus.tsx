"use client";

// De menu's in de kopbalk van de studio: Dashboard, Tools en Setup, zoals in
// Pro Tools. Tools en Setup openen een zwevend venster boven de studio; de
// onderdelen daarin (stemapparaat, triads, motor, geluidsinstellingen) zijn
// dezelfde als vroeger in de app, in de donkere kleuren van de studio.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Lang } from "@/i18n/dict";
import { LANGS } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { setLanguage } from "@/app/settings-actions";
import { Tuner } from "@/components/Tuner";
import { TriadTrainer } from "@/components/TriadTrainer";
import { EnginePanel } from "@/components/EnginePanel";
import { AudioSettings } from "@/components/AudioSettings";
import { UpdateSettings } from "@/components/UpdateCheck";

type WindowId = "tuner" | "triads" | "engine" | "prefs";

export function StudioMenus({ lang, children }: { lang: Lang; children?: React.ReactNode }) {
  const s = STUDIO[lang];
  const [menu, setMenu] = useState<"tools" | "setup" | null>(null);
  const [win, setWin] = useState<WindowId | null>(null);
  const bar = useRef<HTMLSpanElement>(null);

  // Een open menu gaat dicht bij een klik ernaast; een venster bij Esc.
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);
  useEffect(() => {
    if (!win) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setWin(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [win]);

  const open = (w: WindowId) => {
    setMenu(null);
    setWin(w);
  };
  const titles: Record<WindowId, string> = { tuner: s.tuner, triads: s.triadTrainer, engine: s.playbackEngine, prefs: s.preferences };

  return (
    <>
      <span className="menus" ref={bar}>
        <Link className="m" href="/studio">{s.dashboard}</Link>
        {children}
        <span className="mw">
          <button className={`m ${menu === "tools" ? "on" : ""}`} onClick={() => setMenu(menu === "tools" ? null : "tools")}>{s.tools}</button>
          {menu === "tools" && (
            <span className="drop">
              <button onClick={() => open("tuner")}>{s.tuner}</button>
              <button onClick={() => open("triads")}>{s.triadTrainer}</button>
            </span>
          )}
        </span>
        <span className="mw">
          <button className={`m ${menu === "setup" ? "on" : ""}`} onClick={() => setMenu(menu === "setup" ? null : "setup")}>{s.setup}</button>
          {menu === "setup" && (
            <span className="drop">
              <button onClick={() => open("engine")}>{s.playbackEngine}</button>
              <button onClick={() => open("prefs")}>{s.preferences}</button>
            </span>
          )}
        </span>
      </span>

      {win && (
        <div className="win-overlay" onPointerDown={(e) => e.target === e.currentTarget && setWin(null)}>
          <div className="win" role="dialog" aria-label={titles[win]}>
            <div className="wt">
              <span>{titles[win]}</span>
              <button className="b dark" onClick={() => setWin(null)} aria-label={s.close}>×</button>
            </div>
            <div className="wb legacy">
              {win === "tuner" && <Tuner />}
              {win === "triads" && <TriadTrainer />}
              {win === "engine" && <EnginePanel />}
              {win === "prefs" && (
                <div className="prefs">
                  <h3>{s.language}</h3>
                  <form action={setLanguage} className="langs">
                    {LANGS.map((l) => (
                      <button key={l.code} name="lang" value={l.code} className={`b ${lang === l.code ? "on" : ""}`}>{l.label}</button>
                    ))}
                  </form>
                  <AudioSettings />
                  <UpdateSettings />
                  <p className="src">
                    makemusic · <a href="https://github.com/FROMJASP/makemusic">{s.sourceCode}</a> · AGPL-3.0
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
