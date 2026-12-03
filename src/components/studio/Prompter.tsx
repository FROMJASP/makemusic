"use client";
// Leesstand voor in de opnameruimte (docs/notes.md): de notitie groot over het hele venster, het
// stuk dat nu aan de beurt is licht op en schuift rustig naar boven in beeld. Tekstmaat en
// spiegelen (voor een teleprompter met glas) per computer in `ohmydaw-prompter`. Esc sluit; spatie
// blijft afspelen en stoppen.

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { autoBar } from "@/lib/autoLive";
import { anchorOf, anchorsOf, sectionAt, type PMNode } from "@/lib/notes";
import { NOTES } from "@/i18n/notes";

const KEY = "ohmydaw-prompter";
function readPrefs(): { size: number; mirror: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { size: Math.min(96, Math.max(20, Number(v.size) || 44)), mirror: v.mirror === true };
  } catch {
    return { size: 44, mirror: false };
  }
}

function inline(n: PMNode, k: number): React.ReactNode {
  if (n.type === "hardBreak") return <br key={k} />;
  if (n.type !== "text") return <Fragment key={k}>{(n.content ?? []).map(inline)}</Fragment>;
  let el: React.ReactNode = n.text;
  for (const m of n.marks ?? []) {
    if (m.type === "bold") el = <b>{el}</b>;
    else if (m.type === "italic") el = <i>{el}</i>;
    else if (m.type === "strike") el = <s>{el}</s>;
    else if (m.type === "underline") el = <u>{el}</u>;
  }
  return <Fragment key={k}>{el}</Fragment>;
}
function block(n: PMNode, k: number): React.ReactNode {
  const kids = (n.content ?? []).map((c, i) => (["paragraph", "heading", "text", "hardBreak"].includes(c.type) ? inline(c, i) : block(c, i)));
  switch (n.type) {
    case "heading":
      return <div key={k} className={`ph${Number(n.attrs?.level) || 1}`}>{kids}</div>;
    case "bulletList":
      return <ul key={k}>{(n.content ?? []).map(block)}</ul>;
    case "orderedList":
      return <ol key={k}>{(n.content ?? []).map(block)}</ol>;
    case "taskList":
      return <ul key={k} className="tasks">{(n.content ?? []).map(block)}</ul>;
    case "listItem":
      return <li key={k}>{(n.content ?? []).map((c, i) => (c.type === "paragraph" ? <Fragment key={i}>{inline(c, i)}</Fragment> : block(c, i)))}</li>;
    case "taskItem":
      return <li key={k} className={n.attrs?.checked ? "done" : ""}>{(n.content ?? []).map((c, i) => (c.type === "paragraph" ? <Fragment key={i}>{inline(c, i)}</Fragment> : block(c, i)))}</li>;
    case "blockquote":
      return <blockquote key={k}>{(n.content ?? []).map(block)}</blockquote>;
    case "horizontalRule":
      return <hr key={k} />;
    case "paragraph":
      return <p key={k}>{kids.length ? kids : " "}</p>;
    default:
      return <div key={k}>{kids}</div>;
  }
}

export function Prompter({ doc, title, fmt, onJump, onClose }: { doc: PMNode; title: string; fmt(bar: number): string; onJump(bar: number): void; onClose(): void }) {
  const [prefs, setPrefs] = useState(readPrefs);
  const [now, setNow] = useState<{ from: number; to: number } | null>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const blocks = doc.content ?? [];
  const anchors = useMemo(() => anchorsOf(doc), [doc]);

  const put = (p: { size: number; mirror: boolean }) => {
    setPrefs(p);
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch {}
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  useEffect(() => {
    let raf = 0;
    let last = "";
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const s = sectionAt(anchors, autoBar(), blocks.length);
      const k = s ? `${s.from}:${s.to}` : "";
      if (k === last) return;
      last = k;
      setNow(s);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anchors, blocks.length]);

  // Het stuk van nu op een derde van boven.
  useEffect(() => {
    const box = textRef.current;
    const el = now ? (box?.querySelector(`[data-i="${now.from}"]`) as HTMLElement | null) : null;
    if (!box || !el) return;
    box.scrollTo({ top: Math.max(0, el.offsetTop - box.clientHeight / 3), behavior: "smooth" });
  }, [now, prefs.size]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="prompter" data-noemoji>
      <div className="pbar">
        <span className="pt">{title}</span>
        <span className="pgrow" />
        <button className="pb" title={NOTES.smaller} onClick={() => put({ ...prefs, size: Math.max(20, prefs.size - 6) })}>
          A−
        </button>
        <button className="pb" title={NOTES.bigger} onClick={() => put({ ...prefs, size: Math.min(96, prefs.size + 6) })}>
          A+
        </button>
        <button className={`pb ${prefs.mirror ? "on" : ""}`} title={NOTES.mirror} onClick={() => put({ ...prefs, mirror: !prefs.mirror })}>
          ⇋
        </button>
        <button className="pb" title={NOTES.prompterClose} onClick={onClose}>
          ×
        </button>
      </div>
      <div className="ptext" ref={textRef} style={{ fontSize: prefs.size, transform: prefs.mirror ? "scaleX(-1)" : undefined }}>
        <div className="pspace" />
        {blocks.map((b, i) => {
          const at = anchorOf(b);
          const on = now && i >= now.from && i < now.to;
          const past = now && i < now.from;
          return (
            <div key={i} data-i={i} className={`pblk ${on ? "now" : ""} ${past ? "past" : ""} ${at != null ? "anch" : ""}`} onClick={at != null ? () => onJump(at) : undefined}>
              {at != null && <span className="plabel">{fmt(at)}</span>}
              {block(b, i)}
            </div>
          );
        })}
        <div className="pspace" />
      </div>
    </div>,
    document.body,
  );
}
