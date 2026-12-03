"use client";

// "Save as template..." in het titelmenu van de studio (Edit en Mix): een naam en een
// vinkje voor MIDI- en drumblokken (alleen als het project ze heeft).

import { askText, askTextCheck } from "./Dialog";
import { TPL } from "@/i18n/templates";
import { saveTemplate } from "@/lib/templates";
import type { SongData } from "@/lib/song";

export async function askSaveTemplate(song: SongData, title: string, notice: (msg: string) => void) {
  const blocks = Object.values(song.midiClips ?? {}).some((l) => l.length) || Object.values(song.drumClips ?? {}).some((l) => l.length);
  const opts = { title: TPL.saveTitle, ok: TPL.save, value: title };
  const r = blocks
    ? await askTextCheck("", { ...opts, check: TPL.withClips, checked: false })
    : await askText("", opts).then((text) => (text ? { text, checked: false } : null));
  if (!r) return;
  const t = saveTemplate(r.text, song, blocks && r.checked);
  notice(t ? TPL.saved(t.name) : TPL.full);
}
