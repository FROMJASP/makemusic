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

  /** Zonder account maakt de browser het project zelf, op deze computer. */
  function createHere(e: React.FormEvent<HTMLFormElement>) {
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
  const open = last && projects.some((p) => p.id === last.id) ? last : null;
  // Projecten van de server zijn al gezocht; die van deze computer zoeken we hier.
  const shown = projects.filter((p) => !p.local || p.title.toLowerCase().includes(q.toLowerCase()));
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
          <form action={account ? createProject : undefined} onSubmit={createHere} className="form">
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
            <button className="b on big" type="submit">{s.create}</button>
          </form>

        </section>

        <section className="pane recent">
          {open && (
            <Link className="backto" href={open.href}>
              <span className="arr">←</span>
              <span>
                <small>{s.backTo}</small>
                <b>{open.title}</b>
              </span>
            </Link>
          )}
          <div className="rh">
            <h2>{s.recent}</h2>
            <input className="search" placeholder={s.search} value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {!account && (
            <div className="note guest">
              <p>
                <b>{s.guestTitle}</b> {s.guestNote}
              </p>
              <Link className="b on" href="/login?next=/studio">{s.guestSignIn}</Link>
            </div>
          )}
          {account && local.length > 0 && (
            <p className="note">
              {s.localBanner(local.length)}{" "}
              <button className="b on" disabled={adopting} onClick={() => void adoptAll()}>{adopting ? s.adopting : s.adoptAll}</button>
            </p>
          )}
          {shown.length > 0 && (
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
                {shown.map((p) => (
                  <tr key={p.id} className={open?.id === p.id ? "open" : ""} onDoubleClick={() => router.push(href(p))}>
                    <td>
                      <Link href={href(p)}>{p.title}</Link>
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

      <div className="status num">
        <span>{s.projectCount(localRows.filter((l) => !firstPage.some((p) => p.id === l.id)).length + Math.max(0, total - gone.size))}</span>
        <span className="r">
          <a href={DISCORD_URL}>Discord</a> · <a href={SOURCE_URL}>{s.sourceCode}</a>
        </span>
      </div>
    </div>
  );
}
