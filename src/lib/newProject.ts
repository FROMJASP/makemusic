// Een nieuw project uit het formulier van het Dashboard. Gedeeld door de server
// (met account) en de browser (zonder account), zodat beide hetzelfde maken.

import { bars, FREE_PROJECT, SongData } from "@/lib/song";
import { keyFromId } from "@/lib/keys";
import { getChallenge } from "@/content/challenges";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";

export interface NewProject {
  title: string;
  challengeId: string;
  data: SongData;
}

/** Null als het formulier iets vraagt dat niet klopt (een majeur-challenge in mineur). */
export function projectFromForm(form: FormData, lang: Lang): NewProject | null {
  const s = STUDIO[lang];
  const key = keyFromId(String(form.get("key") ?? "")) ?? { tonic: "C", mode: "major" as const };
  const second = keyFromId(String(form.get("key2") ?? ""));
  const bpm = Math.max(30, Math.min(300, Math.round(Number(form.get("bpm")) || 92)));
  const challenge = getChallenge(String(form.get("challenge") ?? ""));
  if (challenge?.majorOnly && key.mode !== "major") return null;
  const template = String(form.get("template") ?? "verse-chorus");
  const title = String(form.get("title") ?? "").trim() || (challenge ? challenge.text[lang].title : s.untitled);

  const sections: SongData["sections"] =
    template === "empty"
      ? [{ id: "a", name: s.sectionA, bars: bars(16) }]
      : [
          { id: "verse", name: s.verse, bars: bars(8) },
          { id: "chorus", name: s.chorus, bars: bars(8) },
        ];
  const data: SongData = {
    key,
    bpm,
    sections,
    tracks: [{ id: crypto.randomUUID(), name: s.firstTrack, channel: 0, armed: false }],
    ...(challenge ? { questKeys: challenge.keySlots === 2 && second ? [key, second] : [key] } : {}),
  };
  return { title: title.slice(0, 120), challengeId: challenge?.id ?? FREE_PROJECT, data };
}
