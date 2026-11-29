"use client";

// Wachtwoord vergeten: eerst je adres (er komt een link), dan met die link een
// nieuw wachtwoord. Zelfde stijl als het inlogscherm.

import Link from "next/link";
import { useActionState } from "react";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { requestReset, resetPassword, type AuthState } from "@/app/(studio)/login/actions";
import { Brand } from "@/components/Brand";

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
  const [state, action, busy] = useActionState<AuthState, FormData>(requestReset, {});
  return (
    <Shell>
      <h1>{s.authForgotTitle}</h1>
      {state.sent ? (
        <p className="note">{s.authForgotSent}</p>
      ) : (
        <form action={action} className="fm">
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
  const [state, action, busy] = useActionState<AuthState, FormData>(resetPassword, {});
  return (
    <Shell>
      <h1>{s.authResetTitle}</h1>
      <form action={action} className="fm">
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
