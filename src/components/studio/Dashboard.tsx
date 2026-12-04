"use client";

// Projects: het venster waarmee de app opent, zoals in Pro Tools: links een nieuw
// project, rechts je projecten. Het project dat je net open had staat bovenaan,
// met een knop terug. Challenges staan er voorlopig niet in (Jasper, 30-11-2026);
// projecten die er al een hebben houden hun Challenge-paneel.

import { Select } from "./Select";
import { askConfirm } from "./Dialog";
import { Brand } from "@/components/Brand";
import { DISCORD_URL, SOURCE_URL } from "@/lib/links";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { dropMenuOwner, setMenuOwner } from "@/lib/appMenu";

const noSubscribe = () => () => {};
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import type { Key } from "@/lib/theory";
import { api, apiSend, STATIC_STUDIO, siteUrl } from "@/lib/api";
import { localHref, projectHref } from "@/lib/studioHref";
import { CHALLENGES } from "@/content/challenges";
import { projectFromForm } from "@/lib/newProject";
import { PROJECT_RATES } from "@/lib/song";
import { canUseFolders, projectFiles } from "@/lib/projectFiles";
import { newProjectFile } from "@/lib/folderProject";
import { DawprojectImport } from "./DawprojectImport";
import { fileHref, forgetRecent, recentProjects, type Recent } from "@/lib/recentProjects";
import { movedProjects, moveToFolder } from "@/lib/moveToFolder";
import { allLocalTakes, createLocalProject, deleteLocalProject, localProjects, localTakes, type LocalProject } from "@/lib/projectStore";
import { StudioMenus, type Account } from "./StudioMenus";
import { WindowChrome } from "./WindowChrome";
import { useHotkeys } from "./Hotkeys";
import { lastProjectRaw, parseLastProject } from "@/lib/lastProject";
import { BUILT_IN, pullWorkspaces, useWorkspaces } from "@/lib/workspace";
import { pullTemplates, templateData } from "@/lib/templates";
import { setPrefsAccount } from "@/lib/prefsAccount";
import { TemplateSelect } from "./TemplatePicker";

export interface ProjectRow {
  id: string;
  title: string;
  key: Key;
  bpm: number;
  bars: number;
  challenge: string | null;
  takes: number;
  updatedAt: string;
  /** Staat alleen op deze computer, niet bij een account. */
  local?: boolean;
}

export interface ChallengeRow {
  id: string;
  title: string;
  brief: string;
  keySlots: 1 | 2;
  majorOnly: boolean;
}

