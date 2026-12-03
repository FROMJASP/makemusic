// Een nieuw project uit het formulier van het Dashboard. Gedeeld door de server
// (met account) en de browser (zonder account), zodat beide hetzelfde maken.

import { bars, FREE_PROJECT, PROJECT_RATES, ProjectRate, SongData } from "@/lib/song";
import { keyFromId } from "@/lib/keys";
import { getChallenge } from "@/content/challenges";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { cleanTemplateData, songFromTemplate } from "@/lib/templateClean";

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
  // Het formulier vraagt alleen naam en samplerate; toonsoort, tempo en indeling
  // stel je in het project in (Jasper, 1-12-2026: "gewoon simpel houden").
  const template = String(form.get("template") ?? "empty");
  const rate = Number(form.get("sampleRate"));
  const sampleRate = (PROJECT_RATES as readonly number[]).includes(rate) ? (rate as ProjectRate) : 48000;
  const title = String(form.get("title") ?? "").trim() || (challenge ? challenge.text[lang].title : s.untitled);

  // Uit een template (src/lib/templateClean.ts): de sporen van de workspace tellen dan niet.
  const raw = form.get("templateData");
  if (typeof raw === "string" && raw) {
    let tpl = null;
    try {
      tpl = cleanTemplateData(JSON.parse(raw));
    } catch {}
    if (!tpl) return null;
    return { title: title.slice(0, 120), challengeId: FREE_PROJECT, data: songFromTemplate(tpl, { sampleRate }) };
  }

  const sections: SongData["sections"] =
    template === "empty"
      ? [{ id: "a", name: s.sectionA, bars: bars(16) }]
      : [
          { id: "verse", name: s.verse, bars: bars(8) },
          { id: "chorus", name: s.chorus, bars: bars(8) },
        ];
  // De sporen waarmee de gekozen workspace begint (Voice-over: één spoor VO).
  const starter = String(form.get("starter") ?? "").split("\n").map((n) => n.trim().slice(0, 60)).filter(Boolean).slice(0, 64);
  const data: SongData = {
    key,
    bpm,
    sampleRate,
    sections,
    tracks: starter.length
      ? starter.map((name) => ({ id: crypto.randomUUID(), name, channel: 0, armed: false }))
      : [{ id: crypto.randomUUID(), name: s.firstTrack, channel: 0, armed: false }],
    ...(challenge ? { questKeys: challenge.keySlots === 2 && second ? [key, second] : [key] } : {}),
  };
  return { title: title.slice(0, 120), challengeId: challenge?.id ?? FREE_PROJECT, data };
}
