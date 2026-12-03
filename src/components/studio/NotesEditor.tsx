"use client";
// De editor van het Notes-paneel (docs/notes.md): Tiptap (ProseMirror, MIT) met koppen, lijstjes,
// afvinklijstjes, citaat en scheidingslijn; Markdown-sneltoetsen komen uit Tiptap zelf (#, -, [],
// **, >, ---). Erbij: een /-menu voor blokken, `:naam` voor emoji, opschonen bij plakken (Word,
// Google Docs, pdf) en blokken die aan een plek in het stuk hangen (`attrs.at`). Lui geladen: de
// studio betaalt pas voor Tiptap als het paneel open gaat.

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { EditorContent, Extension, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import Suggestion from "@tiptap/suggestion";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Fragment, Node as PMNodeClass, Slice } from "@tiptap/pm/model";
import { emojiPicker } from "./EmojiPicker";
import { NOTES } from "@/i18n/notes";
import { textToDoc, type PMNode } from "@/lib/notes";

const BLOCK_TYPES = ["paragraph", "heading", "blockquote", "bulletList", "orderedList", "taskList", "horizontalRule"];
export const anchorKey = new PluginKey<{ from: number; to: number } | null>("noteAnchors");

/** Blokken met een plek: kenmerk `at`, een label in de kantlijn, en het stuk dat nu aan de beurt is (klasse `now`). */
/** Per editor hoe een plek als label staat (maat of tijd); de ouder zet hem. */
const fmts = new WeakMap<object, (bar: number) => string>();
const defaultFmt = (b: number) => String(Math.floor(b) + 1);

