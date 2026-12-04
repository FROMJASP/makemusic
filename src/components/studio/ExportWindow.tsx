"use client";

// Het exportvenster: bovenaan vier doelen (Mix, Stems, Premaster, Master), daaronder
// alleen wat bij dat doel hoort, en onderin naam, map en de knop. Elk doel onthoudt
// zijn eigen laatste instellingen (exportPlan.ts). Zo min mogelijk tekst.

import type React from "react";
import { useEffect } from "react";
import { EXPORT as T } from "@/i18n/export";
import { NAME_TOKENS, RATES, effective, fileName, type ExportSettings, type ExportTarget, type TargetSettings, type Tail } from "@/lib/exportPlan";
import type { ExportProgress, ExportResult } from "@/lib/exportJob";
import { LOUD_PRESETS } from "@/lib/loudness";
import { NumBox } from "./LoudnessMeter";
import { Select } from "./Select";

export interface ExportInfo {
  /** Het gekozen bereik, als tekst (1.1.1 - 9.1.1 · 0:16.0). */
  rangeText: string;
  hasSel: boolean;
  hasLoop: boolean;
  sections: string[];
  /** De stems die er nu zouden komen (naam, kleur). */
  stems: { id: string; name: string; color: string }[];
  projectRate: number;
  /** Een projectmap: Bounces kan. */
  bounces: boolean;
  /** In de app: een map kiezen kan. */
  canPick: boolean;
  missing: boolean;
  project: string;
}

const ICON: Record<ExportTarget, React.ReactNode> = {
  mix: <path d="M1 13h4l3-9 4 18 4-14 3 8 3-5 3 4h8" />,
  stems: <path d="M2 5h30M2 11h30M2 17h30M2 23h30" strokeDasharray="7 3" />,
  premaster: (
    <>
      <path d="M2 13h3l3-6 4 12 4-9 3 6 3-4 3 3h7" />
      <path d="M2 3h30M2 23h30" strokeDasharray="2 2" />
    </>
  ),
  master: (
    <>
      <path d="M2 13h2l2-9 3 18 3-17 3 16 3-15 3 14 3-13 3 12 3-6h2" />
      <path d="M2 2h30M2 24h30" />
    </>
  ),
};

const khz = (r: number) => `${(r / 1000).toLocaleString("en", { maximumFractionDigits: 1 })} kHz`;

/** De korte samenvatting onder een tegel. */
function summary(t: ExportTarget, p: TargetSettings, rate: number, stems: number): string {
  const e = effective(p, rate);
  const fmt = e.format === "mp3" ? `MP3 ${e.kbps}` : `${e.format.toUpperCase()} ${e.bits === 32 ? "32f" : e.bits}`;
  if (t === "stems") return `${stems} · ${p.dry ? T.dry : T.wet}`;
  if (t === "premaster") return `${p.headroom} dBFS · ${fmt}`;
  if (t === "master") return `${p.loudness.lufs} LUFS · ${fmt}`;
  return `${fmt} · ${khz(e.sampleRate).replace(" kHz", "k")}`;
}

function Seg<V extends string | number>({ value, options, onPick, disabled }: { value: V; options: { v: V; label: string; off?: boolean }[]; onPick(v: V): void; disabled?: boolean }) {
  return (
    <span className="xseg" role="radiogroup">
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} className={o.v === value ? "on" : ""} disabled={disabled || o.off} onClick={() => onPick(o.v)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

function Check({ on, label, onChange, disabled }: { on: boolean; label: string; onChange(v: boolean): void; disabled?: boolean }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} className={`xck${on ? " on" : ""}`} disabled={disabled} onClick={() => onChange(!on)}>
      {label}
    </button>
  );
}

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="xr">
    <span className="k">{k}</span>
    <span className="v">{children}</span>
  </div>
);

