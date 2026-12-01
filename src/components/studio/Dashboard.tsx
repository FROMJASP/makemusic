"use client";

// Projects: het venster waarmee de app opent, zoals in Pro Tools: links een nieuw
// project, rechts je projecten. Het project dat je net open had staat bovenaan,
// met een knop terug. Challenges staan er voorlopig niet in (Jasper, 30-11-2026);
// projecten die er al een hebben houden hun Challenge-paneel.

import { Select } from "./Select";
import { askConfirm } from "./Dialog";
import { Brand } from "@/components/Brand";
import { DISCORD_URL, SOURCE_URL } from "@/lib/links";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

const noSubscribe = () => () => {};
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import type { Key } from "@/lib/theory";
import { adoptLocalProject, createProject, deleteProject } from "@/app/(studio)/studio/actions";
import { CHALLENGES } from "@/content/challenges";
import { projectFromForm } from "@/lib/newProject";
import { PROJECT_RATES } from "@/lib/song";
import { canUseFolders, projectFiles } from "@/lib/projectFiles";
import { newProjectFile } from "@/lib/folderProject";
import { fileHref, forgetRecent, recentProjects, type Recent } from "@/lib/recentProjects";
import { movedProjects, moveToFolder } from "@/lib/moveToFolder";
import { allLocalTakes, createLocalProject, deleteLocalProject, localProjects, localTakes, type LocalProject } from "@/lib/projectStore";
import { StudioMenus, type Account } from "./StudioMenus";
import { WindowChrome } from "./WindowChrome";
import { useHotkeys } from "./Hotkeys";
import { lastProjectRaw, parseLastProject } from "@/lib/lastProject";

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

