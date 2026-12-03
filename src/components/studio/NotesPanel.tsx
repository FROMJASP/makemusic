"use client";
// Het Notes-paneel (docs/notes.md): notities bij het project (lyrics, script, aantekeningen) met
// een editor zoals Notion. Een blok kan aan een plek in het stuk hangen; tijdens afspelen licht het
// stuk op dat aan de beurt is, en de leesstand (Prompter) toont het groot voor in de opnameruimte.
// Alles komt via props binnen, zodat het paneel ook in een eigen venster kan (docs/vensters.md).

import { lazy, Suspense, useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { ContextMenu, useContextMenu } from "./ContextMenu";
import { askConfirm, askText } from "./Dialog";
import { Prompter } from "./Prompter";
import { autoBar, autoPlaying } from "@/lib/autoLive";
import { NOTES } from "@/i18n/notes";
import { emptyDoc, newNoteId, type Note, type PMNode } from "@/lib/notes";
import { sliceGraphemes } from "@/lib/emoji";
import "./notes.css";

const NotesEditor = lazy(() => import("./NotesEditor"));
type EditorMod = typeof import("./NotesEditor");
let mod: EditorMod | null = null;
const loadMod = () => import("./NotesEditor").then((m) => (mod = m));

export interface NotesPanelProps {
  notes: Note[];
  active?: string;
  onActive(id: string): void;
  /** De notities wijzigen, altijd vanaf de nieuwste stand van het project (één undo-stap per wijziging). */
  onChange(fn: (notes: Note[]) => Note[], label: string): void;
  /** Een plek als label: maat (en tel) of tijd. */
  fmt(bar: number): string;
  onJump(bar: number): void;
}

/** Wat er aan de beurt is, uit het document van de editor (alleen de bovenste blokken). */
function sectionNow(e: Editor, bar: number): { from: number; to: number } | null {
  let best = -1;
  let bestAt = -1;
  const ats: number[] = [];
  e.state.doc.forEach((n, _p, i) => {
    const at = n.attrs.at;
    if (typeof at === "number") {
      ats.push(i);
      if (at <= bar + 1e-6 && at >= bestAt) {
        best = i;
        bestAt = at;
      }
    }
  });
  if (best < 0) return null;
  const next = ats.find((i) => i > best);
  return { from: best, to: next ?? e.state.doc.childCount };
}

export function NotesPanel({ notes, active, onActive, onChange, fmt, onJump }: NotesPanelProps) {
  const note = notes.find((n) => n.id === active) ?? notes[0];
  const [editor, setEditor] = useState<Editor | null>(null);
  const [prompter, setPrompter] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ctx = useContextMenu();

  // De playhead volgen: welk stuk is aan de beurt, en dat in beeld houden tijdens afspelen.
  useEffect(() => {
    if (!editor) return;
    let raf = 0;
    let last = "";
    let lastPin = false;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (editor.isDestroyed) return;
      const s = sectionNow(editor, autoBar());
      const key = s ? `${s.from}:${s.to}` : "";
      if (key !== last) {
        last = key;
        void loadMod().then((m) => !editor.isDestroyed && m.setNowSection(editor, s));
        if (s && autoPlaying() && !editor.isFocused) {
          const el = editor.view.dom.children[s.from] as HTMLElement | undefined;
          el?.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
      // Knop "vastzetten" aan als het blok onder de cursor een plek heeft.
      const b = mod?.blockAtCaret(editor);
      const pin = b?.at != null;
      if (pin !== lastPin) {
        lastPin = pin;
        setPinned(pin);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [editor]);

  /** Een notitie zetten; het standaardblad (nog niet bewaard) wordt zo een echte notitie. */
  const put = (list: Note[], n: Note): Note[] => (list.some((x) => x.id === n.id) ? list.map((x) => (x.id === n.id ? n : x)) : [...list, n]);
  const save = (n: Note, doc: PMNode) => onChange((list) => put(list, { ...(list.find((x) => x.id === n.id) ?? n), doc }), `Edit ${n.name}`);

  const addNote = () => {
    const used = new Set(notes.map((n) => n.name));
    const name = NOTES.defaults.find((d) => !used.has(d)) ?? `Note ${notes.length + 1}`;
    const id = newNoteId(notes);
    onChange((list) => [...(list.length ? list : notes), { id, name, doc: emptyDoc() }], "New note");
    onActive(id);
  };
  const rename = async (n: Note) => {
    const v = await askText(NOTES.newName, { value: n.name });
    if (v == null || !v.trim()) return;
    const name = sliceGraphemes(v.trim(), 80);
    onChange((list) => put(list, { ...(list.find((x) => x.id === n.id) ?? n), name }), "Rename note");
  };
  const remove = async (n: Note) => {
    const empty = !JSON.stringify(n.doc).includes('"text"');
    if (!empty && !(await askConfirm(NOTES.removeAsk(n.name), { ok: NOTES.removeYes, danger: true }))) return;
    const rest = notes.filter((x) => x.id !== n.id);
    onChange((list) => list.filter((x) => x.id !== n.id), "Delete note");
    if (n.id === note.id && rest[0]) onActive(rest[0].id);
  };

  const pin = () => {
    if (!editor || !mod) return;
    const b = mod.blockAtCaret(editor);
    mod.setBlockAnchor(editor, b?.at != null ? null : autoBar());
    editor.commands.focus();
  };
  const emoji = () => {
    if (!editor || !mod) return;
    editor.commands.focus();
    mod.openEmojiAtCaret(editor);
  };

  return (
    <div className="notes">
      <div className="ntabs">
        {notes.map((n) => (
          <span
            key={n.id}
            data-note={n.id}
            className={`ntab ${n.id === note.id ? "on" : ""}`}
            onClick={() => onActive(n.id)}
            onDoubleClick={() => void rename(n)}
            onContextMenu={(e) =>
              ctx.open(e, [
                { label: NOTES.rename, onClick: () => void rename(n) },
                { label: NOTES.remove, onClick: () => void remove(n), disabled: notes.length < 2 && !n.doc.content?.some((b) => b.content) },
              ])
            }
          >
            {n.name}
          </span>
        ))}
        <button className="ntab add" title={NOTES.add} onClick={addNote}>
          +
        </button>
        <span className="ntools">
          <button className={`nt ${pinned ? "on" : ""}`} title={pinned ? NOTES.unanchor : NOTES.anchor} onMouseDown={(e) => e.preventDefault()} onClick={pin} data-act="pin">
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
              <path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx="8" cy="8" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
          <button className="nt" title={NOTES.emoji} onMouseDown={(e) => e.preventDefault()} onClick={emoji} data-act="emoji">
            ☺
          </button>
          <button className="nt" title={NOTES.prompter} onClick={() => setPrompter(true)} data-act="prompter">
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
              <rect x="1.5" y="2.5" width="13" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M4.5 5.5h7M4.5 8.2h5M6 14h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        </span>
      </div>
      <div className="nbody">
        <Suspense fallback={null}>
          <NotesEditor key={note.id} doc={note.doc} onChange={(doc) => save(note, doc)} fmt={fmt} onJump={onJump} onReady={(e) => (void loadMod(), setEditor(e))} />
        </Suspense>
      </div>
      {prompter && <Prompter doc={editor ? (editor.getJSON() as PMNode) : note.doc} title={note.name} fmt={fmt} onJump={onJump} onClose={() => setPrompter(false)} />}
      <ContextMenu menu={ctx.menu} onClose={ctx.close} />
    </div>
  );
}
