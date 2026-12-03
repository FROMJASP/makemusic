"use client";

// De templatekeuze in "New project" (Projects), met het beheer van je eigen
// templates eronder: hernoemen (dubbelklik), exporteren, weggooien, importeren.

import { useRef, useState } from "react";
import { Select } from "./Select";
import { askConfirm, askText } from "./Dialog";
import { TPL } from "@/i18n/templates";
import { BUILT_IN_TEMPLATES, deleteTemplate, downloadTemplate, importTemplate, renameTemplate, useTemplates } from "@/lib/templates";

export function TemplateSelect({ value, onChange }: { value: string; onChange(id: string): void }) {
  const own = useTemplates();
  const [manage, setManage] = useState(false);
  // Een weggegooid template is geen keuze meer.
  const cur = value === "empty" || BUILT_IN_TEMPLATES.some((t) => t.id === value) || own.some((t) => t.id === value) ? value : "empty";
  return (
    <>
      <span className="pj-tpl">
        <Select value={cur} title={TPL.template} onChange={(e) => onChange(e.target.value)}>
          <option value="empty">{TPL.empty}</option>
          {BUILT_IN_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          {own.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <button type="button" className={`b dark pj-tplbtn ${manage ? "on" : ""}`} title={TPL.manage} onClick={() => setManage((v) => !v)}>⋯</button>
      </span>
      {manage && <TemplateManager onGone={(id) => id === cur && onChange("empty")} />}
    </>
  );
}

function TemplateManager({ onGone }: { onGone(id: string): void }) {
  const own = useTemplates();
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="pj-tpls">
      {own.length === 0 && <p className="pj-tplnone">{TPL.none}</p>}
      {own.map((t) => (
        <div key={t.id} className="pj-tplrow">
          <b
            title={TPL.rename}
            onDoubleClick={async () => {
              const name = await askText("", { title: TPL.rename, ok: TPL.ok, value: t.name });
              if (name) renameTemplate(t.id, name);
            }}
          >
            {t.name}
          </b>
          <span className="num">{TPL.tracks(t.data.tracks.length)}</span>
          <button type="button" className="b dark" title={TPL.rename} onClick={async () => {
            const name = await askText("", { title: TPL.rename, ok: TPL.ok, value: t.name });
            if (name) renameTemplate(t.id, name);
          }}>✎</button>
          <button type="button" className="b dark" title={TPL.export} onClick={() => downloadTemplate(t)}>⤓</button>
          <button type="button" className="b dark" title={TPL.delete} onClick={async () => {
            if (!(await askConfirm(TPL.deleteAsk(t.name), { danger: true, ok: "Delete", cancel: "Cancel" }))) return;
            deleteTemplate(t.id);
            onGone(t.id);
          }}>×</button>
        </div>
      ))}
      <div className="pj-tplfoot">
        <button type="button" className="b dark" onClick={() => file.current?.click()}>{TPL.import}</button>
        {err && <span className="pj-err">{err}</span>}
        <input
          ref={file}
          type="file"
          accept=".omdtemplate,.json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setErr((await importTemplate(f)) ? null : TPL.importFailed);
          }}
        />
      </div>
    </div>
  );
}