export function Dashboard({ lang, projects: firstPage, next: firstNext = null, total = 0, account }: { lang: Lang; projects: ProjectRow[]; next?: { at: string; id: string } | null; total?: number; account: Account | null }) {
  const s = STUDIO[lang];
  const router = useRouter();
  const hot = useHotkeys();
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
      void fetch(`/api/projects?q=${encodeURIComponent(q)}`)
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
    const r = (await fetch(u).then((x) => (x.ok ? x.json() : null)).catch(() => null)) as { rows: ProjectRow[]; next: Next } | null;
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
  const href = (p: ProjectRow) => (p.local ? `/studio/local/${p.id}` : `/studio/${p.id}`);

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
      const form = new FormData(e.currentTarget);
      const p = projectFromForm(form, lang);
      if (!p || !where) return;
      setFolderErr(null);
      void projectFiles
        .create(where, p.title, newProjectFile(p))
        .then((c) => router.push(fileHref(c.file)))
        .catch((err) => setFolderErr(String(err)));
      return;
    }
    if (account) return;
    e.preventDefault();
    const p = projectFromForm(new FormData(e.currentTarget), lang);
    if (!p) return;
    void createLocalProject(p).then((id) => router.push(`/studio/local/${id}`));
  }

  const [adopting, setAdopting] = useState(false);
  async function adoptAll() {
    setAdopting(true);
    for (const p of local) {
      const takes = await localTakes(p.id);
      const ok = await adoptLocalProject(
        { id: p.id, title: p.title, challengeId: p.challengeId, data: p.data, createdAt: new Date(p.createdAt).toISOString(), updatedAt: new Date(p.updatedAt).toISOString() },
        takes,
      );
      // Het geluid blijft hier staan: daar zoekt het project het ook met een account.
      if (ok) await deleteLocalProject(p.id, true);
    }
    setAdopting(false);
    loadLocal();
    router.refresh();
  }

  // Alleen als dat project er nog is.
  // In de app met mappen gaan oude projecten niet meer open: alleen terug naar een map.
  const open = last && ((!folders && projects.some((p) => p.id === last.id)) || recents.some((r) => r.here && fileHref(r.file) === last.href)) ? last : null;
  // Projecten van de server zijn al gezocht; die van deze computer zoeken we hier.
  const shown = projects.filter((p) => !p.local || p.title.toLowerCase().includes(q.toLowerCase()));
  // In de app: wat al naar een map ging, staat bij Recent en niet meer hier.
  const older = folders ? shown.filter((p) => !movedHere.has(p.id)) : shown;
  const date = (iso: string) =>
    new Date(iso).toLocaleString(lang === "nl" ? "nl-NL" : "en-GB", { dateStyle: "medium", timeStyle: "short" });


  return (
    <div className={`studio ${hot.mapping ? "mapping" : ""}`}>
      <div className="appbar" data-tauri-drag-region>
        <Brand />
        <StudioMenus lang={lang} account={account} />
        <span className="ttl" data-tauri-drag-region>{s.dashboard}</span>
        <WindowChrome />
      </div>

      <div className="dash">
        <section className="pane create">
          <h2>{s.newProject}</h2>
          <form action={account && !folders ? createProject : undefined} onSubmit={createHere} className="form">
            <label>
              <span>{s.projectName}</span>
              <input name="title" placeholder={s.untitled} maxLength={120} autoFocus />
            </label>
            <label>
              <span>{s.sampleRate}</span>
              <Select name="sampleRate" defaultValue="48000">
                {PROJECT_RATES.map((r) => (
                  <option key={r} value={String(r)}>{(r / 1000).toLocaleString("en", { maximumFractionDigits: 1 })} kHz</option>
                ))}
              </Select>
            </label>
            <p className="hint">{s.sampleRateHint}</p>
            {folders && (
              <div className="where">
                <span>{s.fileWhere}</span>
                <span className="path" title={where ?? ""}><bdi>{where ?? "..."}</bdi></span>
                <button type="button" className="b dark" onClick={() => void pickWhere()}>{s.fileChange}</button>
              </div>
            )}
            {folderErr && <p className="hint err">{folderErr}</p>}
            <button className="b on big" type="submit" disabled={folders && !where}>{s.create}</button>
          </form>

          <div className="community">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><path fill="currentColor" d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18 18 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.4C.6 9 -.2 13.5.2 18a19.8 19.8 0 0 0 6 3l1.3-2a12.7 12.7 0 0 1-2-1l.5-.4a14 14 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.7 19.7 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.6ZM8 15.3c-1.2 0-2.1-1.1-2.1-2.4S6.8 10.5 8 10.5s2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" /></svg>
            <div>
              <b>{s.communityTitle}</b>
              <p>{s.communityBody}</p>
              <span className="links">
                <a className="b on" href={DISCORD_URL} target="_blank" rel="noreferrer">{s.joinDiscord}</a>
                <a href={SOURCE_URL} target="_blank" rel="noreferrer">{s.sourceCode}</a>
                <Link href="/devlog">Devlog</Link>
              </span>
            </div>
          </div>
        </section>

        <section className="pane recent">
          {open && (
            <Link className="backto" href={open.href}>
              <span className="arr">←</span>
              <span className="bt">
                <small>{s.backTo}</small>
                <b>{open.title}</b>
                {open.info && (
                  <span className="facts num">
                    <span><i>{s.keyCol}</i>{open.info.key}</span>
                    <span><i>{s.tempo}</i>{open.info.bpm} bpm</span>
                    {open.info.rate && <span><i>{s.sampleRateCol}</i>{open.info.rate / 1000} kHz</span>}
                    <span><i>{s.barsCol}</i>{open.info.bars}</span>
                    <span><i>{s.tracksCol}</i>{open.info.tracks}</span>
                  </span>
                )}
                {open.href.startsWith("/studio/file?path=") && (
                  <small className="where" title={decodeURIComponent(open.href.split("path=")[1] ?? "")}>
                    <bdi>{decodeURIComponent(open.href.split("path=")[1] ?? "")}</bdi>
                  </small>
                )}
              </span>
              <span className="go">{s.openProject}</span>
            </Link>
          )}
          <div className="rh">
            <h2>{s.recent}</h2>
            <span className="rhr">
              {folders && <button className="b dark" onClick={() => void openFile()}>{s.fileOpen}</button>}
              <input className="search" placeholder={s.search} value={filter} onChange={(e) => setFilter(e.target.value)} />
            </span>
          </div>
          {folders && recents.length > 0 && (
            <table className="recents">
              <tbody>
                {recents
                  .filter((r) => r.title.toLowerCase().includes(q.toLowerCase()))
                  .map((r) => (
                    <tr key={r.file} className={r.here ? "" : "gone"} onDoubleClick={() => r.here && router.push(fileHref(r.file))}>
                      <td>
                        {r.here ? <Link href={fileHref(r.file)}>{r.title}</Link> : <span>{r.title}</span>}
                        <small className="path" title={r.file}>{r.here ? r.file : s.fileGone}</small>
                      </td>
                      <td className="num">{date(r.openedAt)}</td>
                      <td className="act">
                        {r.here ? (
                          <button className="b dark" title={s.fileReveal} onClick={() => void projectFiles.reveal(r.file)}>⌕</button>
                        ) : (
                          <button
                            className="b dark"
                            title={s.fileForget}
                            onClick={() => {
                              forgetRecent(r.file);
                              setRecents((l) => l.filter((x) => x.file !== r.file));
                            }}
                          >
                            ×
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          {folders && older.length > 0 && (
            <div className="older">
              <h3>{s.fileOlder}</h3>
              <button className="b dark" disabled={!!moving || !where} onClick={() => void moveRows(older)}>{s.moveAll}</button>
            </div>
          )}
          {folders && older.length > 0 && <p className="hint olderhint">{s.fileOlderHint}</p>}
          {folders && (moving || moveMsg) && <p className="note">{moving ?? moveMsg}</p>}
          {/* Bij projectmappen gaat er niets naar een account; dan geen uitleg over accounts. */}
          {!account && !folders && (
            <div className="note guest">
              <p>
                <b>{s.guestTitle}</b> {s.guestNote}
              </p>
              <Link className="b on" href="/login?next=/studio">{s.guestSignIn}</Link>
            </div>
          )}
          {account && !folders && local.length > 0 && (
            <p className="note">
              {s.localBanner(local.length)}{" "}
              <button className="b on" disabled={adopting} onClick={() => void adoptAll()}>{adopting ? s.adopting : s.adoptAll}</button>
            </p>
          )}
          {older.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>{s.projectName}</th>
                  <th>{s.key}</th>
                  <th className="n">{s.tempo}</th>
                  <th className="n">{s.barsCol}</th>
                  <th className="n">Takes</th>
                  <th>{s.modified}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {older.map((p) => (
                  <tr key={p.id} className={open?.id === p.id ? "open" : ""} onDoubleClick={() => !folders && router.push(href(p))}>
                    <td>
                      {folders ? <span>{p.title}</span> : <Link href={href(p)}>{p.title}</Link>}
                      {open?.id === p.id && <small className="isopen">{s.lastOpen}</small>}
                      {p.challenge && <small>{p.challenge}</small>}
                      {p.local && account && <small className="here">{s.onThisComputer}</small>}
                    </td>
                    <td>{keyLabel(p.key)}</td>
                    <td className="n num">{p.bpm}</td>
                    <td className="n num">{p.bars}</td>
                    <td className="n num">{p.takes}</td>
                    <td className="num">{date(p.updatedAt)}</td>
                    <td className="act">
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
                            void deleteProject(p.id);
                          }
                        }}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {nextCursor && (
            <button className="b dark more" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? s.loadingMore : s.loadMore}
            </button>
          )}
        </section>
      </div>

    </div>
  );
}
