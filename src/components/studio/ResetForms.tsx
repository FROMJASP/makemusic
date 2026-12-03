"use client";

// Wachtwoord vergeten: eerst je adres (er komt een link), dan met die link een
// nieuw wachtwoord. Zelfde stijl als het inlogscherm.

import Link from "next/link";
import { useState } from "react";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { postAuth, type AuthState } from "@/components/studio/LoginForm";
import { Brand } from "@/components/Brand";

/** Een formulier dat naar een auth-route gaat; `done` krijgt een geslaagd antwoord. */
function useAuthForm(path: string, done?: () => void) {
  const [state, setState] = useState<AuthState>({});
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    const form = Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v)]));
    const r = await postAuth(path, form);
    setBusy(false);
    setState(r);
    if (!r.error) done?.();
  };
  return { state, busy, onSubmit: (e: React.FormEvent<HTMLFormElement>) => void onSubmit(e) };
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="studio">
      <div className="appbar"><Brand /></div>
      <div className="login"><div className="box">{children}</div></div>
    </div>
  );
}

export function ForgotForm({ lang }: { lang: Lang }) {
  const s = STUDIO[lang];
  const { state, busy, onSubmit } = useAuthForm("/api/auth/forgot");
  return (
    <Shell>
      <h1>{s.authForgotTitle}</h1>
      {state.sent ? (
        <p className="note">{s.authForgotSent}</p>
      ) : (
        <form onSubmit={onSubmit} className="fm">
          <p className="note">{s.authForgotIntro}</p>
          <label>
            <span>{s.authEmail}</span>
            <input name="email" type="email" required autoComplete="email" autoFocus />
          </label>
          {state.error && <p className="err">{s.authErrors[state.error]}</p>}
          <button className="b on big" type="submit" disabled={busy}>{s.authForgotSend}</button>
        </form>
      )}
      <Link href="/login" className="switch">{s.authBack}</Link>
    </Shell>
  );
}

export function ResetForm({ lang, token }: { lang: Lang; token: string }) {
  const s = STUDIO[lang];
  const { state, busy, onSubmit } = useAuthForm("/api/auth/reset", () => window.location.assign("/studio"));
  return (
    <Shell>
      <h1>{s.authResetTitle}</h1>
      <form onSubmit={onSubmit} className="fm">
        <input type="hidden" name="token" value={token} />
        <label>
          <span>{s.authNewPassword}</span>
          <input name="password" type="password" required minLength={8} autoComplete="new-password" autoFocus />
        </label>
        {state.error && <p className="err">{s.authErrors[state.error]}</p>}
        {state.error === "expired" ? (
          <Link href="/login/forgot" className="switch">{s.authForgot}</Link>
        ) : (
          <button className="b on big" type="submit" disabled={busy}>{s.authResetSave}</button>
        )}
      </form>
      <Link href="/login" className="switch">{s.authBack}</Link>
    </Shell>
  );
}