export function ExportWindow({
  settings: s,
  set,
  info,
  busy,
  result,
  error,
  onRun,
  onCancel,
  onClose,
  onPickFolder,
  onReveal,
}: {
  settings: ExportSettings;
  set(fn: (s: ExportSettings) => ExportSettings): void;
  info: ExportInfo;
  busy: ExportProgress | null;
  result: ExportResult | null;
  error: string | null;
  onRun(): void;
  onCancel(): void;
  onClose(): void;
  onPickFolder(): void;
  onReveal(): void;
}) {
  const target = s.target;
  const p = s.per[target];
  const e = effective(p, info.projectRate);
  const put = (patch: Partial<TargetSettings>) => set((x) => ({ ...x, per: { ...x.per, [x.target]: { ...x.per[x.target], ...patch } } }));
  const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
  const zipped = target === "stems" && (p.zip || (s.folder !== "folder" && !(s.folder === "bounces" && info.bounces)));
  const vars = { project: info.project, target: T.targets[target], track: info.stems[0]?.name ?? "Track", n: 1, version: s.version + 1, date: new Date() };
  const preview = zipped ? fileName("{project} stems", vars, s.stamp) : fileName(p.name, vars, s.stamp);
  const ext = { wav: "wav", aiff: "aif", flac: "flac", mp3: "mp3" }[e.format];
  const folderValue = s.folder === "folder" && s.folderPath ? "folder" : s.folder === "bounces" && info.bounces ? "bounces" : s.folder === "folder" ? "pick" : "download";
  const noStems = target === "stems" && info.stems.length === 0 && !p.withMix;

  // Esc sluit, zoals elk ander venster (niet tijdens het exporteren).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || busy || ev.defaultPrevented) return;
      if (document.querySelector(".ctxmenu, .selmenu")) return; // eerst een open keuzelijst
      ev.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <div className="win-overlay" onPointerDown={(ev) => ev.target === ev.currentTarget && !busy && onClose()}>
      <div className="win xwin" role="dialog" aria-label={T.title}>
        <div className="wt">
          <span>{T.title}</span>
          <button className="b dark" disabled={!!busy} onClick={onClose} aria-label={T.close}>×</button>
        </div>
        <div className="xgoals" role="tablist">
          {(["mix", "stems", "premaster", "master"] as ExportTarget[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === target}
              className={`xgoal${t === target ? " on" : ""}`}
              disabled={!!busy}
              onClick={() => set((x) => ({ ...x, target: t }))}
            >
              <svg viewBox="0 0 34 26" aria-hidden>{ICON[t]}</svg>
              <b>{T.targets[t]}</b>
              <i>{summary(t, s.per[t], info.projectRate, info.stems.length)}</i>
            </button>
          ))}
        </div>
        <fieldset className="xbody" disabled={!!busy}>
          <Row k={T.range}>
            <Seg
              value={s.range}
              onPick={(range) => set((x) => ({ ...x, range }))}
              options={[
                { v: "song", label: T.ranges.song },
                { v: "sel", label: T.ranges.sel, off: !info.hasSel },
                { v: "loop", label: T.ranges.loop, off: !info.hasLoop },
                { v: "markers", label: T.ranges.markers, off: info.sections.length < 2 },
              ]}
            />
            {s.range === "markers" && info.sections.length > 1 && (
              <span className="xmark">
                <Select value={String(s.markers.from)} onChange={(ev) => set((x) => ({ ...x, markers: { from: +ev.target.value, to: Math.max(+ev.target.value, x.markers.to) } }))}>
                  {info.sections.map((n, i) => <option key={i} value={i}>{n}</option>)}
                </Select>
                <span className="dim">–</span>
                <Select value={String(Math.max(s.markers.from, s.markers.to))} onChange={(ev) => set((x) => ({ ...x, markers: { from: x.markers.from, to: +ev.target.value } }))}>
                  {info.sections.map((n, i) => <option key={i} value={i} disabled={i < s.markers.from}>{n}</option>)}
                </Select>
              </span>
            )}
            <span className="dim num">{info.rangeText}</span>
          </Row>
          <Row k={T.tail}>
            <Seg<Tail> value={s.tail} onPick={(tail) => set((x) => ({ ...x, tail }))} options={[{ v: 0, label: T.tailOff }, { v: 2, label: "2 s" }, { v: 5, label: "5 s" }, { v: -1, label: T.tailAuto }]} />
            <span className="dim">{T.silence}</span>
            <NumBox value={s.pre} min={0} max={10} unit={T.before} onChange={(pre) => set((x) => ({ ...x, pre }))} />
            <NumBox value={s.post} min={0} max={10} unit={T.after} onChange={(post) => set((x) => ({ ...x, post }))} />
          </Row>
          <Row k={T.format}>
            <Seg value={p.format} onPick={(format) => put({ format })} options={[{ v: "wav", label: "WAV" }, { v: "aiff", label: "AIFF" }, { v: "flac", label: "FLAC" }, { v: "mp3", label: "MP3" }]} />
            {p.format === "mp3" ? (
              <Seg value={p.kbps} onPick={(kbps) => put({ kbps })} options={[{ v: 320, label: "320" }, { v: 256, label: "256" }, { v: 192, label: "192" }]} />
            ) : (
              <Seg value={e.bits} onPick={(bits) => put({ bits })} options={[{ v: 16, label: "16" }, { v: 24, label: "24" }, { v: 32, label: T.float, off: p.format !== "wav" }]} />
            )}
            <Select value={String(p.rate)} onChange={(ev) => put({ rate: +ev.target.value })}>
              <option value="0">{T.projectRate(khz(info.projectRate))}</option>
              {RATES.map((r) => <option key={r} value={r} disabled={p.format === "mp3" && r > 48000}>{khz(r)}</option>)}
            </Select>
            <Seg value={p.mono ? "m" : "s"} onPick={(v) => put({ mono: v === "m" })} options={[{ v: "s", label: T.stereo }, { v: "m", label: T.mono }]} />
            {e.bits === 16 && p.format !== "mp3" && <Check on={p.dither} label={T.dither} onChange={(dither) => put({ dither })} />}
          </Row>
          {target === "mix" && (
            <>
              <Row k={T.normalize}>
                <Seg
                  value={p.normalize.kind}
                  onPick={(k) => put({ normalize: k === "peak" ? { kind: "peak", db: -1 } : k === "lufs" ? { kind: "lufs", lufs: -14, ceiling: -1 } : { kind: "off" } })}
                  options={[{ v: "off", label: T.normOff }, { v: "peak", label: T.normPeak }, { v: "lufs", label: T.normLufs }]}
                />
                {p.normalize.kind === "peak" && <NumBox value={p.normalize.db} min={-30} max={0} unit="dBFS" onChange={(db) => put({ normalize: { kind: "peak", db } })} />}
                {p.normalize.kind === "lufs" && (
                  <>
                    <NumBox value={p.normalize.lufs} min={-40} max={-5} unit="LUFS" onChange={(lufs) => put({ normalize: { kind: "lufs", lufs, ceiling: p.normalize.kind === "lufs" ? p.normalize.ceiling : -1 } })} />
                    <NumBox value={p.normalize.ceiling} min={-12} max={0} unit="dBTP" onChange={(ceiling) => put({ normalize: { kind: "lufs", lufs: p.normalize.kind === "lufs" ? p.normalize.lufs : -14, ceiling } })} />
                  </>
                )}
              </Row>
              <Row k={T.include}>
                <Check on={p.click} label={T.click} onChange={(click) => put({ click })} />
              </Row>
            </>
          )}
          {target === "stems" && (
            <>
              <Row k={T.stems}>
                <Seg value={p.stemsBy} onPick={(stemsBy) => put({ stemsBy })} options={[{ v: "tracks", label: T.byTracks }, { v: "groups", label: T.byGroups }]} />
                <Seg value={p.dry ? "d" : "w"} onPick={(v) => put({ dry: v === "d" })} options={[{ v: "d", label: T.dry }, { v: "w", label: T.wet }]} />
                <Check on={p.withMix} label={T.withMix} onChange={(withMix) => put({ withMix })} />
                <Check on={p.click} label={T.click} onChange={(click) => put({ click })} />
                <Check on={p.zip} label={T.zip} onChange={(zip) => put({ zip })} />
              </Row>
              <Row k="">
                {info.stems.length ? (
                  <span className="xtrks">
                    {info.stems.map((x) => (
                      <span key={x.id} style={{ "--c": x.color } as React.CSSProperties}>{x.name}</span>
                    ))}
                  </span>
                ) : (
                  <span className="dim">{T.noStems}</span>
                )}
              </Row>
            </>
          )}
          {target === "premaster" && (
            <Row k={T.headroom}>
              <NumBox value={p.headroom} min={-24} max={0} unit={T.peakUnit} onChange={(headroom) => put({ headroom })} />
              <Check on={p.bypassLimiter} label={T.bypassLimiter} onChange={(bypassLimiter) => put({ bypassLimiter })} />
            </Row>
          )}
          {target === "master" && (
            <Row k={T.loudness}>
              <Seg
                value={LOUD_PRESETS.find((x) => x.lufs === p.loudness.lufs)?.id ?? "custom"}
                onPick={(id) => {
                  const pr = LOUD_PRESETS.find((x) => x.id === id);
                  put({ loudness: pr ? { lufs: pr.lufs, ceiling: p.loudness.ceiling } : { ...p.loudness, lufs: -18 } });
                }}
                options={[
                  ...LOUD_PRESETS.map((x) => ({ v: x.id as string, label: `${T.presets[x.id]} ${x.lufs}` })),
                  { v: "custom", label: T.custom },
                ]}
              />
              {!LOUD_PRESETS.some((x) => x.lufs === p.loudness.lufs) && (
                <NumBox value={p.loudness.lufs} min={-40} max={-5} unit="LUFS" onChange={(lufs) => put({ loudness: { ...p.loudness, lufs } })} />
              )}
              <NumBox value={p.loudness.ceiling} min={-12} max={0} unit="dBTP" onChange={(ceiling) => put({ loudness: { ...p.loudness, ceiling } })} />
            </Row>
          )}
          <div className="xsep" />
          <Row k={T.name}>
            <input
              className="xname"
              value={p.name}
              spellCheck={false}
              onChange={(ev) => put({ name: ev.target.value })}
              onKeyDown={(ev) => ev.stopPropagation()}
              aria-label={T.name}
            />
            <span className="xtoks">
              {NAME_TOKENS.map((k) => (
                <button key={k} type="button" className="xtok" onClick={() => put({ name: `${p.name}${p.name.endsWith(" ") || !p.name ? "" : " "}{${k}}` })}>{k}</button>
              ))}
            </span>
            <Check on={s.stamp} label={T.stamp} onChange={(stamp) => set((x) => ({ ...x, stamp }))} />
          </Row>
          <Row k={T.folder}>
            <Select
              value={folderValue}
              onChange={(ev) => {
                const v = ev.target.value;
                if (v === "pick") onPickFolder();
                else if (v === "folder") set((x) => ({ ...x, folder: "folder" }));
                else set((x) => ({ ...x, folder: v as "bounces" | "download" }));
              }}
            >
              {info.bounces && <option value="bounces">{T.bounces}</option>}
              {info.canPick && s.folderPath && <option value="folder">{s.folderPath.split(/[\\/]/).pop()}</option>}
              {info.canPick && <option value="pick">{T.choose}</option>}
              <option value="download">{T.downloads}</option>
            </Select>
            {folderValue !== "download" && <Check on={s.reveal} label={isMac ? T.reveal : T.revealWin} onChange={(reveal) => set((x) => ({ ...x, reveal }))} />}
          </Row>
        </fieldset>
        <div className="xfoot">
          {busy ? (
            <>
              <span className="dim xstep">{busy.label} {busy.total > 2 ? `${Math.min(busy.done + 1, busy.total)} / ${busy.total}` : ""}</span>
              <span className="xbar"><i style={{ width: `${Math.round((busy.done / Math.max(1, busy.total)) * 100)}%` }} /></span>
              <button className="b" onClick={onCancel}>{T.cancel}</button>
            </>
          ) : result ? (
            <>
              <span className="xmeas">
                <span title={result.where}>{result.files.length > 1 ? T.done(result.files.length) : result.where.split(/[\\/]/).pop()}</span>
                {result.lufs != null && <span>I <b>{result.lufs.toFixed(1)} LUFS</b></span>}
                {result.truePeak != null && <span>TP <b className={result.truePeak > 0 ? "hot" : ""}>{result.truePeak.toFixed(1)} dBTP</b></span>}
                <span>{fmtLen(result.seconds)}</span>
              </span>
              {result.where.includes("/") || result.where.includes("\\") ? <button className="b" onClick={onReveal}>{isMac ? T.reveal : T.revealWin}</button> : null}
              <button className="b on" onClick={onRun}>{T.go}</button>
            </>
          ) : (
            <>
              <span className="xout" title={`${preview}.${ext}`}>
                {error ? <span className="warn">{error}</span> : info.missing ? <span className="warn">{T.missing}</span> : `${preview}.${zipped ? "zip" : ext}`}
              </span>
              <button className="b on" disabled={noStems} onClick={onRun}>{T.go}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function fmtLen(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}
