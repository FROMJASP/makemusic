"use client";

// Expression map van een spoor (articulation.ts, zoals Cubase): een rij per articulatie met wat het instrument moet
// krijgen om te wisselen (keyswitch-noot, CC met waarde, programmawissel, kanaal). Bovenaan de ingebouwde maps om
// mee te beginnen. Een leeg veld is "niets". De noten kiezen hun articulatie in de piano roll.

import { useEffect } from "react";
import { ART } from "@/i18n/articulation";
import { ART_TEMPLATES, MAX_ARTS, cleanArtMap, parseKey, type ArtMap, type Articulation } from "@/lib/articulation";
import { pitchName } from "@/lib/midi";
import { useDragWindow } from "./useDragWindow";
import "./artmap.css";

const num = (s: string, lo: number, hi: number) => {
  const t = s.trim();
  if (!/^\d+$/.test(t)) return undefined;
  return Math.max(lo, Math.min(hi, Number(t)));
};

export function ExpressionMapWindow({ trackName, map, onChange, onClose }: {
  trackName: string;
  map: ArtMap | undefined;
  /** Undefined haalt de map weg. */
  onChange(map: ArtMap | undefined): void;
  onClose(): void;
}) {
  const W = 420;
  const win = useDragWindow("artmap", W, () => ({ x: Math.round((window.innerWidth - W) / 2), y: 120 }));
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

  const arts = map?.arts ?? [];
  const put = (next: Articulation[]) => onChange(next.length ? (cleanArtMap({ name: map?.name ?? "", arts: next }) ?? undefined) : undefined);
  const set = (i: number, a: Articulation) => put(arts.map((x, k) => (k === i ? a : x)));
  const field = (i: number, k: keyof Articulation, v: unknown) => {
    const a: Articulation = { ...arts[i] };
    if (v === undefined || v === "") delete a[k];
    else (a as unknown as Record<string, unknown>)[k] = v;
    set(i, a);
  };
  const add = () => put([...arts, { id: crypto.randomUUID().slice(0, 8), name: `Art ${arts.length + 1}` }]);
  const stop = (e: React.KeyboardEvent) => e.stopPropagation();

  return (
    <div className="fxwin artwin" role="dialog" aria-label={ART.title} style={{ ...win.style, width: W }}>
      <div className="wt" {...win.handle}>
        <span>{ART.title} · {trackName}</span>
        <button className="b dark x" title={ART.close} onClick={onClose}>×</button>
      </div>
      <div className="fxb">
        <div className="arttpl">
          {ART_TEMPLATES.map((t) => (
            <button key={t.id} className={`b dark ${map?.name === t.map().name ? "on" : ""}`} onClick={() => onChange(t.map())}>{ART.templates[t.id] ?? t.id}</button>
          ))}
        </div>
        {arts.length > 0 && (
          <div className="artrow head">
            <span>{ART.name}</span><span>{ART.short}</span><span>{ART.key}</span><span>{ART.cc}</span><span>{ART.value}</span><span>{ART.program}</span><span>{ART.channel}</span><span />
          </div>
        )}
        {arts.map((a, i) => (
          <div key={a.id} className="artrow" data-art={a.id}>
            <input data-f="name" defaultValue={a.name} onKeyDown={stop} onBlur={(e) => e.target.value !== a.name && field(i, "name", e.target.value)} />
            <input data-f="short" data-noemoji defaultValue={a.short ?? ""} maxLength={4} onKeyDown={stop} onBlur={(e) => field(i, "short", e.target.value.trim() || undefined)} />
            <input data-f="key" data-noemoji key={`k${a.key}`} defaultValue={a.key !== undefined ? pitchName(a.key) : ""} placeholder="C1" onKeyDown={stop} onBlur={(e) => field(i, "key", parseKey(e.target.value))} />
            <input data-f="cc" data-noemoji key={`c${a.cc?.num}`} defaultValue={a.cc?.num ?? ""} onKeyDown={stop} onBlur={(e) => {
              const n = num(e.target.value, 0, 119);
              field(i, "cc", n === undefined ? undefined : { num: n, v: a.cc?.v ?? 0 });
            }} />
            <input data-f="ccv" data-noemoji key={`v${a.cc?.v}`} defaultValue={a.cc?.v ?? ""} disabled={!a.cc} onKeyDown={stop} onBlur={(e) => a.cc && field(i, "cc", { num: a.cc.num, v: num(e.target.value, 0, 127) ?? 0 })} />
            <input data-f="program" data-noemoji key={`p${a.program}`} defaultValue={a.program !== undefined ? a.program + 1 : ""} onKeyDown={stop} onBlur={(e) => {
              const n = num(e.target.value, 1, 128);
              field(i, "program", n === undefined ? undefined : n - 1);
            }} />
            <input data-f="ch" data-noemoji key={`h${a.ch}`} defaultValue={a.ch ? `+${a.ch}` : ""} placeholder="+0" onKeyDown={stop} onBlur={(e) => field(i, "ch", num(e.target.value.replace("+", ""), 0, 15) || undefined)} />
            <button className="b dark" title={ART.remove} onClick={() => put(arts.filter((_, k) => k !== i))}>×</button>
          </div>
        ))}
        <div className="artf">
          <button className="b dark" disabled={arts.length >= MAX_ARTS} onClick={add}>+ {ART.add}</button>
          {arts.length > 0 && <button className="b dark" onClick={() => onChange(undefined)}>{ART.clear}</button>}
        </div>
      </div>
    </div>
  );
}
