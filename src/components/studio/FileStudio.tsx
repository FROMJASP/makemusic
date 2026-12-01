"use client";

// Het Edit-venster voor een project uit een map op schijf (docs/projectmappen.md).
// Opent het projectbestand, kijkt of een andere computer het open heeft (het slot),
// ververst het slot elke minuut en laat het geluid uit de map komen.

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { getChallenge } from "@/content/challenges";
import { FolderProject } from "@/lib/folderProject";
import { canUseFolders, projectFiles } from "@/lib/projectFiles";
import { forgetRecent, rememberRecent } from "@/lib/recentProjects";
import { setAudioSource } from "@/lib/takeStore";
import { askConfirm } from "./Dialog";
import { EditWindow } from "./EditWindow";
import type { Account } from "./StudioMenus";

type State = { p: FolderProject } | { error: "app" | "missing" | "newer" | "other" | "cancelled" } | null;

export function FileStudio({ path, lang, account }: { path: string; lang: Lang; account: Account | null }) {
  const s = STUDIO[lang];
  const [state, setState] = useState<State>(null);

  useEffect(() => {
    let live = true;
    let opened: FolderProject | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    void (async () => {
      if (!(await canUseFolders())) return live && setState({ error: "app" });
      let p: FolderProject;
      try {
        p = await FolderProject.open(path);
      } catch (e) {
        if (String(e).includes("newer")) return live && setState({ error: "newer" });
        forgetRecent(path);
        return live && setState({ error: "missing" });
      }
      const lock = await projectFiles.lockState(p.dir).catch(() => ({ state: "free" as const }));
      if (lock.state === "other") {
        const ok = await askConfirm(s.fileLockedAsk(lock.computer, Math.max(1, Math.round(lock.age / 60))), { ok: s.fileOpenAnyway, cancel: s.askCancel });
        if (!ok) return live && setState({ error: "cancelled" });
      }
      if (!live) return;
      opened = p;
      await projectFiles.lock(p.dir).catch(() => {});
      timer = setInterval(() => void projectFiles.lock(p.dir).catch(() => {}), 60_000);
      setAudioSource(p.source);
      rememberRecent(path, p.title);
      setState({ p });
    })();
    const release = () => {
      if (opened) void projectFiles.unlock(opened.dir).catch(() => {});
    };
    window.addEventListener("pagehide", release);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("pagehide", release);
      release();
      setAudioSource(null);
    };
  }, [path, s]);

  if (state === null) return <div className="studio" />;
  if ("error" in state) {
    const [title, hint] =
      state.error === "app" ? [s.fileNeedsApp, s.fileNeedsAppHint]
      : state.error === "newer" ? [s.fileNewer, s.fileNewerHint]
      : state.error === "cancelled" ? [s.fileNotOpened, ""]
      : [s.fileMissing, s.fileMissingHint];
    return (
      <div className="studio">
        <div className="dash">
          <section className="pane">
            <h2>{title}</h2>
            {hint && <p className="hint">{hint}</p>}
            <Link className="b on big" href="/studio">{s.dashboard}</Link>
          </section>
        </div>
      </div>
    );
  }
  const song = state.p.song();
  const c = getChallenge(song.challengeId);
  const keys = song.data.questKeys ?? [song.data.key];
  const challenge = c ? { ...c.text[lang], constraints: c.constraints(keys[0], keys[1]) } : null;
  return <EditWindow key={path} song={song} takes={state.p.takes()} lang={lang} challenge={challenge} account={account} local backend={state.p.backend} />;
}
