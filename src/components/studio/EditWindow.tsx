"use client";

// Het Edit-venster van de studio, in de stijl van Pro Tools (docs/architectuur.md).
// Tijdlijn met rulers (maten, tijd, toonsoort, akkoorden, markers), sporen met
// de echte opnames, en rechts het Theory-paneel. Alles wat er staat komt uit het
// stuk en uit de gecontroleerde theoriecode; hier wordt niets met de hand gezet.
//
// De tellers en de afspeelpositie gaan buiten React om (refs), zoals de meters
// elders in de app: zestig keer per seconde de staat verzetten laat alles
// hertekenen.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Song, Take } from "@/db/schema";
import type { Lang } from "@/i18n/dict";
import { STUDIO, StudioDict } from "@/i18n/studio";
import { flatBars, sectionKey, totalBars, tracksOf } from "@/lib/song";
import {
  analyzeChord,
  chordSpelling,
  chordTones,
  degreeOf,
  diatonicChords,
  Key,
  noteName,
  parseChord,
} from "@/lib/theory";
import { keySignature } from "@/lib/keyfacts";
import { voicingsFor, Voicing } from "@/lib/chords";
import { playBars, Transport } from "@/lib/audio";
import { CompTransport, peaksFor, playComp, slicesFrom, takeIsHere, takeRange } from "@/lib/comp";
import { compForTrack, formatBbt, formatLength, formatMinSec, trackOfTake } from "@/lib/timeline";
import { useAudioSettings } from "@/lib/audioSettings";

const TRACK_COLORS = ["#e7a33b", "#d9823f", "#3fbf9f", "#3aa0c9", "#7b7bf0", "#e0629a", "#a8c94f", "#b58ae8", "#c9b45a"];
const MARKER_COLORS = ["#c9a26a", "#4fd3b5", "#f0a83c", "#b58ae8", "#e0629a", "#8fb4ff"];
const ROLE_COLOR: Record<number, string> = { 1: "var(--root)", 3: "var(--third)", 5: "var(--fifth)", 7: "#b79cff" };

const dbToGain = (db: number) => Math.pow(10, db / 20);

function keyName(k: Key, s: StudioDict) {
  return `${k.tonic} ${k.mode === "major" ? s.major : s.minor}`;
}

