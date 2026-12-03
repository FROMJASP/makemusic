"use client";

// Een .dawproject openen als nieuw project (docs/dawproject.md): de knop op Projects, File > Import
// DAWproject… in de menubalk van macOS, of het bestand op Projects slepen. Na afloop een korte
// samenvatting (welke sporen, wat ontbrak) in een eigen dialoog.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { dropMenuOwner, setMenuOwner } from "@/lib/appMenu";
import { exportDawproject, fileBytes, importDawproject, importSummary, pickDawproject } from "@/lib/dawprojectIO";
import { fileHref } from "@/lib/recentProjects";
import { localHref } from "@/lib/studioHref";
import { DAWP } from "@/i18n/dawproject";
import { askConfirm } from "./Dialog";

export function DawprojectImport({ where, folders }: { where: string | null; folders: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const waiting = useRef<((f: File | null) => void) | null>(null);

  const run = async (src: { name: string; bytes: Uint8Array } | null) => {
    if (!src) return;
    setBusy(DAWP.reading);
    try {
      const r = await importDawproject(src, folders ? where : null, { file: fileHref, local: localHref }, (done, total) => setBusy(DAWP.copying(done, total)));
      setBusy(null);
      const open = await askConfirm(importSummary(r.report), { title: r.report.from ? DAWP.importedFrom(r.report.from) : DAWP.imported, ok: DAWP.open, cancel: DAWP.close });
      if (open) router.push(r.href);
    } catch (e) {
      setBusy(null);
      await askConfirm(String((e as Error)?.message ?? e), { title: DAWP.failed, ok: "OK", cancel: DAWP.close });
    }
  };
  const pick = () =>
    void pickDawproject(
      () =>
        new Promise<File | null>((resolve) => {
          waiting.current = resolve;
          input.current?.click();
        }),
    ).then(run);
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });

  useEffect(() => {
    setMenuOwner("dawproject", { "file:importDaw": () => pickRef.current() });
    const p = new URLSearchParams(window.location.search);
    if (p.get("importDaw")) {
      window.history.replaceState(null, "", "/studio");
      pickRef.current();
    }
    // Slepen: een .dawproject ergens op Projects loslaten.
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const f = [...(e.dataTransfer?.files ?? [])].find((x) => /\.dawproject$/i.test(x.name));
      if (!f) return;
      e.preventDefault();
      void fileBytes(f).then(run);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      dropMenuOwner("dawproject");
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <button className="b dark pj-btn" disabled={!!busy || (folders && !where)} title={DAWP.hint} onClick={pick}>
        {busy ?? DAWP.button}
      </button>
      <input
        ref={input}
        type="file"
        accept=".dawproject"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = "";
          waiting.current?.(f);
          waiting.current = null;
        }}
      />
    </>
  );
}

/** File > Export as DAWproject… (Edit en Mix): een map kiezen, schrijven, en in een melding wat niet meeging. */
export async function exportDawprojectNow(title: string, data: import("@/lib/song").SongData, takes: readonly import("@/db/schema").Take[], notice: (msg: string) => void) {
  try {
    const r = await exportDawproject({ title, data, takes, pickTitle: DAWP.pickFolder });
    if (r) notice(DAWP.exported(r.where) + (r.notes.length ? DAWP.notIncluded(r.notes) : ""));
  } catch (e) {
    notice(`${DAWP.exportFailed} ${String((e as Error)?.message ?? e)}`);
  }
}
