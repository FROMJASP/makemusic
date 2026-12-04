// Spraak naar tekst (docs/stt.md): de commando's van de app (src-tauri/src/stt.rs) en wat het scherm met de zinnen doet.
// `transcriptInto` zet ze als alinea's met een plek (`attrs.at`, in maten) in een notitie, zodat een klik erheen springt
// en tijdens afspelen de zin van nu oplicht (notes.ts). Zonder React: scripts/verify-stt.ts.

import { emptyDoc, type Note, type PMNode } from "./notes";

export interface SttSegment {
  t0: number;
  t1: number;
  text: string;
}
export interface SttProgress {
  phase: "idle" | "download" | "transcribe" | "done" | "error";
  done: number;
  total: number;
  percent: number;
  error: string;
}

/** De notitie waar uitgeschreven tekst in komt. */
export const TRANSCRIPT_ID = "transcript";
export const TRANSCRIPT_NAME = "Transcript";

/** De zinnen als blokken: een kop met de naam van wat uitgeschreven is, dan per zin een alinea op zijn plek. */
export function transcriptBlocks(title: string, segments: readonly SttSegment[], barOf: (sec: number) => number): PMNode[] {
  const lines = segments.filter((s) => s.text.trim());
  if (!lines.length) return [];
  const at = (s: number) => Math.round(Math.max(0, barOf(s)) * 10000) / 10000;
  return [
    { type: "heading", attrs: { level: 3, at: at(lines[0].t0) }, content: [{ type: "text", text: title }] },
    ...lines.map((s) => ({ type: "paragraph", attrs: { at: at(s.t0) }, content: [{ type: "text", text: s.text.trim() }] })),
  ];
}

/** De blokken in de notitie Transcript (gemaakt als die er niet is), achteraan. Geeft de nieuwe lijst notities. */
export function transcriptInto(notes: readonly Note[], blocks: PMNode[]): Note[] {
  if (!blocks.length) return [...notes];
  const has = notes.find((n) => n.id === TRANSCRIPT_ID);
  if (!has) {
    return [...notes, { id: TRANSCRIPT_ID, name: TRANSCRIPT_NAME, doc: { type: "doc", content: blocks } }];
  }
  const cur = has.doc.content ?? [];
  // Een lege eerste alinea (een nieuwe notitie) telt niet.
  const keep = cur.length === 1 && cur[0].type === "paragraph" && !cur[0].content?.length ? [] : cur;
  return notes.map((n) => (n.id === TRANSCRIPT_ID ? { ...n, doc: { ...(n.doc ?? emptyDoc()), content: [...keep, ...blocks] } } : n));
}
