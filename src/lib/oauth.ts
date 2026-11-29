// Inloggen met Google of Discord (OAuth 2.0, authorization code). Geen
// bibliotheek: twee providers, elk een adres om naartoe te sturen, een adres
// om de code in te wisselen en een adres voor wie het is. De status (state,
// PKCE-verifier, waar je heen wilde) staat tien minuten in een httpOnly-cookie.
// Aan staan alleen de providers waarvan de sleutels in de omgeving staan.

import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";

export type Provider = "google" | "discord";

interface Spec {
  authorize: string;
  token: string;
  profile: string;
  scope: string;
  pkce: boolean;
  env: string;
  /** Wie het is, uit het antwoord van `profile`. Alleen een geverifieerd e-mailadres telt. */
  read(p: Record<string, unknown>): { subject: string; email: string | null; name: string };
}

const SPECS: Record<Provider, Spec> = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    profile: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid email profile",
    pkce: true,
    env: "GOOGLE",
    read: (p) => ({
      subject: String(p.sub ?? ""),
      email: p.email && p.email_verified === true ? String(p.email).toLowerCase() : null,
      name: String(p.name ?? p.given_name ?? ""),
    }),
  },
  discord: {
    authorize: "https://discord.com/oauth2/authorize",
    token: "https://discord.com/api/oauth2/token",
    profile: "https://discord.com/api/users/@me",
    scope: "identify email",
    pkce: false,
    env: "DISCORD",
    read: (p) => ({
      subject: String(p.id ?? ""),
      email: p.email && p.verified === true ? String(p.email).toLowerCase() : null,
      name: String(p.global_name ?? p.username ?? ""),
    }),
  },
};

// Om te testen zonder Google of Discord: een nepprovider op dit adres (alleen
// buiten productie). Zie de headless test.
const FAKE = process.env.NODE_ENV !== "production" ? process.env.OAUTH_FAKE_URL : undefined;
function spec(p: Provider): Spec {
  const s = SPECS[p];
  return FAKE ? { ...s, authorize: `${FAKE}/${p}/authorize`, token: `${FAKE}/${p}/token`, profile: `${FAKE}/${p}/profile` } : s;
}

export const OAUTH_COOKIE = "mm_oauth";

export function isProvider(v: string): v is Provider {
  return v === "google" || v === "discord";
}

function keys(p: Provider) {
  const id = process.env[`${SPECS[p].env}_CLIENT_ID`];
  const secret = process.env[`${SPECS[p].env}_CLIENT_SECRET`];
  return id && secret ? { id, secret } : null;
}

/** Welke providers aan staan (de sleutels staan in de omgeving). */
export function enabledProviders(): Provider[] {
  return (Object.keys(SPECS) as Provider[]).filter((p) => keys(p));
}

/** Het adres van deze site zoals de browser het ziet, achter Traefik of Caddy. */
export async function origin(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:4027";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export const callbackUrl = (base: string, p: Provider) => `${base}/api/auth/${p}/callback`;

export interface Pending {
  provider: Provider;
  state: string;
  verifier?: string;
  next: string;
  /** Koppelen aan het account waarmee je al ingelogd bent. */
  link: boolean;
}

/** Waar de browser heen moet, en wat er tot de terugkomst bewaard blijft. */
export function begin(p: Provider, base: string, next: string, link: boolean): { url: string; pending: Pending } | null {
  const k = keys(p);
  if (!k) return null;
  const sp = spec(p);
  const state = randomBytes(24).toString("base64url");
  const u = new URL(sp.authorize);
  u.searchParams.set("client_id", k.id);
  u.searchParams.set("redirect_uri", callbackUrl(base, p));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", sp.scope);
  u.searchParams.set("state", state);
  let verifier: string | undefined;
  if (sp.pkce) {
    verifier = randomBytes(32).toString("base64url");
    u.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
    u.searchParams.set("code_challenge_method", "S256");
  }
  if (p === "google") u.searchParams.set("prompt", "select_account");
  if (p === "discord") u.searchParams.set("prompt", "none");
  return { url: u.toString(), pending: { provider: p, state, verifier, next, link } };
}

/** De code inwisselen en opvragen wie het is. Null als iets niet klopt. */
export async function finish(p: Provider, base: string, code: string, pending: Pending) {
  const k = keys(p);
  if (!k) return null;
  const sp = spec(p);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(base, p),
    client_id: k.id,
    client_secret: k.secret,
  });
  if (pending.verifier) body.set("code_verifier", pending.verifier);
  const tr = await fetch(sp.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    cache: "no-store",
  });
  if (!tr.ok) return null;
  const token = (await tr.json()) as { access_token?: string };
  if (!token.access_token) return null;
  const pr = await fetch(sp.profile, { headers: { authorization: `Bearer ${token.access_token}` }, cache: "no-store" });
  if (!pr.ok) return null;
  const who = sp.read((await pr.json()) as Record<string, unknown>);
  return who.subject ? who : null;
}

/** Alleen terug naar een pagina van onszelf. */
export function safeNext(v: string | null | undefined): string {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/studio";
}
