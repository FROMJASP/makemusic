"use client";

// Inloggen of een account maken, in de stijl van de studio. Eén formulier dat
// wisselt tussen de twee, zodat je niet hoeft te zoeken. Bovenaan Google en
// Discord, als die aan staan.

import { Brand } from "@/components/Brand";
import { useEffect, useState } from "react";
import { hasEngine } from "@/lib/engine";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { apiBase, apiSend, setAppToken, siteUrl, STATIC_STUDIO } from "@/lib/api";

export interface AuthState {
  error?: "invalid" | "exists" | "short" | "email" | "busy" | "expired";
  sent?: boolean;
}

/** Alleen terug naar een pagina van onszelf, nooit naar een ander adres. */
export function safeNext(v: string | null | undefined): string {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : "/studio";
}

/**
 * Een formulier naar een auth-route. In de app (statische studio) vraagt het een
 * token en bewaart dat; op de site zet de server de cookie.
 */
export async function postAuth(path: string, body: Record<string, unknown>): Promise<AuthState & { ok?: boolean }> {
  try {
    const r = await apiSend(path, "POST", STATIC_STUDIO ? { ...body, token: true } : body);
    const j = (await r.json().catch(() => ({}))) as AuthState & { ok?: boolean; token?: string };
    if (j.token) await setAppToken(j.token);
    return j.ok || j.sent ? j : { error: j.error ?? "busy" };
  } catch {
    return { error: "busy" };
  }
}

/** Het formulier als gewoon object. */
const fields = (f: FormData) => Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]));

export const PROVIDER_NAMES = { google: "Google", discord: "Discord" } as const;

export function ProviderLogo({ p }: { p: "google" | "discord" }) {
  return p === "google" ? (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.27 18.27 0 0 0-5.49 0 12.64 12.64 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.89 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.94 2.42-2.16 2.42z" />
    </svg>
  );
}

export function LoginForm({ lang, next, startNew, providers, error }: {
  lang: Lang; next: string; startNew: boolean; providers: ("google" | "discord")[]; error?: "oauth" | "denied";
}) {
  const s = STUDIO[lang];
  const [creating, setCreating] = useState(startNew);
  const [state, setState] = useState<AuthState>({});
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const r = await postAuth(creating ? "/api/auth/signup" : "/api/auth/login", fields(new FormData(e.currentTarget)));
    setBusy(false);
    if (r.ok) window.location.assign(safeNext(next));
    else setState(r);
  }

  // In de desktop-app: Google en Discord in de browser van het systeem, want het
  // venster van de app kan geen passkeys en kent je sessie niet (src/lib/appLogin.ts).
  const [pair, setPair] = useState<{ id: string; code: string; url: string } | null>(null);
  const [pairGone, setPairGone] = useState(false);
  async function viaBrowser(e: React.MouseEvent<HTMLAnchorElement>, p: "google" | "discord") {
    if (!hasEngine()) return;
    e.preventDefault();
    const href = e.currentTarget.href;
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      const r = (await apiSend("/api/auth/app", "POST", {}).then((x) => x.json())) as { id: string; code: string };
      const url = `${STATIC_STUDIO ? apiBase() : location.origin}/login/app?code=${encodeURIComponent(r.code)}&p=${p}`;
      await openUrl(url);
      setPairGone(false);
      setPair({ ...r, url });
    } catch {
      // Een app van voor 0.14.0 kan geen browser openen: dan hier, zoals vroeger.
      window.location.assign(href);
    }
  }
  useEffect(() => {
    if (!pair) return;
    let alive = true;
    const t = setInterval(async () => {
      // De statische studio vraagt een token; een venster van de server krijgt de cookie.
      const r = (await apiSend("/api/auth/app", "POST", { id: pair.id, token: STATIC_STUDIO })
        .then((x) => x.json())
        .catch(() => ({ status: "waiting" }))) as { status: string; token?: string };
      if (!alive) return;
      if (r.status === "ok") {
        if (r.token) await setAppToken(r.token);
        window.location.assign(safeNext(next));
      }
      else if (r.status === "gone") {
        setPair(null);
        setPairGone(true);
      }
    }, 1500);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pair, next]);

  if (pair) {
    return (
      <div className="studio">
        <div className="appbar">
          <Brand />
        </div>
        <div className="login">
          <div className="box applogin">
            <h1>{s.appLoginWaitTitle}</h1>
            <p className="note">{s.appLoginWaitBody}</p>
            <p className="paircode num">{pair.code}</p>
            <button
              className="b big"
              type="button"
              onClick={() => void import("@tauri-apps/plugin-opener").then((m) => m.openUrl(pair.url))}
            >
              {s.appLoginReopen}
            </button>
            <button type="button" className="switch" onClick={() => setPair(null)}>{s.askCancel}</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="studio">
      <div className="appbar">
        <Brand />
      </div>
      <div className="login">
        <div className="box">
          <h1>{creating ? s.authCreate : s.authSignIn}</h1>
          {providers.length > 0 && (
            <>
              <div className="prov">
                {providers.map((p) => (
                  <a key={p} className={`pbtn ${p}`} href={`${apiBase()}/api/auth/${p}?next=${encodeURIComponent(next)}`} onClick={(e) => void viaBrowser(e, p)}>
                    <ProviderLogo p={p} />
                    {s.authWith(PROVIDER_NAMES[p])}
                  </a>
                ))}
              </div>
              {error && <p className="err">{s.authErrors[error]}</p>}
              {pairGone && <p className="err">{s.appLoginExpired}</p>}
              <div className="or"><span>{s.authOr}</span></div>
            </>
          )}
        <form onSubmit={(e) => void submit(e)} className="fm">
          <input type="hidden" name="next" value={next} />
          {creating && (
            <label>
              <span>{s.authName}</span>
              <input name="name" autoComplete="name" maxLength={60} />
            </label>
          )}
          <label>
            <span>{s.authEmail}</span>
            <input name="email" type="email" required autoComplete="email" autoFocus={providers.length === 0} />
          </label>
          <label>
            <span>{s.authPassword}</span>
            <input name="password" type="password" required minLength={creating ? 8 : 1} autoComplete={creating ? "new-password" : "current-password"} />
          </label>
          {state.error && <p className="err">{s.authErrors[state.error]}</p>}
          {!creating && <a href={siteUrl("/login/forgot")} className="forgot">{s.authForgot}</a>}
          <button className="b on big" type="submit" disabled={busy}>{creating ? s.authCreateButton : s.authSignInButton}</button>
          <button type="button" className="switch" onClick={() => { setCreating((v) => !v); setState({}); }}>
            {creating ? s.authHaveAccount : s.authNoAccount}
          </button>
        </form>
        </div>
      </div>
    </div>
  );
}