export function Dashboard({ lang, projects: firstPage, next: firstNext = null, account }: { lang: Lang; projects: ProjectRow[]; next?: { at: string; id: string } | null; total?: number; account: Account | null }) {
  const s = STUDIO[lang];
  const router = useRouter();
  const hot = useHotkeys();
  const wss = useWorkspaces();
  // Met een account: je eigen workspaces van een andere computer (een nieuw project begint met de actieve).
  useEffect(() => {
    setPrefsAccount(!!account);
    if (account) void pullWorkspaces();
    if (account) void pullTemplates();
  }, [account]);
  // Het template van een nieuw project (leeg: de sporen van de workspace) en zijn samplerate.
  const [tpl, setTpl] = useState("empty");
  const [rate, setRate] = useState("48000");
  const pickTpl = (id: string) => {
    setTpl(id);
    const r = templateData(id)?.sampleRate;
    if (r) setRate(String(r));
  };
  /** Het formulier, met de inhoud van het gekozen template erbij. */
  const formOf = (el: HTMLFormElement) => {
    const form = new FormData(el);
    const d = tpl === "empty" ? null : templateData(tpl);
    if (d) form.set("templateData", JSON.stringify(d));
    return form;
  };
  const starter = ([...BUILT_IN, ...wss.own].find((w) => w.id === wss.active)?.starter ?? []).map((t) => t.name).join("\n");
  const keyLabel = (k: Key) => `${k.tonic} ${k.mode === "major" ? s.major : s.minor}`;
  const [filter, setFilter] = useState("");

  // Met een account: de eerste 50 komen van de pagina, de rest met "Load more".
  // Zoeken gaat naar de server, zodat het ook werkt bij duizenden projecten.
  type Next = { at: string; id: string } | null;
  const [more, setMore] = useState<{ rows: ProjectRow[]; next: Next } | null>(null);
  const [found, setFound] = useState<{ q: string; rows: ProjectRow[]; next: Next } | null>(null);
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [loadingMore, setLoadingMore] = useState(false);
  const q = filter.trim();
  useEffect(() => {
    if (!account || !q) return;
    const t = setTimeout(() => {
      void api(`/api/projects?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((r: { rows: ProjectRow[]; next: Next } | null) => r && setFound({ q, ...r }));
    }, 250);
    return () => clearTimeout(t);
  }, [account, q]);
  const searching = !!account && !!q;
  const serverBase = searching ? (found?.q === q ? found.rows : []) : [...firstPage, ...(more?.rows ?? []).filter((r) => !firstPage.some((f) => f.id === r.id))];
  const serverProjects = serverBase.filter((p) => !gone.has(p.id));
  const nextCursor = searching ? (found?.q === q ? found.next : null) : more ? more.next : firstNext;
  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    const u = `/api/projects?at=${encodeURIComponent(nextCursor.at)}&id=${nextCursor.id}${searching ? `&q=${encodeURIComponent(q)}` : ""}`;
    const r = (await api(u).then((x) => (x.ok ? x.json() : null)).catch(() => null)) as { rows: ProjectRow[]; next: Next } | null;
    if (r) {
      if (searching) setFound((f) => (f && f.q === q ? { q, rows: [...f.rows, ...r.rows], next: r.next } : f));
      else setMore((m) => ({ rows: [...(m?.rows ?? []), ...r.rows], next: r.next }));
    }
    setLoadingMore(false);
  }

  // Projecten op deze computer: zonder account de enige, met account om mee te nemen.
  const [local, setLocal] = useState<LocalProject[]>([]);
  const [localRows, setLocalRows] = useState<ProjectRow[]>([]);
  const loadLocal = useCallback(() => {
    void Promise.all([localProjects(), allLocalTakes()]).then(([list, takes]) => {
      setLocal(list);
      setLocalRows(
        list.map((p) => ({
          id: p.id,
          title: p.title,
          key: p.data.key,
          bpm: p.data.bpm ?? 92,
          bars: p.data.sections.reduce((n, x) => n + x.bars.length, 0),
          challenge: CHALLENGES.find((c) => c.id === p.challengeId)?.text[lang].title ?? null,
          takes: takes.filter((t) => t.songId === p.id).length,
          updatedAt: new Date(p.updatedAt).toISOString(),
          local: true,
        })),
      );
    });
  }, [lang]);
  useEffect(loadLocal, [loadLocal]);
  const last = parseLastProject(useSyncExternalStore(noSubscribe, lastProjectRaw, () => null));
  // Net overgenomen staat een project even in beide lijsten; de server wint.
  const projects = [...localRows.filter((l) => !serverProjects.some((p) => p.id === l.id)), ...serverProjects].sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
  const href = (p: ProjectRow) => (p.local ? localHref(p.id) : projectHref(p.id));

  // In de app vanaf 0.15.0: projecten zijn mappen op schijf (docs/projectmappen.md).
  const [folders, setFolders] = useState(false);
  const [where, setWhere] = useState<string | null>(null);
  const [recents, setRecents] = useState<(Recent & { here: boolean })[]>([]);
  const [folderErr, setFolderErr] = useState<string | null>(null);
  // Oude projecten die al in een map staan (en die map bestaat nog): niet meer bij de oude.
  const [movedHere, setMovedHere] = useState<Set<string>>(() => new Set());
  const loadFolders = useCallback(async () => {
    const list = recentProjects();
    const here = await projectFiles.exists(list.map((r) => r.file)).catch(() => list.map(() => true));
    setRecents(list.map((r, i) => ({ ...r, here: here[i] ?? false })));
    const moved = Object.entries(movedProjects());
    const still = await projectFiles.exists(moved.map(([, f]) => f)).catch(() => moved.map(() => false));
    setMovedHere(new Set(moved.filter((_, i) => still[i]).map(([id]) => id)));
  }, [setRecents, setMovedHere]);
  useEffect(() => {
    let live = true;
    void canUseFolders().then(async (ok) => {
      if (!ok || !live) return;
      setFolders(true);
      setWhere(await projectFiles.defaultDir().catch(() => null));
      if (live) await loadFolders();
    });
    return () => {
      live = false;
    };
  }, [loadFolders]);

  // Oude projecten naar een map (docs/projectmappen.md, stap 4).
  const [moving, setMoving] = useState<string | null>(null);
  const [moveMsg, setMoveMsg] = useState<string | null>(null);
  async function moveRows(rows: ProjectRow[]) {
    if (!where || moving) return;
    const notes: string[] = [];
    for (const [i, p] of rows.entries()) {
      setMoving(s.moveBusy(p.title, i + 1, rows.length));
      try {
        const r = await moveToFolder(p.id, !!p.local, where, (done, total) => setMoving(s.moveBusyTakes(p.title, done, total)));
        if (!r) notes.push(s.moveFailed(p.title));
        else if (r.missing > 0) notes.push(s.moveMissing(r.title, r.missing, r.takes));
      } catch (e) {
        notes.push(`${s.moveFailed(p.title)} ${String(e)}`);
      }
    }
    setMoving(null);
    setMoveMsg(notes.length ? notes.join(" ") : s.moveDone(rows.length));
    await loadFolders();
  }
  async function pickWhere() {
    const d = await projectFiles.pickFolder(s.fileChooseFolder).catch(() => null);
    if (d) setWhere(d);
  }
  async function openFile() {
    const f = await projectFiles.pickFile(s.fileOpenTitle).catch((e) => {
      setFolderErr(String(e));
      return null;
    });
    if (f) router.push(fileHref(f));
  }

  /** Zonder account maakt de browser het project zelf, op deze computer; in de app een map. */
  function createHere(e: React.FormEvent<HTMLFormElement>) {
    if (folders) {
      e.preventDefault();
      const form = formOf(e.currentTarget);
      const p = projectFromForm(form, lang);
      if (!p || !where) return;
      setFolderErr(null);
      void projectFiles
        .create(where, p.title, newProjectFile(p))
        .then((c) => router.push(fileHref(c.file)))
        .catch((err) => setFolderErr(String(err)));
      return;
    }
    e.preventDefault();
    const form = formOf(e.currentTarget);
    if (account) {
      // Bij je account, op de server.
      void api("/api/projects", { method: "POST", body: form })
        .then((r) => (r.ok ? (r.json() as Promise<{ id: string }>) : Promise.reject(new Error(String(r.status)))))
        .then((r) => router.push(projectHref(r.id)))
        .catch((err) => setFolderErr(String(err)));
      return;
    }
    const p = projectFromForm(form, lang);
    if (!p) return;
    void createLocalProject(p).then((id) => router.push(localHref(id)));
  }

  const [adopting, setAdopting] = useState(false);
  async function adoptAll() {
    setAdopting(true);
    for (const p of local) {
      const takes = await localTakes(p.id);
      const ok = await apiSend("/api/projects/adopt", "POST", {
        project: { id: p.id, title: p.title, challengeId: p.challengeId, data: p.data, createdAt: new Date(p.createdAt).toISOString(), updatedAt: new Date(p.updatedAt).toISOString() },
        takes,
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ ok: boolean }>) : { ok: false }))
        .then((r) => r.ok, () => false);
      // Het geluid blijft hier staan: daar zoekt het project het ook met een account.
      if (ok) await deleteLocalProject(p.id, true);
    }
    setAdopting(false);
    loadLocal();
    // De statische studio in de app heeft geen server-pagina om te verversen.
    if (STATIC_STUDIO) window.location.reload();
    else router.refresh();
  }

  // Alleen als dat project er nog is.
  // In de app met mappen gaan oude projecten niet meer open: alleen terug naar een map.
  const open = last && ((!folders && projects.some((p) => p.id === last.id)) || recents.some((r) => r.here && fileHref(r.file) === last.href)) ? last : null;
  // Projecten van de server zijn al gezocht; die van deze computer zoeken we hier.
  const shown = projects.filter((p) => !p.local || p.title.toLowerCase().includes(q.toLowerCase()));
  // In de app: wat al naar een map ging, staat bij Recent en niet meer hier.
  const older = folders ? shown.filter((p) => !movedHere.has(p.id)) : shown;


  // Kaarten: de projectmappen van deze computer (in de app), of de oude projecten (browser, dev).
  // Het project bovenaan (laatst geopend) staat niet nog eens in het raster.
  const recentShown = folders ? recents.filter((r) => r.title.toLowerCase().includes(q.toLowerCase()) && !(open && !q && fileHref(r.file) === open.href)) : [];
  const count = recentShown.length + older.length;
  const [creating, setCreating] = useState(false);
  const formOpen = creating || (count === 0 && !q);
  // De menubalk van macOS: File > New project en Open…, ook als je uit de studio komt (?new=1, ?open=1).
  const openFileRef = useRef(openFile);
  useEffect(() => {
    openFileRef.current = openFile;
  });
  useEffect(() => {
    setMenuOwner("projects", { "file:new": () => setCreating(true), "file:open": () => void openFileRef.current() });
    const p = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- eenmalig, uit het adres (File > New project)
    if (p.get("new")) setCreating(true);
    if (p.get("open")) void openFileRef.current();
    if (p.get("new") || p.get("open")) window.history.replaceState(null, "", "/studio");
    return () => dropMenuOwner("projects");
  }, []);
  /** Een korte datum: vandaag alleen de tijd, anders dag en maand. */
  const when = (iso: string) => {
    const d = new Date(iso);
    const loc = lang === "nl" ? "nl-NL" : "en-GB";
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString(loc, { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  };
  /** De map van een project, zonder het hele pad (dat staat in de tooltip). */
  const folderOf = (file: string) => file.replace(/[\\/][^\\/]+$/, "").split(/[\\/]/).pop() ?? file;
  const shortDir = (d: string | null) => (d ? d.split(/[\\/]/).filter(Boolean).slice(-2).join("/") : "...");
  const openPath = open?.href.startsWith("/studio/file?path=") ? decodeURIComponent(open.href.split("path=")[1] ?? "") : null;

  return (
    <div className={`studio ${hot.mapping ? "mapping" : ""}`}>
      <div className="appbar" data-tauri-drag-region>
        <Brand />
        <StudioMenus lang={lang} account={account} />
        <span className="ttl" data-tauri-drag-region>{s.dashboard}</span>
        <WindowChrome />
      </div>

      <div className="projects">
        <div className="pj-col">
          <header className="pj-head">
            <h1>{s.dashboard}</h1>
            <span className="pj-actions">
              {count > 6 && <input className="pj-search" placeholder={s.search} value={filter} onChange={(e) => setFilter(e.target.value)} />}
              {folders && <button className="b dark pj-btn" onClick={() => void openFile()}>{s.fileOpen}</button>}
              <DawprojectImport where={where} folders={!!folders} />
              <button className={`b pj-btn primary ${formOpen ? "on" : ""}`} onClick={() => setCreating((v) => !v)}>
                <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden><path d="M5 1v8M1 5h8" stroke="currentColor" strokeWidth="1.6" /></svg>
                {s.newProjectBtn}
              </button>
            </span>
          </header>

          {formOpen && (
            <form onSubmit={createHere} className="pj-new">
              <label className="pj-name">
                <input name="title" placeholder={s.untitled} maxLength={120} autoFocus />
                {/* De sporen waarmee de gekozen workspace begint (Voice-over: VO). */}
                <input type="hidden" name="starter" value={starter} />
              </label>
              <TemplateSelect value={tpl} onChange={pickTpl} />
              <label className="pj-rate" title={s.sampleRateHint}>
                <Select name="sampleRate" value={rate} onChange={(e) => setRate(e.target.value)}>
                  {PROJECT_RATES.map((r) => (
                    <option key={r} value={String(r)}>{(r / 1000).toLocaleString("en", { maximumFractionDigits: 1 })} kHz</option>
                  ))}
                </Select>
              </label>
              {folders && (
                <button type="button" className="pj-where" title={`${where ?? ""}\n${s.fileChange}`} onClick={() => void pickWhere()}>
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden><path d="M1.5 4.5v8h13v-7h-6l-1.5-1.5h-5.5z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
                  <bdi>{shortDir(where)}</bdi>
                </button>
              )}
              <button className="b on pj-btn" type="submit" disabled={folders && !where}>{s.create}</button>
              {folderErr && <p className="pj-err">{folderErr}</p>}
            </form>
          )}

          {open && (
            <Link className="pj-last" href={open.href}>
              <span className="pj-last-l">
                <small>{s.backTo}</small>
                <b>{open.title}</b>
                {open.info && (
                  <span className="pj-facts num">
                    <span>{open.info.key}</span>
                    <span>{open.info.bpm} bpm</span>
                    {open.info.rate && <span>{open.info.rate / 1000} kHz</span>}
                    <span>{open.info.tracks} {s.tracksCol.toLowerCase()}</span>
                    {openPath && folderOf(openPath) !== open.title && <span className="pj-dir" title={openPath}>{folderOf(openPath)}</span>}
                  </span>
                )}
              </span>
              <span className="b on pj-btn">{s.openProject}</span>
            </Link>
          )}

          {(moving || moveMsg) && <p className="note">{moving ?? moveMsg}</p>}
          {!account && !folders && (
            <div className="note guest">
              <p><b>{s.guestTitle}</b> {s.guestNote}</p>
              <Link className="b on" href="/login?next=/studio">{s.guestSignIn}</Link>
            </div>
          )}
          {account && !folders && local.length > 0 && (
            <p className="note">
              {s.localBanner(local.length)}{" "}
              <button className="b on" disabled={adopting} onClick={() => void adoptAll()}>{adopting ? s.adopting : s.adoptAll}</button>
            </p>
          )}

          {recentShown.length > 0 && (
            <div className="pj-grid">
              {recentShown.map((r) => {
                const card = (
                  <>
                    <b className="pj-t">{r.title}</b>
                    <span className="pj-m">
                      <span className="num">{when(r.openedAt)}</span>
                      {(!r.here || folderOf(r.file) !== r.title) && <span className="pj-dir" title={r.file}>{r.here ? folderOf(r.file) : s.fileGone}</span>}
                    </span>
                  </>
                );
                return (
                  <div key={r.file} className={`pj-card ${r.here ? "" : "gone"}`}>
                    {r.here ? <Link className="pj-hit" href={fileHref(r.file)}>{card}</Link> : <span className="pj-hit">{card}</span>}
                    <span className="pj-act">
                      {r.here ? (
                        <button className="b dark" title={s.fileReveal} onClick={() => void projectFiles.reveal(r.file)}>
                          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M1.5 4.5v8h13v-7h-6l-1.5-1.5h-5.5z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>
                        </button>
                      ) : (
                        <button className="b dark" title={s.fileForget} onClick={() => { forgetRecent(r.file); setRecents((l) => l.filter((x) => x.file !== r.file)); }}>×</button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {older.length > 0 && (
            <>
              {folders && (
                <div className="pj-sub">
                  <h2 title={s.fileOlderHint}>{s.fileOlder}</h2>
                  <button className="b dark" disabled={!!moving || !where} onClick={() => void moveRows(older)}>{s.moveAll}</button>
                </div>
              )}
              <div className="pj-grid">
                {older.map((p) => {
                  const card = (
                    <>
                      <b className="pj-t">{p.title}</b>
                      <span className="pj-m num">
                        <span>{when(p.updatedAt)}</span>
                        <span>{keyLabel(p.key)}</span>
                        <span>{p.bpm} bpm</span>
                        {p.takes > 0 && <span>{p.takes} takes</span>}
                      </span>
                    </>
                  );
                  return (
                    <div key={p.id} className={`pj-card ${folders ? "old" : ""}`}>
                      {folders ? <span className="pj-hit">{card}</span> : <Link className="pj-hit" href={href(p)}>{card}</Link>}
                      <span className="pj-act">
                        {folders && (
                          <button className="b dark" title={s.moveOne} disabled={!!moving || !where} onClick={() => void moveRows([p])}>⇥</button>
                        )}
                        <button
                          className="b dark"
                          title={s.deleteProject}
                          onClick={async () => {
                            if (!(await askConfirm(s.deleteProjectAsk(p.title), { danger: true, ok: s.askDelete, cancel: s.askCancel }))) return;
                            if (p.local) void deleteLocalProject(p.id).then(loadLocal);
                            else {
                              setGone((g) => new Set(g).add(p.id));
                              void api(`/api/songs/${p.id}`, { method: "DELETE" });
                            }
                          }}
                        >
                          ×
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {nextCursor && (
            <button className="b dark more" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? s.loadingMore : s.loadMore}
            </button>
          )}

          {/* De link naar de broncode moet zichtbaar blijven (AGPL). */}
          <footer className="pj-foot">
            <a className="pj-discord" href={DISCORD_URL} target="_blank" rel="noreferrer">
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden><path fill="currentColor" d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18 18 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.4C.6 9 -.2 13.5.2 18a19.8 19.8 0 0 0 6 3l1.3-2a12.7 12.7 0 0 1-2-1l.5-.4a14 14 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.7 19.7 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.6ZM8 15.3c-1.2 0-2.1-1.1-2.1-2.4S6.8 10.5 8 10.5s2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" /></svg>
              {s.joinDiscord}
            </a>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer">{s.sourceCode}</a>
            <a href={siteUrl("/devlog")}>Devlog</a>
          </footer>
        </div>
      </div>
    </div>
  );
}
