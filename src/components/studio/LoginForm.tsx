"use client";

// Inloggen of een account maken, in de stijl van de studio. Eén formulier dat
// wisselt tussen de twee, zodat je niet hoeft te zoeken.

import { useActionState, useState } from "react";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { signIn, signUp, type AuthState } from "@/app/(studio)/login/actions";

export function LoginForm({ lang, next, startNew }: { lang: Lang; next: string; startNew: boolean }) {
  const s = STUDIO[lang];
  const [creating, setCreating] = useState(startNew);
  const [inState, inAction, inBusy] = useActionState<AuthState, FormData>(signIn, {});
  const [upState, upAction, upBusy] = useActionState<AuthState, FormData>(signUp, {});
  const state = creating ? upState : inState;
  const busy = creating ? upBusy : inBusy;
  return (
    <div className="studio">
      <div className="appbar">
        <span className="brand">makemusic</span>
      </div>
      <div className="login">
        <form action={creating ? upAction : inAction} className="box">
          <h1>{creating ? s.authCreate : s.authSignIn}</h1>
          <input type="hidden" name="next" value={next} />
          {creating && (
            <label>
              <span>{s.authName}</span>
              <input name="name" autoComplete="name" maxLength={60} />
            </label>
          )}
          <label>
            <span>{s.authEmail}</span>
            <input name="email" type="email" required autoComplete="email" autoFocus />
          </label>
          <label>
            <span>{s.authPassword}</span>
            <input name="password" type="password" required minLength={creating ? 8 : 1} autoComplete={creating ? "new-password" : "current-password"} />
          </label>
          {state.error && <p className="err">{s.authErrors[state.error]}</p>}
          <button className="b on big" type="submit" disabled={busy}>{creating ? s.authCreateButton : s.authSignInButton}</button>
          <button type="button" className="switch" onClick={() => setCreating((v) => !v)}>
            {creating ? s.authHaveAccount : s.authNoAccount}
          </button>
        </form>
      </div>
    </div>
  );
}
