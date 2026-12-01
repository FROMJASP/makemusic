// In de browser: de app vroeg om in te loggen (src/lib/appLogin.ts). Eerst
// inloggen zoals altijd, dan bevestigen dat de app dezelfde code toont. Die
// bevestiging is er zodat een link van een ander je niet bij diens app inlogt.

import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { LoginForm } from "@/components/studio/LoginForm";
import { currentUser } from "@/lib/auth";
import { confirmPairing, normalizeCode, pairingExists } from "@/lib/appLogin";
import { enabledProviders } from "@/lib/oauth";
import { getLang } from "@/i18n/server";
import { STUDIO } from "@/i18n/studio";

export const dynamic = "force-dynamic";

async function confirm(form: FormData) {
  "use server";
  const user = await currentUser();
  const code = normalizeCode(String(form.get("code")));
  if (!user || !code) redirect("/login/app?state=gone");
  redirect(confirmPairing(code, user.id) ? "/login/app?state=done" : "/login/app?state=gone");
}

export default async function AppLoginPage({ searchParams }: { searchParams: Promise<{ code?: string; state?: string; error?: string; p?: string }> }) {
  const q = await searchParams;
  const lang = await getLang();
  const s = STUDIO[lang];
  const code = normalizeCode(q.code);

  const box = (title: string, body: React.ReactNode) => (
    <div className="studio">
      <div className="appbar">
        <Brand />
      </div>
      <div className="login">
        <div className="box applogin">
          <h1>{title}</h1>
          {body}
        </div>
      </div>
    </div>
  );

  if (q.state === "done") return box(s.appLoginDoneTitle, <p className="note">{s.appLoginDoneBody}</p>);
  if (!code || !pairingExists(code)) return box(s.appLoginGoneTitle, <p className="note">{s.appLoginGoneBody}</p>);

  const user = await currentUser();
  const here = `/login/app?code=${encodeURIComponent(code)}`;
  if (!user) {
    // De app gaf de knop mee waarop je klikte: meteen daarheen.
    const p = enabledProviders().find((x) => x === q.p);
    if (p) redirect(`/api/auth/${p}?next=${encodeURIComponent(here)}`);
    return <LoginForm lang={lang} next={here} startNew={false} providers={enabledProviders()} error={q.error === "oauth" || q.error === "denied" ? q.error : undefined} />;
  }
  return box(
    s.appLoginConfirmTitle,
    <form action={confirm}>
      <input type="hidden" name="code" value={code} />
      <p className="note">{s.appLoginConfirmBody(user.email)}</p>
      <p className="paircode num">{code}</p>
      <p className="note">{s.appLoginConfirmCheck}</p>
      <button className="b on big" type="submit">{s.appLoginConfirm}</button>
    </form>,
  );
}