export function EditWindow({ song, takes, lang }: { song: Song; takes: Take[]; lang: Lang }) {
  const s = STUDIO[lang];
  const data = song.data;
  const bpm = data.bpm ?? 92;
  const bars = useMemo(() => flatBars(data), [data]);
  const total = Math.max(1, totalBars(data));
  const tracks = tracksOf(data);
  const firstTrackId = tracks[0].id;
  const [settings] = useAudioSettings();

  // ---------------------------------------------------------------- weergave
  const [barW, setBarW] = useState(72);
  const [cursor, setCursor] = useState(0); // in maten, vanaf nul
  const [sel, setSel] = useState<{ from: number; to: number } | null>(data.loop ? { from: data.loop.from, to: data.loop.to + 1 } : null);
  const [selected, setSelected] = useState(firstTrackId);
  const [click, setClick] = useState(true);
  const [countIn, setCountIn] = useState(false);
  const [loop, setLoop] = useState(!!data.loop);
  const chordGuide = true; // dempen gaat via de M van het begeleidingsspoor
  const [mute, setMute] = useState<Record<string, boolean>>({});
  const [solo, setSolo] = useState<Record<string, boolean>>({});
  const [playing, setPlaying] = useState(false);

  const mainRef = useRef<HTMLSpanElement>(null);
  const subRef = useRef<HTMLSpanElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const transport = useRef<Transport | null>(null);
  const comps = useRef<CompTransport[]>([]);

  const showPos = useCallback(
    (pos: number) => {
      if (mainRef.current) mainRef.current.textContent = formatBbt(pos);
      if (subRef.current) subRef.current.textContent = formatMinSec(pos, bpm);
      if (headRef.current) headRef.current.style.transform = `translateX(${pos * barW}px)`;
    },
    [barW, bpm],
  );
  useEffect(() => showPos(cursor), [cursor, showPos]);

  // ---------------------------------------------------------------- afspelen
  const anySolo = Object.values(solo).some(Boolean);
  const audible = (id: string) => (anySolo ? !!solo[id] : !mute[id]);

  const stop = useCallback(() => {
    transport.current?.stop();
    transport.current = null;
    comps.current.forEach((c) => c.stop());
    comps.current = [];
    setPlaying(false);
  }, []);

  const play = useCallback(async () => {
    if (transport.current) return stop();
    const from = sel ? sel.from : Math.floor(cursor);
    const to = sel ? sel.to : total;
    const length = to - from;
    if (length <= 0) return;
    const looping = loop && !!sel;
    setPlaying(true);

    const t = await playBars(
      bars.slice(from, to),
      {
        bpm,
        metronome: click && audible("__click"),
        countIn,
        loop: looping ? { times: null } : null,
        chords: chordGuide && audible("__chords"),
      },
      {
        onBar(i) {
          if (i === null) {
            transport.current = null;
            comps.current = [];
            setPlaying(false);
            showPos(cursor);
          }
        },
        onTick(t) {
          if (t < 0) return;
          showPos(from + (looping ? t % length : Math.min(t, length)));
        },
        onLap(lap) {
          // De volgende ronde alvast inplannen, zodat hij op tijd klinkt.
          if (looping && transport.current) startComps(from, to, transport.current.startsAt + (lap + 1) * length * transport.current.barDur, transport.current.barDur);
        },
      },
    );
    transport.current = t;
    startComps(from, to, t.startsAt, t.barDur);

    function startComps(a: number, b: number, at: number, barDur: number) {
      for (const tr of tracks) {
        if (!audible(tr.id)) continue;
        const own = takes.filter((tk) => trackOfTake(tk, firstTrackId) === tr.id);
        const slices = slicesFrom(compForTrack(data, takes, tr.id, firstTrackId), own, a, b - 1);
        if (!slices.length) continue;
        void playComp(slices, { startAt: at, originBar: a, barDur, gain: dbToGain(tr.volumeDb ?? 0), pan: tr.pan }, () => {}).then(
          (c) => c && comps.current.push(c),
        );
      }
    }
    // audible en tracks veranderen niet tijdens het afspelen; alleen bij een nieuwe start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, cursor, total, loop, bars, bpm, click, countIn, chordGuide, mute, solo, stop, showPos]);

  // Spatie: afspelen of stoppen. Enter: naar het begin.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.code === "Space") {
        e.preventDefault();
        void play();
      } else if (e.key === "Enter") {
        e.preventDefault();
        stop();
        setSel(null);
        setCursor(0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play, stop]);
  useEffect(() => stop, [stop]);

  // ---------------------------------------------------------------- selecteren
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const barAt = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(total, (e.clientX - r.left) / barW));
  };
  const onDown = (e: React.PointerEvent<HTMLElement>) => {
    if (playing) stop();
    e.currentTarget.setPointerCapture(e.pointerId);
    const b = Math.floor(barAt(e));
    drag.current = { start: b, moved: false };
    setCursor(b);
    setSel(null);
  };
  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const b = Math.floor(barAt(e));
    if (b === drag.current.start && !drag.current.moved) return;
    drag.current.moved = true;
    const a = drag.current.start;
    setSel({ from: Math.min(a, b), to: Math.max(a, b) + 1 });
    setCursor(Math.min(a, b));
  };
  const onUp = () => {
    drag.current = null;
  };
  const tlProps = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp };

  // ---------------------------------------------------------------- inhoud
  const width = total * barW;
  const sections = useMemo(
    () =>
      data.sections.map((sec, i) => ({
        name: sec.name,
        from: data.sections.slice(0, i).reduce((n, x) => n + x.bars.length, 0),
        len: sec.bars.length,
        key: sectionKey(data, sec),
        color: MARKER_COLORS[i % MARKER_COLORS.length],
      })),
    [data],
  );
  const curBar = Math.min(total - 1, Math.floor(cursor));
  const curSection = sections.find((x) => curBar >= x.from && curBar < x.from + x.len);
  const secondsLabel = Array.from({ length: Math.ceil((total * 4 * 60) / bpm / 5) + 1 }, (_, i) => i * 5);
  const gridBg = `repeating-linear-gradient(90deg, transparent 0 ${barW - 1}px, rgba(255,255,255,.07) ${barW - 1}px ${barW}px)`;
  const lat = settings.latencyMs;

  return (
    <div className="studio">
      <div className="appbar">
        <a href="/stukken">‹ {s.back}</a>
        <span className="ttl">
          {s.edit}: {song.title}
        </span>
      </div>

      {/* gereedschapsbalk */}
      <div className="tools">
        <div className="col">
          <div className="row">
            <button className="b dark" title={s.zoomOut} onClick={() => setBarW((w) => Math.max(24, Math.round(w / 1.25)))}>
              −
            </button>
            <button className="b dark" title={s.zoomIn} onClick={() => setBarW((w) => Math.min(240, Math.round(w * 1.25)))}>
              +
            </button>
          </div>
          <div className="row">
            <span className="b dark" style={{ width: 92, justifyContent: "space-between" }}>
              <span>{s.grid}</span>
              <span className="num" style={{ color: "var(--lcd)" }}>
                {s.gridBar}
              </span>
            </span>
          </div>
        </div>
        <div className="lcdbox counter">
          <span className="k">{s.main}</span>
          <span className="big num" ref={mainRef} />
          <span className="k">{s.sub}</span>
          <span className="sub num" ref={subRef} />
        </div>
        <div className="lcdbox mini num">
          <span className="k">{s.start}</span>
          <span className="v">{formatBbt(sel ? sel.from : cursor)}</span>
          <span className="k">{s.end}</span>
          <span className="v">{formatBbt(sel ? sel.to : cursor)}</span>
          <span className="k">{s.length}</span>
          <span className="v">{formatLength(sel ? sel.to - sel.from : 0)}</span>
        </div>
        <div className="transport">
          <button className="b" title={s.toStart} onClick={() => { stop(); setSel(null); setCursor(0); }}>
            <svg className="ico" viewBox="0 0 12 12"><path d="M2 2v8M10 2 4 6l6 4z" fill="currentColor" /></svg>
          </button>
          <button className="b" title={s.stop} onClick={stop}>
            <svg className="ico" viewBox="0 0 12 12"><rect x="2" y="2" width="8" height="8" fill="currentColor" /></svg>
          </button>
          <button className={`b ${playing ? "on" : ""}`} title={s.play} onClick={() => void play()}>
            <svg className="ico" viewBox="0 0 12 12"><path d="M3 1.5v9l7-4.5z" fill={playing ? "#fff" : "#5fe08a"} /></svg>
          </button>
          <button className={`b ${loop ? "on" : ""}`} title={s.loop} onClick={() => setLoop((v) => !v)}>
            <svg className="ico" viewBox="0 0 14 12"><path d="M2 8V5a2 2 0 0 1 2-2h7l-2-2M12 4v3a2 2 0 0 1-2 2H3l2 2" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        </div>
        <div className="lcdbox mini num">
          <span className="k">{s.tempo}</span>
          <span className="v">{bpm.toFixed(2)}</span>
          <span className="k">{s.meter}</span>
          <span className="v">4/4</span>
          <span className="k">{s.key}</span>
          <span className="v">{keyName(data.key, s)}</span>
        </div>
        <div className="col">
          <div className="row">
            <button className={`b ${click ? "on" : ""}`} onClick={() => setClick((v) => !v)}>{s.click}</button>
            <button className={`b ${countIn ? "on" : ""}`} onClick={() => setCountIn((v) => !v)}>{s.countIn}</button>
          </div>
        </div>
        {lat !== null && (
          <div className="lcdbox mini num" style={{ marginLeft: "auto" }}>
            <span className="k">Round trip</span>
            <span className="v">{lat.toFixed(1)} ms</span>
          </div>
        )}
      </div>

      <div className="main">
        {/* lijst met sporen */}
        <div className="side">
          <div className="ph">{s.tracks}</div>
          <div className="list" style={{ flex: 1 }}>
            <div><i style={{ background: "#8c8c8c" }} />{s.clickTrack}</div>
            <div><i style={{ background: "#d0b070" }} />{s.chordTrack}</div>
            {tracks.map((tr, i) => (
              <div key={tr.id} className={selected === tr.id ? "s" : ""} onClick={() => setSelected(tr.id)}>
                <i style={{ background: tr.color ?? TRACK_COLORS[i % TRACK_COLORS.length] }} />
                {tr.name}
              </div>
            ))}
          </div>
        </div>

        {/* tijdlijn */}
        <div className="edit">
          <div style={{ position: "relative", minWidth: "max-content" }}>
            <div className="lane ruler">
              <div className="hd">{s.barsBeats}</div>
              <div className="tl num" style={{ width }} {...tlProps}>
                {Array.from({ length: total }, (_, i) => (
                  <span key={i} className="t" style={{ left: i * barW }}>{(barW >= 36 || i % 2 === 0) ? i + 1 : ""}</span>
                ))}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.minSec}</div>
              <div className="tl num" style={{ width }} {...tlProps}>
                {secondsLabel.map((sec) => (
                  <span key={sec} className="t" style={{ left: ((sec * bpm) / 240) * barW }}>
                    {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}
                  </span>
                ))}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.keyRuler}</div>
              <div className="tl" style={{ width }} {...tlProps}>
                {sections
                  .filter((x, i) => i === 0 || x.key.tonic !== sections[i - 1].key.tonic || x.key.mode !== sections[i - 1].key.mode)
                  .map((x) => {
                    const sig = keySignature(x.key);
                    const sigText = sig.type === "none" ? "" : ` · ${sig.count} ${sig.type === "sharps" ? "#" : "b"} (${sig.notes.join(" ")})`;
                    return (
                      <span key={x.from} className="kb" style={{ left: x.from * barW, right: 0 }}>
                        {keyName(x.key, s)}{sigText}
                      </span>
                    );
                  })}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.chords}</div>
              <div className="tl" style={{ width }} {...tlProps}>
                {bars.map((b, i) => {
                  const ch = b.chord.trim() ? parseChord(b.chord) : null;
                  const deg = ch ? analyzeChord(ch, b.key) : null;
                  return (
                    <span key={i} className={`t ch ${i === curBar ? "cur" : ""}`} style={{ left: i * barW, width: barW, overflow: "hidden" }}>
                      {b.chord.trim()}
                      {deg && barW >= 48 && <small>{deg.numeral}</small>}
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="lane ruler">
              <div className="hd">{s.markers}</div>
              <div className="tl" style={{ width }} {...tlProps}>
                {sections.map((x) => (
                  <span key={x.from} className="mk" style={{ left: x.from * barW + 2, background: x.color }}>
                    {x.name}
                  </span>
                ))}
              </div>
            </div>

            {/* klik en akkoordbegeleiding: echte sporen die je kunt dempen */}
            <PseudoTrack name={s.clickTrack} color="#8c8c8c" info={s.click} width={width} grid={gridBg} tl={tlProps}
              muted={!!mute.__click} soloed={!!solo.__click}
              onMute={() => setMute((m) => ({ ...m, __click: !m.__click }))}
              onSolo={() => setSolo((m) => ({ ...m, __click: !m.__click }))} />
            <PseudoTrack name={s.chordTrack} color="#d0b070" info={s.instrument} width={width} grid={gridBg} tl={tlProps}
              muted={!!mute.__chords} soloed={!!solo.__chords}
              onMute={() => setMute((m) => ({ ...m, __chords: !m.__chords }))}
              onSolo={() => setSolo((m) => ({ ...m, __chords: !m.__chords }))}>
              {bars.map((b, i) => b.chord.trim() ? (
                <div key={i} className="clip" style={{ left: i * barW + 1, width: barW - 2, background: "color-mix(in srgb,#d0b070 55%,#262628)" }}>
                  <span className="cn" style={{ background: "#d0b070" }}>{b.chord}</span>
                </div>
              ) : null)}
            </PseudoTrack>

            {tracks.map((tr, i) => {
              const color = tr.color ?? TRACK_COLORS[i % TRACK_COLORS.length];
              const own = takes.filter((tk) => trackOfTake(tk, firstTrackId) === tr.id);
              const comp = compForTrack(data, takes, tr.id, firstTrackId);
              return (
                <div key={tr.id} className={`lane trk ${selected === tr.id ? "sel" : ""}`} onClick={() => setSelected(tr.id)}>
                  <div className="hd">
                    <span className="cb" style={{ background: color }} />
                    <div className="nmcol">
                      <div className="name">{tr.name}</div>
                      <div className="btns">
                        <button className="b rec" disabled title="Record arm">●</button>
                        <button className="b inp" disabled title="Input monitor">I</button>
                        <button className={`b solo ${solo[tr.id] ? "on" : ""}`} onClick={() => setSolo((m) => ({ ...m, [tr.id]: !m[tr.id] }))}>S</button>
                        <button className={`b mute ${mute[tr.id] ? "on" : ""}`} onClick={() => setMute((m) => ({ ...m, [tr.id]: !m[tr.id] }))}>M</button>
                      </div>
                    </div>
                    <div className="info">
                      <span className="slot num">{s.input(tr.channel + 1, !!tr.stereo)}</span>
                      <span className="slot">{s.takes(own.length)}</span>
                    </div>
                    <div className="vol num">
                      <span>vol <b>{(tr.volumeDb ?? 0).toFixed(1)}</b></span>
                      <span>pan <b>{tr.pan ? (tr.pan < 0 ? `<${Math.round(-tr.pan * 100)}` : `${Math.round(tr.pan * 100)}>`) : "0"}</b></span>
                    </div>
                  </div>
                  <div className="tl" style={{ width }} {...tlProps}>
                    <div className="grid" style={{ background: gridBg }} />
                    {own.map((tk) => (
                      <Clip key={tk.id} take={tk} color={color} barW={barW} bpm={bpm} chosen={(bar) => comp[String(bar)] === tk.id} away={s.notOnThisComputer} />
                    ))}
                  </div>
                </div>
              );
            })}

            {sel && <div className="selr" style={{ left: `calc(var(--hd) + ${sel.from * barW}px)`, width: (sel.to - sel.from) * barW }} />}
            <div className="cursor" style={{ left: `calc(var(--hd) + ${cursor * barW}px)` }} />
            <div className="playhead" ref={headRef} style={{ left: "var(--hd)", opacity: playing ? 1 : 0 }} />
          </div>
        </div>

        {/* theorie */}
        <div className="dock">
          <div className="dtab"><span className="on">{s.theory}</span></div>
          <Theory bar={bars[curBar]} barIndex={curBar} section={curSection?.name} s={s} />
        </div>
      </div>

      <div className="status num">
        <span>{song.title}</span>
        <span>{keyName(data.key, s)} · {bpm} bpm · {total} bars</span>
        <span className="r">{s.saved(new Date(song.updatedAt).toLocaleString(lang === "nl" ? "nl-NL" : "en-GB", { dateStyle: "short", timeStyle: "short" }))}</span>
      </div>
    </div>
  );
}

function PseudoTrack({
  name, color, info, width, grid, tl, muted, soloed, onMute, onSolo, children,
}: {
  name: string; color: string; info: string; width: number; grid: string;
  tl: Record<string, unknown>; muted: boolean; soloed: boolean;
  onMute: () => void; onSolo: () => void; children?: React.ReactNode;
}) {
  return (
    <div className="lane trk">
      <div className="hd">
        <span className="cb" style={{ background: color }} />
        <div className="nmcol">
          <div className="name">{name}</div>
          <div className="btns">
            <button className={`b solo ${soloed ? "on" : ""}`} onClick={onSolo}>S</button>
            <button className={`b mute ${muted ? "on" : ""}`} onClick={onMute}>M</button>
          </div>
        </div>
        <div className="info"><span className="slot">{info}</span></div>
      </div>
      <div className="tl" style={{ width }} {...tl}>
        <div className="grid" style={{ background: grid }} />
        {children}
      </div>
    </div>
  );
}

/** Eén opname op de tijdlijn, met golfvorm; maten die niet gekozen zijn gedimd. */
function Clip({ take, color, barW, bpm, chosen, away }: {
  take: Take; color: string; barW: number; bpm: number; chosen: (bar: number) => boolean; away: string;
}) {
  const { from, to } = takeRange(take);
  const bars = to - from + 1;
  const w = bars * barW;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [here, setHere] = useState(true);

  useEffect(() => {
    let alive = true;
    void takeIsHere(take).then((ok) => {
      if (!alive) return;
      setHere(ok);
      if (!ok) return;
      const buckets = Math.max(16, Math.min(4000, Math.round(w)));
      void peaksFor(take.id, buckets * 4).then((lanes) => {
        const c = canvas.current;
        if (!alive || !c || !lanes.length) return;
        // Welk deel van het bestand hier ligt: de verschuiving eraf, dan de
        // maten op het tempo waarop de opname gemaakt is.
        const dur = take.durationMs / 1000 || 1;
        const barSec = (4 * 60) / (take.bpm || bpm);
        const a = Math.max(0, take.offsetMs / 1000) / dur;
        const b = Math.min(1, (take.offsetMs / 1000 + bars * barSec) / dur);
        const ctx = c.getContext("2d");
        if (!ctx) return;
        const dpr = window.devicePixelRatio || 1;
        c.width = Math.max(1, Math.round(c.clientWidth * dpr));
        c.height = Math.max(1, Math.round(c.clientHeight * dpr));
        ctx.fillStyle = "rgba(0,0,0,.62)";
        const lane = lanes[0];
        const n = lane.length;
        for (let x = 0; x < c.width; x++) {
          const i = Math.floor((a + (x / c.width) * (b - a)) * n);
          const v = lane[Math.min(n - 1, Math.max(0, i))] ?? 0;
          const h = Math.max(1, v * c.height);
          ctx.fillRect(x, (c.height - h) / 2, 1, h);
        }
      }).catch(() => {});
    });
    return () => {
      alive = false;
    };
  }, [take, w, bars, bpm]);

  return (
    <div className={`clip ${here ? "" : "away"}`} style={{ left: from * barW, width: w - 1, background: `color-mix(in srgb, ${color} 62%, #262628)` }} title={here ? take.name : `${take.name}: ${away}`}>
      <span className="cn" style={{ background: color }}>{take.name}</span>
      <canvas ref={canvas} />
      {Array.from({ length: bars }, (_, k) => (chosen(from + k) ? null : <span key={k} className="dim" style={{ left: k * barW, width: barW }} />))}
    </div>
  );
}

/** Het Theory-paneel: het akkoord onder de cursor, uit de theoriecode. */
function Theory({ bar, barIndex, section, s }: { bar?: { chord: string; key: Key }; barIndex: number; section?: string; s: StudioDict }) {
  if (!bar) return null;
  const key = bar.key;
  const kname = `${key.tonic} ${key.mode === "major" ? s.major : s.minor}`;
  const chord = bar.chord.trim() ? parseChord(bar.chord) : null;
  const diatonic = diatonicChords(key).map((d) => {
    const name = noteName(d.root, key) + (d.quality === "min" ? "m" : d.quality === "dim" ? "dim" : "");
    return { name, numeral: d.numeral, root: d.root };
  });

  const head = (
    <div className="h">
      {s.bar(barIndex + 1)}{section ? ` · ${section}` : ""}
    </div>
  );

  if (!chord) {
    return (
      <div className="dbody">
        <div className="grp">{head}<div className="muted">{bar.chord.trim() ? `"${bar.chord}"` : s.noChord}</div></div>
        <Diatonic list={diatonic} on={null} title={s.chordsInKey(kname)} />
      </div>
    );
  }

  const deg = analyzeChord(chord, key);
  const spelled = chordSpelling(chord);
  const roleName = (d: number) =>
    d === 1 ? s.root : d === 3 ? s.third : d === 5 ? s.fifth : d === 7 ? s.seventh :
    d === 2 ? (chord.seventh ? s.ninth : s.second) : d === 4 ? s.fourth : s.sixth;
  const roles = chord.intervals.map((iv, i) => ({ name: spelled[i], d: degreeOf(iv, chord) }));
  const v: Voicing | undefined = voicingsFor(chord, key)[0];

  // Functie: alleen waar die eenduidig is. In majeur alle zeven trappen; in
  // mineur de tonica, de subdominanten en de dominant (ook V met verhoogde terts).
  const MAJ = ["T", "P", "T", "P", "D", "T", "D"] as const;
  let fn: "T" | "P" | "D" | null = null;
  if (deg.index !== null) {
    if (key.mode === "major" && deg.diatonic) fn = MAJ[deg.index];
    if (key.mode === "minor") fn = deg.index === 0 ? "T" : deg.index === 1 || deg.index === 3 ? "P" : deg.index === 4 ? "D" : null;
  }
  const fnText = fn === "T" ? s.fnTonic : fn === "P" ? s.fnPre : fn === "D" ? s.fnDom : null;

  return (
    <div className="dbody">
      <div className="grp">
        {head}
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <span className="chordbig">{bar.chord.trim()}</span>
          <span className="num" style={{ color: "var(--ink2)" }}>{deg.numeral} {s.inKey(kname)}</span>
        </div>
        <div className="roles" style={{ marginTop: 8, gridTemplateColumns: `repeat(${Math.min(roles.length, 4)}, 1fr)` }}>
          {roles.map((r, i) => (
            <div key={i} style={{ borderTopColor: ROLE_COLOR[r.d] ?? "#8fb4ff" }}>
              <b>{r.name}</b>
              <small>{r.d} {roleName(r.d)}</small>
            </div>
          ))}
        </div>
        {fnText && <div className="muted" style={{ marginTop: 8 }}>{s.fn}: {fnText}</div>}
        {!deg.diatonic && <div className="muted" style={{ marginTop: 8 }}>{s.borrowed}</div>}
      </div>
      {v && (
        <div className="grp">
          <div className="h">{s.shape}</div>
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <DarkDiagram v={v} />
            <div className="kv num">
              <span>{s.shape}</span><span>{v.frets.map((f) => (f === null ? "x" : f)).join(f2(v))}</span>
              <span>{s.notes}</span><span>{v.frets.map((f, i) => (f === null ? null : noteName(([40, 45, 50, 55, 59, 64][i] + f) % 12, key))).filter(Boolean).join(" ")}</span>
              <span>{s.form}</span><span>{s.shapeNames[v.shape] ?? v.shape}{v.partial ? ` · ${s.triadOnly}` : ""}</span>
            </div>
          </div>
        </div>
      )}
      <Diatonic list={diatonic} on={chordTones(chord)[0]} title={s.chordsInKey(kname)} quality={chord.quality} />
    </div>
  );
}

/** Scheidingsteken in een greep: bij frets boven de 9 een streepje, anders niets. */
function f2(v: Voicing) {
  return v.frets.some((f) => f !== null && f > 9) ? "-" : "";
}

function Diatonic({ list, on, title, quality }: { list: { name: string; numeral: string; root: number }[]; on: number | null; title: string; quality?: string }) {
  return (
    <div className="grp">
      <div className="h">{title}</div>
      <div className="dchips">
        {list.map((d) => {
          const isOn = on !== null && d.root === on && (quality === undefined || (quality === "min") === d.name.endsWith("m") && (quality === "dim") === d.name.endsWith("dim"));
          return (
            <span key={d.numeral} className={isOn ? "on" : ""}>
              {d.name}<small>{d.numeral}</small>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Akkoordgreep op donker, hoge E rechts zoals in elk akkoorddiagram. */
function DarkDiagram({ v }: { v: Voicing }) {
  const played = v.frets.filter((f): f is number => f !== null && f > 0);
  const max = played.length ? Math.max(...played) : 4;
  const min = played.length ? Math.min(...played) : 1;
  const start = max <= 4 ? 1 : min;
  const x0 = 14, dx = 16, y0 = 18, dy = 20;
  return (
    <svg width={110} height={118} viewBox="0 0 110 118">
      {start > 1 && <text x={x0 + 5 * dx + 6} y={y0 + dy * 0.6} fontSize="10" fill="#b4b4b4">{start}</text>}
      {Array.from({ length: 5 }, (_, f) => (
        <line key={f} x1={x0} x2={x0 + 5 * dx} y1={y0 + f * dy} y2={y0 + f * dy} stroke="#8a8a8a" strokeWidth={f === 0 && start === 1 ? 3.5 : 1} />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <line key={i} x1={x0 + i * dx} x2={x0 + i * dx} y1={y0} y2={y0 + 4 * dy} stroke="#8a8a8a" strokeWidth={1} />
      ))}
      {v.barre && (
        <rect x={x0 + v.barre.from * dx - 6} y={y0 + (v.barre.fret - start + 0.5) * dy - 6} width={(v.barre.to - v.barre.from) * dx + 12} height={12} rx={6} fill="#cfcfcf" opacity={0.85} />
      )}
      {v.frets.map((f, i) => {
        const x = x0 + i * dx;
        if (f === null) return <text key={i} x={x} y={11} fontSize="11" textAnchor="middle" fill="#e4e4e4">×</text>;
        if (f === 0) return <circle key={i} cx={x} cy={8} r={4.5} fill="none" stroke="#e4e4e4" strokeWidth={1.4} />;
        return <circle key={i} cx={x} cy={y0 + (f - start + 0.5) * dy} r={6.5} fill="#e4e4e4" />;
      })}
    </svg>
  );
}