const Anchors = Extension.create({
  name: "anchors",
  addGlobalAttributes() {
    return [
      {
        types: BLOCK_TYPES,
        attributes: {
          at: {
            default: null,
            parseHTML: (el) => {
              const v = el.getAttribute("data-at");
              return v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
            },
            renderHTML: (a) => (a.at == null ? {} : { "data-at": a.at }),
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    const ed = this.editor;
    return [
      new Plugin<{ from: number; to: number } | null>({
        key: anchorKey,
        state: {
          init: () => null,
          apply: (tr, prev) => {
            const m = tr.getMeta(anchorKey);
            return m === undefined ? prev : m;
          },
        },
        props: {
          decorations(state) {
            const now = anchorKey.getState(state);
            const decos: Decoration[] = [];
            state.doc.forEach((node, pos, i) => {
              const at = node.attrs.at;
              const cls = [typeof at === "number" ? "anchored" : "", now && i >= now.from && i < now.to ? "now" : ""].filter(Boolean).join(" ");
              if (!cls) return;
              decos.push(Decoration.node(pos, pos + node.nodeSize, typeof at === "number" ? { class: cls, "data-label": (fmts.get(ed) ?? defaultFmt)(at) } : { class: cls }));
            });
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

// ---- het /-menu

export interface BlockItem {
  id: keyof typeof NOTES.blocks;
  run(e: Editor): void;
}
export const BLOCKS: BlockItem[] = [
  { id: "text", run: (e) => e.chain().focus().setParagraph().run() },
  { id: "h1", run: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { id: "h2", run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { id: "h3", run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { id: "bullet", run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: "ordered", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: "todo", run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: "quote", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: "divider", run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: "emoji", run: (e) => openEmojiAtCaret(e) },
];

interface SlashState {
  items: BlockItem[];
  active: number;
  rect: DOMRect | null;
  pick(i: BlockItem): void;
}
let slash: SlashState | null = null;
const slashSubs = new Set<() => void>();
const setSlash = (s: SlashState | null) => {
  slash = s;
  slashSubs.forEach((f) => f());
};

function SlashMenu() {
  const s = useSyncExternalStore((f) => (slashSubs.add(f), () => void slashSubs.delete(f)), () => slash, () => null);
  if (!s || !s.rect || !s.items.length) return null;
  const H = s.items.length * 28 + 8;
  const below = s.rect.bottom + 4;
  const top = below + H > window.innerHeight - 8 ? Math.max(8, s.rect.top - H - 4) : below;
  return createPortal(
    <div className="slashmenu" style={{ left: Math.min(s.rect.left, window.innerWidth - 228), top }} onMouseDown={(e) => e.preventDefault()}>
      {s.items.map((it, i) => (
        <div key={it.id} data-block={it.id} className={`srow ${i === s.active ? "on" : ""}`} onPointerEnter={() => setSlash({ ...s, active: i })} onClick={() => s.pick(it)}>
          <span className="sname">{NOTES.blocks[it.id]}</span>
          <span className="shint">{NOTES.blockHints[it.id]}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

const Slash = Extension.create({
  name: "slashMenu",
  addProseMirrorPlugins() {
    return [
      Suggestion<BlockItem, BlockItem>({
        editor: this.editor,
        pluginKey: new PluginKey("slash"),
        char: "/",
        items: ({ query }) => {
          const q = query.toLowerCase();
          return BLOCKS.filter((b) => !q || NOTES.blocks[b.id].toLowerCase().includes(q) || b.id.startsWith(q));
        },
        command: ({ editor, range, props }) => {
          editor.chain().focus().deleteRange(range).run();
          props.run(editor);
        },
        render: () => {
          let cur: { items: BlockItem[]; command(i: BlockItem): void; rect: DOMRect | null } | null = null;
          let active = 0;
          const show = () => cur && setSlash({ items: cur.items, active, rect: cur.rect, pick: (i) => cur?.command(i) });
          return {
            onStart: (p) => {
              cur = { items: p.items, command: p.command, rect: p.clientRect?.() ?? null };
              active = 0;
              show();
            },
            onUpdate: (p) => {
              cur = { items: p.items, command: p.command, rect: p.clientRect?.() ?? null };
              active = Math.min(active, Math.max(0, p.items.length - 1));
              show();
            },
            onKeyDown: ({ event }) => {
              if (!cur || !cur.items.length) return false;
              if (event.key === "ArrowDown") active = (active + 1) % cur.items.length;
              else if (event.key === "ArrowUp") active = (active - 1 + cur.items.length) % cur.items.length;
              else if (event.key === "Enter" || event.key === "Tab") {
                cur.command(cur.items[active]);
                return true;
              } else if (event.key === "Escape") {
                setSlash(null);
                cur = null;
                return true;
              } else return false;
              show();
              return true;
            },
            onExit: () => {
              cur = null;
              setSlash(null);
            },
          };
        },
      }),
    ];
  },
});

// ---- emoji

const caretAnchor = (e: Editor) => {
  const c = e.view.coordsAtPos(e.state.selection.from);
  return { x: c.left, y: c.top, h: c.bottom - c.top };
};
/** De volle kiezer op de cursor; de keuze komt op de cursor. */
export function openEmojiAtCaret(e: Editor) {
  emojiPicker.open({ owner: e, mode: "full", query: "", anchor: caretAnchor(e), onPick: (emo) => void e.chain().focus().insertContent(emo).run() });
}

const EmojiColon = Extension.create({
  name: "emojiColon",
  addProseMirrorPlugins() {
    const owner = {};
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: new PluginKey("emojiColon"),
        char: ":",
        allowedPrefixes: [" ", "(", "\"", "'"],
        items: () => [],
        render: () => {
          let range = { from: 0, to: 0 };
          let ed: Editor | null = null;
          const sync = (p: { query: string; range: { from: number; to: number }; editor: Editor; clientRect?: (() => DOMRect | null) | null }) => {
            range = p.range;
            ed = p.editor;
            const r = p.clientRect?.();
            const anchor = r ? { x: r.left, y: r.top, h: r.height } : caretAnchor(p.editor);
            if (p.query.length < 2 || /[^a-z0-9_+-]/i.test(p.query)) return emojiPicker.close(owner);
            if (emojiPicker.isOpen(owner)) return emojiPicker.update(owner, p.query, anchor);
            emojiPicker.open({ owner, mode: "suggest", query: p.query, anchor, onPick: (emo) => void ed?.chain().focus().insertContentAt(range, emo).run() });
          };
          return { onStart: sync, onUpdate: sync, onExit: () => emojiPicker.close(owner) };
        },
      }),
    ];
  },
});

// ---- plakken

/** Word en Google Docs: commentaar, stijlen en Word-lijstjes opruimen; de rest doet het schema (wat het niet kent valt weg). */
export function cleanPastedHtml(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  const doc = new DOMParser().parseFromString(html.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/g, "").replace(/<\/?o:p>/g, ""), "text/html");
  doc.querySelectorAll("style, meta, link, script, title, xml").forEach((n) => n.remove());
  // Word zet het opsommingsteken als tekst in een span met mso-list:Ignore.
  doc.querySelectorAll("[style*='mso-list:Ignore'], [style*='mso-list: Ignore']").forEach((n) => n.remove());
  const listPs = Array.from(doc.querySelectorAll("p[class^='MsoListParagraph'], p[style*='mso-list']"));
  let ul: HTMLElement | null = null;
  let prev: Element | null = null;
  for (const p of listPs) {
    if (!ul || prev?.nextElementSibling !== p) {
      ul = doc.createElement("ul");
      p.before(ul);
    }
    const li = doc.createElement("li");
    li.innerHTML = p.innerHTML;
    ul.appendChild(li);
    prev = ul;
    p.remove();
  }
  return doc.body.innerHTML.replace(/­/g, "").replace(/&nbsp;| /g, " ");
}
/** Platte tekst (pdf, terminal, Markdown): zachte afbreekstreepjes, harde spaties en dubbele spaties weg. */
export function cleanPastedText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/­/g, "")
    .replace(/[   ]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ +\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---- de editor

export interface NotesEditorProps {
  doc: PMNode;
  onChange(doc: PMNode): void;
  /** Hoe een plek als label in de kantlijn staat. */
  fmt(bar: number): string;
  onJump(bar: number): void;
  onReady?(e: Editor | null): void;
}

export default function NotesEditor({ doc, onChange, fmt, onJump, onReady }: NotesEditorProps) {
  // Het nieuwste van de ouder, voor de plug-ins van de editor (die eenmaal gemaakt worden).
  const jumpRef = useRef(onJump);
  const changeRef = useRef(onChange);
  useLayoutEffect(() => {
    jumpRef.current = onJump;
    changeRef.current = onChange;
  });
  const sent = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, codeBlock: false, code: false, link: false }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === "heading" ? NOTES.emptyHeading : NOTES.placeholder) }),
      Anchors,
      Slash,
      EmojiColon,
    ],
    content: doc as never,
    editorProps: {
      attributes: { class: "notedoc", spellcheck: "true" },
      transformPastedHTML: cleanPastedHtml,
      handlePaste(view, event) {
        const dt = event.clipboardData;
        if (!dt || dt.types.includes("text/html")) return false;
        const text = dt.getData("text/plain");
        if (!text) return false;
        // Zonder html (pdf, Markdown): elke regel een blok, # - [] > als Markdown.
        const node = PMNodeClass.fromJSON(view.state.schema, textToDoc(cleanPastedText(text)));
        const frag: Fragment = node.content;
        view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(frag)).scrollIntoView());
        return true;
      },
      handleDOMEvents: {
        mousedown(view, e) {
          // Klik in de kantlijn naast een blok met een plek: daarheen springen.
          const el = (e.target as HTMLElement).closest?.(".anchored") as HTMLElement | null;
          if (!el || el.parentElement !== view.dom) return false;
          if (e.clientX >= el.getBoundingClientRect().left) return false;
          const pos = view.posAtDOM(el, 0);
          const $p = view.state.doc.resolve(pos);
          const at = $p.depth >= 1 ? $p.node(1).attrs.at : view.state.doc.nodeAt(pos)?.attrs.at;
          if (typeof at === "number") {
            e.preventDefault();
            jumpRef.current(at);
            return true;
          }
          return false;
        },
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => flush(ed), 500);
    },
    onBlur: ({ editor: ed }) => flush(ed),
  });

  function flush(ed: Editor) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const json = ed.getJSON() as PMNode;
    const str = JSON.stringify(json);
    if (str === sent.current) return;
    sent.current = str;
    changeRef.current(json);
  }

  // Labels in de kantlijn: de weergave van de ouder (maat of tijd), bij elke wijziging opnieuw.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const old = fmts.get(editor) ?? defaultFmt;
    fmts.set(editor, fmt);
    // Alleen opnieuw tekenen als een label echt anders wordt.
    let differs = false;
    editor.state.doc.forEach((n) => {
      if (typeof n.attrs.at === "number" && old(n.attrs.at) !== fmt(n.attrs.at)) differs = true;
    });
    if (differs) editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
  }, [editor, fmt]);

  // Van buiten veranderd (undo van het project, een ander venster): overnemen.
  useEffect(() => {
    if (!editor) return;
    const str = JSON.stringify(doc);
    if (sent.current === null) sent.current = JSON.stringify(editor.getJSON());
    if (str === sent.current) return;
    if (timer.current) return; // eigen typen gaat voor; dat wordt zo bewaard
    sent.current = str;
    editor.commands.setContent(doc as never, { emitUpdate: false });
  }, [doc, editor]);

  useEffect(() => {
    onReady?.(editor ?? null);
    if (!editor) return;
    const onEmoji = () => openEmojiAtCaret(editor);
    const dom = editor.view.dom;
    dom.addEventListener("ohmydaw:emoji", onEmoji);
    return () => {
      dom.removeEventListener("ohmydaw:emoji", onEmoji);
      if (timer.current) flush(editor);
      onReady?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  return (
    <>
      <EditorContent editor={editor} className="noteedit" />
      <SlashMenu />
    </>
  );
}

/** Het blok bovenaan waar de cursor in staat (index en positie), of null. */
export function blockAtCaret(e: Editor): { index: number; pos: number; at: number | null } | null {
  const { $from } = e.state.selection;
  if ($from.depth < 1) {
    const node = e.state.doc.nodeAt($from.pos);
    if (!node) return null;
    return { index: $from.index(0), pos: $from.pos, at: typeof node.attrs.at === "number" ? node.attrs.at : null };
  }
  const node = $from.node(1);
  return { index: $from.index(0), pos: $from.before(1), at: typeof node.attrs.at === "number" ? node.attrs.at : null };
}
/** Het blok onder de cursor aan een plek hangen, of losmaken (null). */
export function setBlockAnchor(e: Editor, at: number | null) {
  const b = blockAtCaret(e);
  if (!b) return;
  const node = e.state.doc.nodeAt(b.pos);
  if (!node) return;
  e.view.dispatch(e.state.tr.setNodeMarkup(b.pos, undefined, { ...node.attrs, at }));
}
/** Het stuk dat nu aan de beurt is (of null) aan de decoraties doorgeven. */
export function setNowSection(e: Editor, s: { from: number; to: number } | null) {
  e.view.dispatch(e.state.tr.setMeta(anchorKey, s).setMeta("addToHistory", false));
}
