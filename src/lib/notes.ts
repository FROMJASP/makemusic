// Notities in een project (lyrics, scripts, aantekeningen; docs/notes.md). Een notitie is een
// ProseMirror-document (JSON, zoals Tiptap het geeft). Een blok bovenaan het document kan aan een
// plek in het stuk hangen (`attrs.at`, in maten zoals regions): klik springt erheen en tijdens
// afspelen licht het stuk op dat nu aan de beurt is (teleprompter). Geen React hier, zodat het
// rekenwerk na te rekenen is (scripts/verify-notes.ts).

export interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}
export interface Note {
  id: string;
  name: string;
  doc: PMNode;
}

export const emptyDoc = (): PMNode => ({ type: "doc", content: [{ type: "paragraph" }] });

/** De notities van een project; zonder een lege "Lyrics" (die pas bewaard wordt als je typt). */
export function notesOf(d: { notes?: Note[] }): Note[] {
  return d.notes?.length ? d.notes : [{ id: "lyrics", name: "Lyrics", doc: emptyDoc() }];
}

export const MAX_NOTES = 50;
/** Alleen wat klopt: een oud of vreemd bestand mag niets stukmaken. */
export function cleanNotes(x: unknown): Note[] {
  if (!Array.isArray(x)) return [];
  const seen = new Set<string>();
  const out: Note[] = [];
  for (const n of x) {
    if (!n || typeof n !== "object") continue;
    const o = n as Partial<Note>;
    const id = typeof o.id === "string" && o.id ? o.id : `n${out.length}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const doc = o.doc && typeof o.doc === "object" && (o.doc as PMNode).type === "doc" ? (o.doc as PMNode) : emptyDoc();
    out.push({ id, name: typeof o.name === "string" && o.name.trim() ? o.name.slice(0, 80) : "Notes", doc });
    if (out.length >= MAX_NOTES) break;
  }
  return out;
}

export interface NoteAnchor {
  /** Het blok bovenaan het document (index in `doc.content`). */
  index: number;
  /** Plek in maten (vanaf 0). */
  at: number;
}
export function anchorOf(n: PMNode | undefined): number | null {
  const v = n?.attrs?.at;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}
/** De blokken die aan een plek hangen, in documentvolgorde. */
export function anchorsOf(doc: PMNode): NoteAnchor[] {
  const out: NoteAnchor[] = [];
  (doc.content ?? []).forEach((b, index) => {
    const at = anchorOf(b);
    if (at != null) out.push({ index, at });
  });
  return out;
}

/**
 * Wat nu aan de beurt is: het blok met de laatste plek die al voorbij is, tot het volgende
 * blok met een plek (`to` is exclusief; -1 = tot het eind). Plekken hoeven niet op volgorde te
 * staan: de grootste plek die al voorbij is wint. Null als nog niets aan de beurt was.
 */
export function sectionAt(anchors: NoteAnchor[], bar: number, blocks: number): { from: number; to: number } | null {
  let best: NoteAnchor | null = null;
  for (const a of anchors) if (a.at <= bar + 1e-6 && (!best || a.at >= best.at)) best = a;
  if (!best) return null;
  const next = anchors.find((a) => a.index > best!.index);
  return { from: best.index, to: next ? next.index : blocks };
}

// ---- als platte tekst (DAWproject, kopiëren)

const textOf = (n: PMNode): string => (n.type === "text" ? n.text ?? "" : n.type === "hardBreak" ? "\n" : (n.content ?? []).map(textOf).join(""));

/** Een document als eenvoudige Markdown. */
export function docToText(doc: PMNode): string {
  const lines: string[] = [];
  const block = (n: PMNode, prefix = "") => {
    switch (n.type) {
      case "heading":
        lines.push(`${"#".repeat(Math.min(3, Number(n.attrs?.level) || 1))} ${textOf(n)}`);
        break;
      case "bulletList":
        for (const li of n.content ?? []) item(li, `${prefix}- `, prefix);
        break;
      case "orderedList":
        (n.content ?? []).forEach((li, i) => item(li, `${prefix}${i + 1}. `, prefix));
        break;
      case "taskList":
        for (const li of n.content ?? []) item(li, `${prefix}- [${li.attrs?.checked ? "x" : " "}] `, prefix);
        break;
      case "blockquote":
        for (const c of n.content ?? []) lines.push(`> ${textOf(c)}`);
        break;
      case "horizontalRule":
        lines.push("---");
        break;
      default:
        lines.push(prefix + textOf(n));
    }
  };
  const item = (li: PMNode, head: string, prefix: string) => {
    const [first, ...rest] = li.content ?? [];
    lines.push(head + (first ? textOf(first) : ""));
    for (const r of rest) block(r, prefix + "  ");
  };
  for (const b of doc.content ?? []) block(b);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const para = (t: string): PMNode => (t ? { type: "paragraph", content: [{ type: "text", text: t }] } : { type: "paragraph" });

/** Platte tekst (of eenvoudige Markdown) als document: een regel per blok. */
export function textToDoc(text: string): PMNode {
  const content: PMNode[] = [];
  const push = (list: string, item: PMNode) => {
    const last = content[content.length - 1];
    if (last?.type === list) last.content!.push(item);
    else content.push({ type: list, content: [item] });
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/\s+$/, "");
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) content.push({ type: "heading", attrs: { level: m[1].length }, content: m[2] ? [{ type: "text", text: m[2] }] : undefined });
    else if ((m = /^\s*[-*]\s+\[([ xX])\]\s?(.*)$/.exec(line))) push("taskList", { type: "taskItem", attrs: { checked: m[1] !== " " }, content: [para(m[2])] });
    else if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) push("bulletList", { type: "listItem", content: [para(m[1])] });
    else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) push("orderedList", { type: "listItem", content: [para(m[1])] });
    else if ((m = /^>\s?(.*)$/.exec(line))) {
      const last = content[content.length - 1];
      if (last?.type === "blockquote") last.content!.push(para(m[1]));
      else content.push({ type: "blockquote", content: [para(m[1])] });
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) content.push({ type: "horizontalRule" });
    else content.push(para(line));
  }
  // Lege regels aan begin en eind weg.
  while (content.length > 1 && content[0].type === "paragraph" && !content[0].content) content.shift();
  while (content.length > 1 && content[content.length - 1].type === "paragraph" && !content[content.length - 1].content) content.pop();
  return { type: "doc", content: content.length ? content : [para("")] };
}

/** Alle notities als één tekst (DAWproject `Comment`). Leeg als er niets geschreven is. */
export function notesToText(notes: Note[]): string {
  const parts = notes.map((n) => ({ n, t: docToText(n.doc) })).filter((x) => x.t);
  if (!parts.length) return "";
  if (parts.length === 1 && notes.length === 1) return `## ${parts[0].n.name}\n\n${parts[0].t}`;
  return parts.map((x) => `## ${x.n.name}\n\n${x.t}`).join("\n\n");
}
/** Terug uit `notesToText`: een notitie per "## Naam". Tekst zonder kopjes wordt één notitie "Notes". */
export function textToNotes(text: string): Note[] {
  const t = text.trim();
  if (!t) return [];
  const chunks = t.split(/^## (.+)$/m);
  const out: Note[] = [];
  if (chunks[0].trim()) out.push({ id: "imported", name: "Notes", doc: textToDoc(chunks[0].trim()) });
  for (let i = 1; i < chunks.length; i += 2) out.push({ id: `imported${i}`, name: chunks[i].trim().slice(0, 80) || "Notes", doc: textToDoc(chunks[i + 1]?.trim() ?? "") });
  return out;
}

/** Een nieuwe id die nog niet bestaat. */
export function newNoteId(notes: Note[]): string {
  let i = notes.length + 1;
  while (notes.some((n) => n.id === `note${i}`)) i++;
  return `note${i}`;
}
