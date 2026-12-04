"use client";

// Scripts in het sneltoetsenvenster (docs/scripting.md): per script uitvoeren, een toets geven en de code bewerken. Het
// uitvoeren zelf doet het Edit-venster (setScriptHost); zonder open project is ▶ grijs. Opslag per computer (scripting.ts).

import { useEffect, useState, useSyncExternalStore } from "react";
import { comboOf, formatCombo, type CommandId } from "@/lib/hotkeys";
import { onScriptHost, onUserScripts, scriptHost, setUserScripts, userScripts, withKey, type UserScript } from "@/lib/scripting";
import { SCR } from "@/i18n/scripting";
import { askConfirm } from "./Dialog";
import "./scripts.css";

const noScripts: UserScript[] = [];

export function ScriptsSection({ mac, commandFor, cmdName }: { mac: boolean; commandFor(combo: string): CommandId | null; cmdName(c: CommandId): string }) {
  const list = useSyncExternalStore(onUserScripts, userScripts, () => noScripts);
  const canRun = useSyncExternalStore(onScriptHost, () => !!scriptHost(), () => false);
  const [listening, setListening] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", code: "" });
  const [note, setNote] = useState<string | null>(null);

  // Een toets kiezen: Esc breekt af, Backspace/Delete haalt hem weg, een toets van een commando weigeren we.
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") return setListening(null);
      if (e.code === "Backspace" || e.code === "Delete") {
        setUserScripts(withKey(userScripts(), listening, null));
        return setListening(null);
      }
      const combo = comboOf(e, mac);
      if (!combo) return;
      const cmd = commandFor(combo);
      if (cmd) return setNote(SCR.taken(cmdName(cmd)));
      setUserScripts(withKey(userScripts(), listening, combo));
      setNote(null);
      setListening(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listening, mac, commandFor, cmdName]);

  const open = (sc: UserScript) => {
    setEditing(sc.id);
    setDraft({ name: sc.name, code: sc.code });
  };
  const save = () => {
    if (!editing) return;
    setUserScripts(userScripts().map((x) => (x.id === editing ? { ...x, name: draft.name.trim() || SCR.newName, code: draft.code } : x)));
  };
  const run = (sc: UserScript) => scriptHost()?.(sc);

  return (
    <section className="scripts">
      <h3 title={SCR.hint}>{SCR.title}</h3>
      {list.map((sc) => (
        <div key={sc.id}>
          <div className={`scrrow ${listening === sc.id ? "listening" : ""}`} data-script={sc.id}>
            <span className="nm">{sc.name}</span>
            <button className="key" data-hk-ui title={SCR.key} onClick={() => { setNote(null); setListening(listening === sc.id ? null : sc.id); }}>
              {listening === sc.id ? SCR.press : sc.key ? formatCombo(sc.key, mac) : SCR.noKey}
            </button>
            <button className="b dark" data-hk-ui title={canRun ? SCR.run : SCR.noProject} disabled={!canRun} onClick={() => run(sc)}>▶</button>
            <button className="b dark" data-hk-ui onClick={() => (editing === sc.id ? setEditing(null) : open(sc))}>{SCR.edit}</button>
          </div>
          {editing === sc.id && (
            <div className="scredit">
              <input className="name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              <textarea
                spellCheck={false}
                data-noemoji
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Tab") {
                    e.preventDefault();
                    const t = e.currentTarget;
                    const at = t.selectionStart;
                    const code = draft.code.slice(0, at) + "  " + draft.code.slice(t.selectionEnd);
                    setDraft({ ...draft, code });
                    requestAnimationFrame(() => t.setSelectionRange(at + 2, at + 2));
                  }
                }}
              />
              {!!sc.granted?.length && (
                <div className="scrperms">
                  <span>{SCR.allowed}</span>
                  {sc.granted.map((p) => (
                    <button key={p} className="b dark" title={SCR.revoke} onClick={() => setUserScripts(userScripts().map((x) => (x.id === sc.id ? { ...x, granted: (x.granted ?? []).filter((g) => g !== p) } : x)))}>
                      {SCR.permShort[p] ?? p} ×
                    </button>
                  ))}
                </div>
              )}
              <div className="btns">
                <button className="b" onClick={save}>{SCR.save}</button>
                <button className="b dark" disabled={!canRun} title={canRun ? undefined : SCR.noProject} onClick={() => { save(); run({ ...sc, name: draft.name.trim() || sc.name, code: draft.code }); }}>▶ {SCR.run}</button>
                <span className="sp" />
                <button
                  className="b dark"
                  onClick={async () => {
                    if (!(await askConfirm(SCR.delAsk(sc.name), { danger: true, ok: SCR.del, cancel: SCR.cancel }))) return;
                    setUserScripts(userScripts().filter((x) => x.id !== sc.id));
                    setEditing(null);
                  }}
                >{SCR.del}</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {note && <p className="scrnote">{note}</p>}
      <button
        className="b dark scradd"
        onClick={() => {
          const sc: UserScript = { id: crypto.randomUUID(), name: SCR.newName, code: SCR.newCode };
          setUserScripts([...userScripts(), sc]);
          open(sc);
        }}
      >{SCR.add}</button>
    </section>
  );
}
