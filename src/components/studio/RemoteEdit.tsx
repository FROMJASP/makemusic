"use client";

// Een extra Edit- of Mix-venster (docs/vensters.md). Het project komt van het
// hoofdvenster; daarna is het hetzelfde Edit-venster, met eigen zoom, scroll,
// panelen en weergave. Bewerkingen gaan naar het hoofdvenster, dat opslaat en de
// undo bijhoudt.

import { useEffect, useState } from "react";
import type { Lang } from "@/i18n/dict";
import { FolderProject } from "@/lib/folderProject";
import { keepLayoutHere } from "@/lib/layout";
import { localBackend, serverBackend, type ProjectBackend } from "@/lib/projectStore";
import { setAudioSource } from "@/lib/takeStore";
import { trackPlace, winOf, type WinFull } from "@/lib/winLink";
import { EditWindow, type ChallengeInfo } from "./EditWindow";
import type { Account } from "./StudioMenus";
import { FollowerConn } from "./windowSync";

/** Wat een extra venster zelf mag: lezen. Opslaan doet het hoofdvenster. */
function readOnly(b: ProjectBackend, folder: boolean): ProjectBackend {
  const main = () => Promise.reject(new Error("Do this in the main window"));
  return {
    ...b,
    opened: undefined,
    flush: undefined,
    save: () => Promise.resolve(),
    // Een projectmap schrijft één bestand; dat doet alleen het hoofdvenster.
    ...(folder ? { addTake: main, deleteTake: main, putAudio: main, removeAudio: main, purgeAudio: main, nativeTake: undefined, engineTake: undefined, putVideo: undefined, saveBounce: undefined } : {}),
  };
}

export function RemoteEdit({ lang }: { lang: Lang }) {
  const [conn, setConn] = useState<FollowerConn | null>(null);
  const [full, setFull] = useState<WinFull | null>(null);
  const [backend, setBackend] = useState<ProjectBackend | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const song = q.get("song") ?? "";
    const win = winOf();
    if (!song || win === "main") return;
    // Panelen en weergave zijn van dit venster; de indeling van de computer blijft zoals hij is.
    keepLayoutHere();
    let got = false;
    const c = new FollowerConn(song, win, (f) => {
      got = true;
      setFull((prev) => prev ?? f);
    });
    void Promise.resolve().then(() => setConn(c));
    // Tot het hoofdvenster antwoordt (het laadt misschien nog).
    const again = setInterval(() => (got ? clearInterval(again) : c.send({ t: "hello", song, win })), 1000);
    const stopPlace = trackPlace(win);
    return () => {
      clearInterval(again);
      stopPlace();
      c.close();
    };
  }, []);

  useEffect(() => {
    if (!full || backend) return;
    let live = true;
    void (async () => {
      if (full.folder) {
        try {
          const p = await FolderProject.open(full.folder);
          setAudioSource(p.source);
          if (live) setBackend(readOnly(p.backend, true));
        } catch {
          if (live) setBackend(readOnly(localBackend, true));
        }
        return;
      }
      setBackend(readOnly(full.local ? localBackend : serverBackend, false));
    })();
    return () => {
      live = false;
    };
  }, [full, backend]);

  if (!conn || !full || !backend) return <div className="studio" />;
  const win = conn.win;
  // Een nieuw Mix-venster begint in de Mix.
  const data = { ...full.song.data, studio: { ...(full.song.data.studio ?? {}), view: win.startsWith("mix") ? ("mix" as const) : ("edit" as const) } };
  return (
    <EditWindow
      song={{ ...full.song, title: full.title, data }}
      takes={full.takes}
      lang={lang}
      challenge={full.challenge as ChallengeInfo | null}
      account={full.account as Account | null}
      local={full.local}
      backend={backend}
      follower={conn}
      followInit={full}
    />
  );
}
