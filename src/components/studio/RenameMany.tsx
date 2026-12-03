"use client";

// Meer sporen of clips samen hernoemen: één naam met een oplopend nummer, of zoeken
// en vervangen. Een klein venster met het voorbeeld eronder; Enter hernoemt, Esc niet.

import { useEffect, useMemo, useRef, useState } from "react";
import { ED } from "@/i18n/edits";
import { commonBase, renameAll, type RenameRule } from "@/lib/batchRename";
import { useDragWindow } from "./useDragWindow";
import "./edits.css";

export function RenameMany({ what, names, max, onApply, onClose }: {
  what: "tracks" | "clips";
  names: string[];
  max: number;
  onApply(next: string[]): void;
  onClose(): void;
}) {
  const win = useDragWindow("renameMany", 320, () => ({ x: Math.round((window.innerWidth - 320) / 2), y: 120 }));
  const [mode, setMode] = useState<"number" | "replace">("number");
  const [base, setBase] = useState(() => commonBase(names) || (what === "tracks" ? "Track" : "Clip"));
  const [start, setStart] = useState("1");
  const [find, setFind] = useState("");
  const [repl, setRepl] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  const rule: RenameRule = mode === "number" ? { kind: "number", base, start: Number(start) || 0 } : { kind: "replace", find, with: repl, matchCase };
  const next = useMemo(() => renameAll(names, rule, max), [names, max, mode, base, start, find, repl, matchCase]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = next.some((n, i) => n !== names[i]);
  const apply = () => {
    if (changed) onApply(next);
    onClose();
  };
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  useEffect(() => {
    first.current?.focus();
    first.current?.select();
  }, [mode]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        applyRef.current();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  // De studio vangt toetsen af; in deze velden telt alleen typen.
  const field = (value: string, set: (v: string) => void, label: string, ref?: React.Ref<HTMLInputElement>, num = false) => (
    <label className="rm-f">
      <span>{label}</span>
      <input ref={ref} className="field" value={value} inputMode={num ? "numeric" : undefined} maxLength={num ? 6 : max}
        onChange={(e) => set(num ? e.target.value.replace(/\D/g, "") : e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
    </label>
  );

  return (
    <div className="edwin rm" role="dialog" aria-label={ED.renameTitle(names.length, what)} style={{ ...win.style, width: 320 }}>
      <div className="edwin-h" {...win.handle}>
        <b>{ED.renameTitle(names.length, what)}</b>
        <button className="x" title={ED.close} onClick={onClose}>×</button>
      </div>
      <span className="seg rm-mode">
        <button className={`b dark ${mode === "number" ? "on" : ""}`} onClick={() => setMode("number")}>{ED.number}</button>
        <button className={`b dark ${mode === "replace" ? "on" : ""}`} onClick={() => setMode("replace")}>{ED.replace}</button>
      </span>
      {mode === "number" ? (
        <div className="rm-fields">
          {field(base, setBase, ED.name, first)}
          {field(start, setStart, ED.startAt, undefined, true)}
        </div>
      ) : (
        <div className="rm-fields">
          {field(find, setFind, ED.find, first)}
          {field(repl, setRepl, ED.replaceWith)}
          <label className="rm-c">
            <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
            <span>{ED.matchCase}</span>
          </label>
        </div>
      )}
      <div className="rm-prev">
        {names.map((n, i) => (
          <div key={i} className={`rm-r ${next[i] !== n ? "ch" : ""}`}>
            <span className="o">{n}</span>
            <span className="a">→</span>
            <span className="n">{next[i]}</span>
          </div>
        ))}
      </div>
      <div className="rm-b">
        <button className="b dark" onClick={onClose}>{ED.cancel}</button>
        <button className="b dark on" disabled={!changed} onClick={apply}>{ED.rename}</button>
      </div>
    </div>
  );
}
