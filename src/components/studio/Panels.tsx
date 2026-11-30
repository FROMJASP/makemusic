"use client";

// De panelen rechts in de studio naast Theory: Key (feiten over een
// toonsoort), Song (delen, maten, tekst) en Challenge (de eisen, afgevinkt).
// Alles wat hier over muziek staat komt uit de gecontroleerde theoriecode.

import { Select } from "./Select";
import { askConfirm } from "./Dialog";
import { useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import type { SongData, Section } from "@/lib/song";
import { bars as emptyBars } from "@/lib/song";
import { Key, scaleSpelling } from "@/lib/theory";
import { keyFacts } from "@/lib/keyfacts";
import { ALL_KEYS, keyFromId, keyId } from "@/lib/keys";
import type { CheckResult } from "@/lib/constraints";
import { diatonicSymbols } from "@/lib/theory";

const name = (k: Key, s: StudioDict) => `${k.tonic} ${k.mode === "major" ? s.major : s.minor}`;

/** Feiten over de toonsoort onder de cursor, of een andere om te bekijken. */
export function KeyPanel({ keyAt, s }: { keyAt: Key; s: StudioDict }) {
  const [other, setOther] = useState<string>("");
  const key = keyFromId(other) ?? keyAt;
  const f = keyFacts(key);
  const sig =
    f.signature.type === "none"
      ? s.noAccidentals
      : `${f.signature.type === "sharps" ? s.sharps(f.signature.count) : s.flats(f.signature.count)}: ${f.signature.notes.join(" ")}`;
  return (
    <div className="dbody">
      <div className="grp">
        <div className="h">{s.keyTab}</div>
        <div className="chordbig" style={{ fontSize: 26 }}>{name(key, s)}</div>
        <div className="kv num" style={{ marginTop: 8 }}>
          <span>{s.signature}</span><span>{sig}</span>
          <span>{s.scale}</span><span>{scaleSpelling(key).join(" ")}</span>
          <span>{s.relative}</span><span>{name(f.relative, s)}</span>
          <span>{s.parallel}</span><span>{name(f.parallel, s)}</span>
        </div>
      </div>
      <div className="grp">
        <div className="h">{s.chordsInKey(name(key, s))}</div>
        <div className="dchips">
          {diatonicSymbols(key).map((d) => (
            <span key={d.numeral}>{d.symbol}<small>{d.numeral}</small></span>
          ))}
        </div>
        <div className="dchips" style={{ marginTop: 4 }}>
          {diatonicSymbols(key, true).map((d) => (
            <span key={d.numeral}>{d.symbol}<small>{d.numeral}</small></span>
          ))}
        </div>
      </div>
      <div className="grp">
        <div className="h">{s.openChordsH}</div>
        <div className="muted">{f.openChordNames.length ? f.openChordNames.join("  ") : "-"}</div>
        {f.capo.length > 0 && (
          <>
            <div className="h" style={{ marginTop: 10 }}>{s.capoH}</div>
            {f.capo.map((c) => (
              <div key={c.fret} className="muted">{s.capoTip(c.fret, name(c.playAs, s))}</div>
            ))}
          </>
        )}
      </div>
      <div className="grp">
        <div className="h">{s.otherKeys}</div>
        <Select className="field" value={other || keyId(keyAt)} onChange={(e) => setOther(e.target.value === keyId(keyAt) ? "" : e.target.value)}>
          {ALL_KEYS.map((k) => (
            <option key={keyId(k)} value={keyId(k)}>{name(k, s)}</option>
          ))}
        </Select>
      </div>
    </div>
  );
}

/** Het stuk zelf: delen met hun maten, toonsoort en tekst. */
export function SongPanel({ data, update, s, onBarsChanged }: {
  data: SongData;
  update: (fn: (d: SongData) => void) => void;
  s: StudioDict;
  /** Na het weghalen van maten moet de cursor misschien terug. */
  onBarsChanged?: () => void;
}) {
  const edit = (i: number, fn: (sec: Section) => void) =>
    update((d) => {
      const sec = { ...d.sections[i], bars: [...d.sections[i].bars] };
      fn(sec);
      d.sections[i] = sec;
    });
  return (
    <div className="dbody song">
      {data.sections.map((sec, i) => (
        <div className="grp sec" key={sec.id}>
          <div className="row1">
            <input className="field name" value={sec.name} onChange={(e) => edit(i, (x) => void (x.name = e.target.value))} />
            <button className="b dark" title={s.moveUp} disabled={i === 0} onClick={() => update((d) => void d.sections.splice(i - 1, 2, d.sections[i], d.sections[i - 1]))}>↑</button>
            <button className="b dark" title={s.moveDown} disabled={i === data.sections.length - 1} onClick={() => update((d) => void d.sections.splice(i, 2, d.sections[i + 1], d.sections[i]))}>↓</button>
            <button
              className="b dark"
              title={s.deleteSection}
              disabled={data.sections.length === 1}
              onClick={async () => {
                if (!(await askConfirm(s.deleteSectionAsk(sec.name), { danger: true, ok: s.askDelete, cancel: s.askCancel }))) return;
                update((d) => void d.sections.splice(i, 1));
                onBarsChanged?.();
              }}
            >×</button>
          </div>
          <div className="row2">
            <span className="muted num">{sec.bars.length} {s.barsCol.toLowerCase()}</span>
            <button className="b dark" title={s.removeBar} disabled={sec.bars.length <= 1} onClick={() => { edit(i, (x) => void x.bars.pop()); onBarsChanged?.(); }}>−</button>
            <button className="b dark" title={s.addBar} onClick={() => edit(i, (x) => void x.bars.push(...emptyBars(1)))}>+</button>
            <Select
              className="field"
              title={s.sectionKey}
              value={sec.key ? keyId(sec.key) : ""}
              onChange={(e) => edit(i, (x) => void (x.key = keyFromId(e.target.value)))}
            >
              <option value="">{s.sameAsSong}</option>
              {ALL_KEYS.map((k) => (
                <option key={keyId(k)} value={keyId(k)}>{name(k, s)}</option>
              ))}
            </Select>
          </div>
          <textarea
            className="field lyrics"
            placeholder={s.lyricsHint}
            value={sec.lyrics ?? ""}
            rows={Math.min(8, Math.max(2, (sec.lyrics ?? "").split("\n").length))}
            onChange={(e) => edit(i, (x) => void (x.lyrics = e.target.value))}
          />
        </div>
      ))}
      <button
        className="b add"
        onClick={() =>
          update((d) => void d.sections.push({ id: crypto.randomUUID(), name: s.newSection, bars: emptyBars(4) }))
        }
      >
        + {s.addSection}
      </button>
    </div>
  );
}

/** De eisen van de challenge, steeds opnieuw nagekeken terwijl je schrijft. */
export function ChallengePanel({ title, brief, results, s }: { title: string; brief: string; results: CheckResult[]; s: StudioDict }) {
  const done = results.filter((r) => r.satisfied).length;
  return (
    <div className="dbody">
      <div className="grp">
        <div className="h">{s.challengeTab}</div>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{title}</div>
        <div className="muted" style={{ marginTop: 4 }}>{brief}</div>
      </div>
      <div className="grp">
        <div className="h">{s.requirements} · {s.doneOf(done, results.length)}</div>
        <ul className="reqs">
          {results.map((r, i) => (
            <li key={i} className={r.satisfied ? "ok" : ""}>
              <span className="mark">{r.satisfied ? "✓" : ""}</span>
              <span>
                <b>{r.label}</b>
                {r.detail && <small>{r.detail}</small>}
              </span>
            </li>
          ))}
        </ul>
        {done === results.length && <div className="muted" style={{ color: "var(--green)" }}>{s.allDone}</div>}
      </div>
    </div>
  );
}
