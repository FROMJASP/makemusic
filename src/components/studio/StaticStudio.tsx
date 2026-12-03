"use client";

// De studio als statische build in de app (vanaf 0.32.0, stap 2 van
// docs/zware-sessies.md). De server-pagina's in src/app/(studio) halen project,
// takes en account op de server op en geven ze als props; hier doet het scherm
// dat zelf via /api/... op ohmydaw.com, met het token van de app. Daarna zijn het
// dezelfde componenten (Dashboard, EditWindow, LocalStudio, FileStudio).

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import type { Song, Take } from "@/db/schema";
import type { ProjectRow } from "./Dashboard";
import { STUDIO } from "@/i18n/studio";
import { getChallenge } from "@/content/challenges";
import { apiJson, api, STATIC_STUDIO } from "@/lib/api";
import { hasEngine } from "@/lib/engine";
import { Dashboard } from "./Dashboard";
import { EditWindow, type ChallengeInfo } from "./EditWindow";
import { OldProjectGate } from "./OldProjectGate";
import { LocalStudio } from "./LocalStudio";
import { FileStudio } from "./FileStudio";
import { LoginForm } from "./LoginForm";
import type { Account } from "./StudioMenus";

const lang = "en" as const;
const noop = () => () => {};

/** Een waarde uit de query van het adres (pas na het laden; de build kent hem niet). */
function useQuery(name: string): string | null | undefined {
  return useSyncExternalStore(
    noop,
    () => new URLSearchParams(location.search).get(name),
    () => undefined,
  );
}

type Me = { account: Account | null; providers: ("google" | "discord")[] };

/** Wie er ingelogd is. Zonder internet (of uitgelogd): geen account, de studio werkt gewoon op deze computer. */
function useMe(): Me | undefined {
  const [me, setMe] = useState<Me | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void apiJson<Me>("/api/account").then((m) => live && setMe(m ?? { account: null, providers: [] }));
    return () => {
      live = false;
    };
  }, []);
  return me;
}

const blank = <div className="studio" />;

export function StaticDashboard() {
  const me = useMe();
  const [list, setList] = useState<{ rows: ProjectRow[]; next: { at: string; id: string } | null; total: number } | null>(null);
  useEffect(() => {
    if (!me?.account) return;
    let live = true;
    void apiJson<{ rows: ProjectRow[]; next: { at: string; id: string } | null; total: number }>("/api/projects").then(
      (l) => live && setList(l ?? { rows: [], next: null, total: 0 }),
    );
    return () => {
      live = false;
    };
  }, [me]);
  if (!me) return blank;
  // Zonder account (of zonder internet) geen lijst van de server: alleen wat op deze computer staat.
  const shown = me.account ? list : { rows: [], next: null, total: 0 };
  if (!shown) return blank;
  return <Dashboard lang={lang} projects={shown.rows} next={shown.next} total={shown.total} account={me.account} />;
}

type Loaded = { song: Song; takes: Take[]; challenge: ChallengeInfo | null } | "missing" | "offline";

/** Een project van je account: /studio/project?id=... */
export function StaticProject() {
  const s = STUDIO[lang];
  const id = useQuery("id");
  const me = useMe();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const badId = id !== undefined && !/^[0-9a-f-]{36}$/i.test(id ?? "");
  useEffect(() => {
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    let live = true;
    void (async () => {
      const r = await api(`/api/songs/${id}`).catch(() => null);
      if (!live) return;
      if (!r) return setLoaded("offline");
      if (r.status === 401) return window.location.replace(`/login?next=${encodeURIComponent(`/studio/project?id=${id}`)}`);
      if (!r.ok) return setLoaded("missing");
      const song = (await r.json()) as Song;
      const takes = (await apiJson<Take[]>(`/api/takes?songId=${id}`)) ?? [];
      const c = getChallenge(song.challengeId);
      const keys = song.data.questKeys ?? [song.data.key];
      if (live) setLoaded({ song, takes, challenge: c ? { ...c.text[lang], constraints: c.constraints(keys[0], keys[1]) } : null });
    })();
    return () => {
      live = false;
    };
  }, [id]);
  const state = badId ? "missing" : loaded;
  if (!state || !me) return blank;
  if (state === "missing" || state === "offline") {
    return (
      <div className="studio">
        <div className="dash">
          <section className="pane">
            <h2>{state === "offline" ? s.offlineProject : s.localMissing}</h2>
            <Link className="b on big" href="/studio">{s.dashboard}</Link>
          </section>
        </div>
      </div>
    );
  }
  return (
    <OldProjectGate id={state.song.id} title={state.song.title} local={false} lang={lang}>
      <EditWindow song={state.song} takes={state.takes} lang={lang} challenge={state.challenge} account={me.account} />
    </OldProjectGate>
  );
}

/** Een project dat alleen in de opslag van deze computer staat: /studio/local?id=... */
export function StaticLocal() {
  const id = useQuery("id");
  const me = useMe();
  if (id === undefined || !me) return blank;
  return <LocalStudio id={id ?? ""} lang={lang} account={me.account} />;
}

/** Een projectmap op schijf: /studio/file?path=... */
export function StaticFile() {
  const path = useQuery("path");
  const me = useMe();
  if (path === undefined || !me) return blank;
  return <FileStudio key={path ?? ""} path={path ?? ""} lang={lang} account={me.account} />;
}

export function StaticLogin() {
  const next = useQuery("next");
  const fresh = useQuery("new");
  const me = useMe();
  useEffect(() => {
    if (me?.account) window.location.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/studio");
  }, [me, next]);
  if (!me || me.account || next === undefined) return blank;
  return <LoginForm lang={lang} next={next ?? "/studio"} startNew={fresh === "1"} providers={me.providers} />;
}

/** `/` in de app: meteen naar Projects. */
export function StaticHome() {
  useEffect(() => window.location.replace("/studio"), []);
  return blank;
}

/**
 * Om de hele statische studio heen. Links naar buiten (Discord, broncode, de
 * site) gaan in de app naar de browser van het systeem in plaats van het venster
 * van de app over te nemen.
 */
export function StaticShell({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (!STATIC_STUDIO || !hasEngine()) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented) return;
      const url = new URL(a.href, location.href);
      if (url.origin === location.origin || !/^https?:$/.test(url.protocol)) return;
      e.preventDefault();
      void import("@tauri-apps/plugin-opener").then((m) => m.openUrl(url.toString()));
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return <>{children}</>;
}
