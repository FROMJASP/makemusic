"use client";

// Projecten van voor de projectmappen (browseropslag of account). In de app met
// mappen (vanaf 0.15.0) gaan ze niet meer open: eerst naar een map, dan verder
// (docs/projectmappen.md, stap 5). Elders (dev, mini, oude apps) zoals vroeger.

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { canUseFolders, projectFiles } from "@/lib/projectFiles";
import { moveToFolder } from "@/lib/moveToFolder";
import { fileHref } from "@/lib/recentProjects";

export function OldProjectGate({ id, title, local, lang, children }: { id: string; title: string; local: boolean; lang: Lang; children: ReactNode }) {
  const s = STUDIO[lang];
  const router = useRouter();
  const [mode, setMode] = useState<"wait" | "old" | "folders">("wait");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void canUseFolders().then((ok) => live && setMode(ok ? "folders" : "old"));
    return () => {
      live = false;
    };
  }, []);

  if (mode === "wait") return <div className="studio" />;
  if (mode === "old") return <>{children}</>;

  async function move() {
    setErr(null);
    try {
      const where = await projectFiles.defaultDir();
      setBusy(s.moveBusy(title, 1, 1));
      const r = await moveToFolder(id, local, where, (done, total) => setBusy(s.moveBusyTakes(title, done, total)));
      if (!r) throw new Error(s.moveFailed(title));
      router.replace(fileHref(r.file));
    } catch (e) {
      setBusy(null);
      setErr(String(e));
    }
  }

  return (
    <div className="studio">
      <div className="dash">
        <section className="pane">
          <h2>{s.oldTitle}</h2>
          <p className="hint">{s.oldHint}</p>
          {busy && <p className="note">{busy}</p>}
          {err && <p className="hint err">{err}</p>}
          <p>
            <button className="b on big" disabled={!!busy} onClick={() => void move()}>{s.oldMove}</button>{" "}
            <Link className="b dark big" href="/studio">{s.dashboard}</Link>
          </p>
        </section>
      </div>
    </div>
  );
}
