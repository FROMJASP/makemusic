"use client";

// Het Edit-venster voor een project op deze computer: eerst het project en zijn
// opnames uit de browseropslag halen, dan gewoon de studio.

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Song, Take } from "@/db/schema";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { getChallenge } from "@/content/challenges";
import { localProject, localTakes } from "@/lib/projectStore";
import { OldProjectGate } from "./OldProjectGate";
import { EditWindow, type ChallengeInfo } from "./EditWindow";
import type { Account } from "./StudioMenus";

type Loaded = { song: Song; takes: Take[]; challenge: ChallengeInfo | null } | "missing" | null;

export function LocalStudio({ id, lang, account }: { id: string; lang: Lang; account: Account | null }) {
  const s = STUDIO[lang];
  const [loaded, setLoaded] = useState<Loaded>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([localProject(id), localTakes(id)]).then(([song, takes]) => {
      if (!live) return;
      if (!song) return setLoaded("missing");
      const c = getChallenge(song.challengeId);
      const keys = song.data.questKeys ?? [song.data.key];
      setLoaded({ song, takes, challenge: c ? { ...c.text[lang], constraints: c.constraints(keys[0], keys[1]) } : null });
    });
    return () => {
      live = false;
    };
  }, [id, lang]);

  if (loaded === null) return <div className="studio" />;
  if (loaded === "missing") {
    return (
      <div className="studio">
        <div className="dash">
          <section className="pane">
            <h2>{s.localMissing}</h2>
            <p className="hint">{s.localMissingHint}</p>
            <Link className="b on big" href="/studio">{s.dashboard}</Link>
          </section>
        </div>
      </div>
    );
  }
  return (
    <OldProjectGate id={id} title={loaded.song.title} local lang={lang}>
      <EditWindow song={loaded.song} takes={loaded.takes} lang={lang} challenge={loaded.challenge} account={account} local />
    </OldProjectGate>
  );
}
