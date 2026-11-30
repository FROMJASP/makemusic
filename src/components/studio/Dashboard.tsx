"use client";

// Het Dashboard van de studio, zoals het venster waarmee Pro Tools opent: links
// een nieuw project, rechts je recente projecten, en daaronder de challenges.
// Een challenge is gewoon een project met eisen erbij; die staan daarna in het
// Challenge-paneel van de studio.

import { Brand } from "@/components/Brand";
import { DISCORD_URL, SOURCE_URL } from "@/lib/links";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { ALL_KEYS, keyId } from "@/lib/keys";
import type { Key } from "@/lib/theory";
import { adoptLocalProject, createProject, deleteProject } from "@/app/(studio)/studio/actions";
import { CHALLENGES } from "@/content/challenges";
import { projectFromForm } from "@/lib/newProject";
import { allLocalTakes, createLocalProject, deleteLocalProject, localProjects, localTakes, type LocalProject } from "@/lib/projectStore";
import { StudioMenus, type Account } from "./StudioMenus";
import { WindowChrome } from "./WindowChrome";
import { useHotkeys } from "./Hotkeys";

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

export function Dashboard({ lang, projects: serverProjects, challenges, account }: { lang: Lang; projects: ProjectRow[]; challenges: ChallengeRow[]; account: Account | null }) {
  const s = STUDIO[lang];
  const router = useRouter();
  const hot = useHotkeys();
  const keyLabel = (k: Key) => `${k.tonic} ${k.mode === "major" ? s.major : s.minor}`;
  const [filter, setFilter] = useState("");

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

  const shown = projects.filter((p) => p.title.toLowerCase().includes(filter.trim().toLowerCase()));
  const date = (iso: string) =>
    new Date(iso).toLocaleString(lang === "nl" ? "nl-NL" : "en-GB", { dateStyle: "medium", timeStyle: "short" });

  const options = (majorOnly = false) =>
    ALL_KEYS.filter((k) => !majorOnly || k.mode === "major").map((k) => (
      <option key={keyId(k)} value={keyId(k)}>{keyLabel(k)}</option>
    ));
  const keyOptions = options();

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
              <span>{s.key}</span>
              <select name="key" defaultValue="C-major">{keyOptions}</select>
            </label>
            <label>
              <span>{s.tempo}</span>
              <input name="bpm" type="number" min={30} max={300} defaultValue={92} />
            </label>
            <label>
              <span>{s.layout}</span>
              <select name="template" defaultValue="verse-chorus">
                <option value="verse-chorus">{s.layoutVerseChorus}</option>
                <option value="empty">{s.layoutEmpty}</option>
              </select>
            </label>
            <button className="b on big" type="submit">{s.create}</button>
          </form>

          <h2 className="gap">{s.challenges}</h2>
          <p className="hint">{s.challengesHint}</p>
          <div className="challenges">
            {challenges.map((c) => (
              <form key={c.id} action={account ? createProject : undefined} onSubmit={createHere} className="challenge">
                <input type="hidden" name="challenge" value={c.id} />
                <input type="hidden" name="template" value="verse-chorus" />
                <div className="ct">
                  <b>{c.title}</b>
                  <span>{c.brief}</span>
                </div>
                <div className="cf">
                  <select name="key" defaultValue="C-major" title={c.keySlots === 2 ? s.fromKey : s.key}>{options(c.majorOnly)}</select>
                  {c.keySlots === 2 && (
                    <>
                      <span className="arrow">→</span>
                      <select name="key2" defaultValue="D-major" title={s.toKey}>{keyOptions}</select>
                    </>
                  )}
                  <button className="b" type="submit">{s.begin}</button>
                </div>
              </form>
            ))}
          </div>
        </section>

        <section className="pane recent">
          <div className="rh">
            <h2>{s.recent}</h2>
            <input className="search" placeholder={s.search} value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {!account && (
            <p className="note">
              {s.guestNote} <Link href="/login?next=/studio">{s.signIn}</Link>
            </p>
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
                  <tr key={p.id} onDoubleClick={() => router.push(href(p))}>
                    <td>
                      <Link href={href(p)}>{p.title}</Link>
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
                        onClick={() => {
                          if (!window.confirm(s.deleteProjectAsk(p.title))) return;
                          if (p.local) void deleteLocalProject(p.id).then(loadLocal);
                          else void deleteProject(p.id);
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
        </section>
      </div>

      <div className="status num">
        <span>{s.projectCount(projects.length)}</span>
        <span className="r">
          <a href={DISCORD_URL}>Discord</a> · <a href={SOURCE_URL}>{s.sourceCode}</a>
        </span>
      </div>
    </div>
  );
}
