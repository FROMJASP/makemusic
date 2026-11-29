"use client";

// Het paneel Files rechts in de studio: je samplemappen als boom, zoeken op
// naam, voorluisteren met een klik (of vanzelf met de pijltjes) en een sample
// in je project zetten door te slepen naar een spoor of te dubbelklikken. Wat
// je erin zet wordt gekopieerd naar het project; het origineel blijft staan.
// De mappen zelf staan in src/lib/sampleLibrary.ts.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import { audioContext } from "@/lib/audio";
import {
  access,
  addFileList,
  canKeepFolders,
  children,
  fileAt,
  listRoots,
  pickFolder,
  removeRoot,
  SAMPLE_DRAG,
  search,
  type SampleNode,
  type SampleRoot,
} from "@/lib/sampleLibrary";

type Perm = "granted" | "denied" | "prompt";
type Row = SampleNode & { depth: number; root?: SampleRoot };
type Info = { seconds: number; rate: number; channels: number; peaks: Float32Array };

const PREFS = "ohmydaw-sample-browser";
function readPrefs(): { auto: boolean; vol: number } {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS) ?? "{}");
    return { auto: p.auto !== false, vol: typeof p.vol === "number" ? p.vol : 0.8 };
  } catch {
    return { auto: true, vol: 0.8 };
  }
}

// Uitgepakte samples blijven even bewaard, zodat opnieuw luisteren meteen klinkt.
const decoded = new Map<string, Promise<AudioBuffer>>();
function decode(ctx: AudioContext, path: string): Promise<AudioBuffer> {
  let p = decoded.get(path);
  if (!p) {
    p = fileAt(path).then(async (f) => {
      if (!f) throw new Error("niet gevonden");
      return ctx.decodeAudioData(await f.arrayBuffer());
    });
    p.catch(() => decoded.delete(path));
    decoded.set(path, p);
    if (decoded.size > 40) decoded.delete(decoded.keys().next().value!);
  }
  return p;
}

function peaksOf(buf: AudioBuffer, n = 240): Float32Array {
  const out = new Float32Array(n);
  const step = Math.max(1, Math.floor(buf.length / n));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let m = 0;
      const end = Math.min(d.length, (i + 1) * step);
      for (let j = i * step; j < end; j += 4) m = Math.max(m, Math.abs(d[j]));
      out[i] = Math.max(out[i], m);
    }
  }
  return out;
}

const fmt = (sec: number) => (sec < 60 ? `${sec.toFixed(sec < 10 ? 2 : 1)} s` : `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`);

export function SampleBrowser({ s, onAdd }: { s: StudioDict; onAdd: (file: File) => void }) {
  const [roots, setRoots] = useState<SampleRoot[]>([]);
  const [perm, setPerm] = useState<Record<string, Perm>>({});
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [kids, setKids] = useState<Record<string, SampleNode[]>>({});
  const [sel, setSel] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SampleNode[] | null>(null);
  const [scanned, setScanned] = useState<number | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [info, setInfo] = useState<Record<string, Info>>({});
  const [prefs, setPrefs] = useState(readPrefs);
  const listInput = useRef<HTMLInputElement>(null);

  const refreshRoots = useCallback(() => {
    void listRoots().then(async (list) => {
      const p: Record<string, Perm> = {};
      for (const r of list) p[r.id] = await access(r.id);
      setRoots(list);
      setPerm(p);
    });
  }, []);
  useEffect(refreshRoots, [refreshRoots]);

  function savePrefs(next: { auto: boolean; vol: number }) {
    setPrefs(next);
    try {
      localStorage.setItem(PREFS, JSON.stringify(next));
    } catch {
      // zonder opslag geldt het alleen nu
    }
  }

  // ---------------------------------------------------------------- voorluisteren
  const player = useRef<{ src: AudioBufferSourceNode; gain: GainNode; started: number; seconds: number } | null>(null);
  const progress = useRef<HTMLDivElement>(null);
  const stop = useCallback(() => {
    const p = player.current;
    player.current = null;
    if (p) {
      p.src.onended = null;
      try {
        p.src.stop();
      } catch {
        // al gestopt
      }
    }
    setPlaying(null);
  }, []);
  useEffect(() => stop, [stop]);

  const preview = useCallback(
    async (path: string) => {
      stop();
      const ctx = await audioContext();
      let buf: AudioBuffer;
      try {
        buf = await decode(ctx, path);
      } catch {
        return;
      }
      setInfo((m) => (m[path] ? m : { ...m, [path]: { seconds: buf.duration, rate: buf.sampleRate, channels: buf.numberOfChannels, peaks: peaksOf(buf) } }));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = prefs.vol;
      src.connect(gain).connect(ctx.destination);
      src.onended = () => {
        if (player.current?.src === src) {
          player.current = null;
          setPlaying(null);
        }
      };
      src.start();
      player.current = { src, gain, started: ctx.currentTime, seconds: buf.duration };
      setPlaying(path);
      // De voortgang loopt buiten React om, net als de playhead.
      const tick = () => {
        const p = player.current;
        if (!p || p.src !== src) {
          if (progress.current) progress.current.style.transform = "scaleX(0)";
          return;
        }
        if (progress.current) progress.current.style.transform = `scaleX(${Math.min(1, (ctx.currentTime - p.started) / p.seconds)})`;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [prefs.vol, stop],
  );
  useEffect(() => {
    if (player.current) player.current.gain.gain.value = prefs.vol;
  }, [prefs.vol]);

  // ---------------------------------------------------------------- boom
  async function toggle(path: string, force?: boolean) {
    const isOpen = open.has(path);
    const want = force ?? !isOpen;
    if (want === isOpen) return;
    const next = new Set(open);
    if (want) {
      next.add(path);
      if (!kids[path]) {
        const list = await children(path).catch(() => []);
        setKids((k) => ({ ...k, [path]: list }));
      }
    } else next.delete(path);
    setOpen(next);
  }

  async function addFolder() {
    if (!canKeepFolders()) return listInput.current?.click();
    const r = await pickFolder();
    if (!r) return;
    refreshRoots();
    void toggle(r.id, true);
  }

  async function allow(id: string) {
    const p = await access(id, true);
    setPerm((m) => ({ ...m, [id]: p }));
    if (p === "granted") void toggle(id, true);
  }

  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (path: string, depth: number) => {
      for (const n of kids[path] ?? []) {
        out.push({ ...n, depth });
        if (n.kind === "dir" && open.has(n.path)) walk(n.path, depth + 1);
      }
    };
    for (const r of roots) {
      out.push({ kind: "dir", name: r.name, path: r.id, depth: 0, root: r });
      if (open.has(r.id) && perm[r.id] === "granted") walk(r.id, 1);
    }
    return out;
  }, [roots, kids, open, perm]);

  // ---------------------------------------------------------------- zoeken
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      const ids = roots.filter((r) => perm[r.id] === "granted").map((r) => r.id);
      setScanned(0);
      void search(ids, q, (n) => live && setScanned(n)).then((found) => {
        if (!live) return;
        setResults(found);
        setScanned(null);
      });
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, roots, perm]);
  const searching = query.trim().length >= 2;
  const visible: Row[] = searching ? (results ?? []).map((n) => ({ ...n, depth: 0 })) : rows;

  // ---------------------------------------------------------------- kiezen en toevoegen
  function choose(row: Row, listen: boolean) {
    setSel(row.path);
    if (row.kind === "file" && listen) void preview(row.path);
  }
  async function add(path: string) {
    const f = await fileAt(path);
    if (f) onAdd(f);
  }

  function onKey(e: React.KeyboardEvent) {
    const i = visible.findIndex((r) => r.path === sel);
    const row = visible[i];
    const go = (j: number) => {
      const next = visible[Math.max(0, Math.min(visible.length - 1, j))];
      if (next) choose(next, prefs.auto);
      listRef.current?.querySelector(`[data-path="${CSS.escape(next?.path ?? "")}"]`)?.scrollIntoView({ block: "nearest" });
    };
    const handled = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Enter", " ", "Escape"].includes(e.key);
    if (!handled) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i < 0 ? 0 : i - 1);
    else if (e.key === "Escape") stop();
    else if (!row) return;
    else if (e.key === "ArrowRight" && row.kind === "dir") void toggle(row.path, true);
    else if (e.key === "ArrowLeft") {
      if (row.kind === "dir" && open.has(row.path)) void toggle(row.path, false);
      else {
        const parent = row.path.slice(0, row.path.lastIndexOf("/"));
        const p = visible.find((r) => r.path === parent);
        if (p) choose(p, false);
      }
    } else if (e.key === " ") {
      if (row.kind === "file") void (playing === row.path ? stop() : preview(row.path));
    } else if (e.key === "Enter") {
      if (row.kind === "file") void add(row.path);
      else void toggle(row.path);
    }
  }
  const listRef = useRef<HTMLDivElement>(null);

  const selInfo = sel ? info[sel] : undefined;
  const wave = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = wave.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;
    const w = (c.width = c.clientWidth * devicePixelRatio);
    const h = (c.height = c.clientHeight * devicePixelRatio);
    g.clearRect(0, 0, w, h);
    if (!selInfo) return;
    g.fillStyle = "#4fd36a";
    const n = selInfo.peaks.length;
    for (let i = 0; i < n; i++) {
      const v = Math.max(1 / h, selInfo.peaks[i]) * (h / 2 - 1);
      g.fillRect((i / n) * w, h / 2 - v, Math.max(1, w / n - 0.5), v * 2);
    }
  }, [selInfo]);

  const selName = sel ? sel.slice(sel.lastIndexOf("/") + 1) : "";

  return (
    <div className="samples" onKeyDown={onKey}>
      <div className="stools">
        <input
          className="field"
          type="search"
          placeholder={s.searchSamples}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length < 2) setResults(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && visible.length) {
              e.preventDefault();
              e.stopPropagation();
              choose(visible[0], prefs.auto);
              listRef.current?.focus();
            }
          }}
        />
        <button className="b dark" title={s.addFolderHint} onClick={() => void addFolder()}>+</button>
      </div>

      <div className="slist" ref={listRef} tabIndex={0}>
        {roots.length === 0 && (
          <button className="sadd" onClick={() => void addFolder()}>
            <b>{s.addFolder}</b>
            <span>{s.addFolderHint}</span>
          </button>
        )}
        {searching && scanned !== null && <div className="sscan">{s.scanning(scanned)}</div>}
        {visible.map((r) => {
          const isRoot = !!r.root;
          const isOpen = open.has(r.path);
          const blocked = isRoot && perm[r.path] !== "granted";
          return (
            <div
              key={r.path}
              data-path={r.path}
              className={`srow ${r.kind} ${sel === r.path ? "s" : ""} ${playing === r.path ? "play" : ""} ${isRoot ? "root" : ""}`}
              style={{ paddingLeft: 6 + r.depth * 12 }}
              draggable={r.kind === "file"}
              onDragStart={(e) => {
                e.dataTransfer.setData(SAMPLE_DRAG, r.path);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => {
                listRef.current?.focus();
                if (r.kind === "dir" && !blocked) void toggle(r.path);
                choose(r, true);
              }}
              onDoubleClick={() => r.kind === "file" && void add(r.path)}
              title={searching ? r.path.slice(r.path.indexOf("/") + 1) : r.kind === "file" ? s.browserHint : undefined}
            >
              {r.kind === "dir" ? (
                <svg className="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  {isOpen ? <path d="M1 3.5h3.5l1 1H11V10H1z" fill="currentColor" opacity=".55" /> : <path d="M1 2.5h3.5l1 1H11V10H1z" fill="currentColor" opacity=".55" />}
                </svg>
              ) : (
                <svg className="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <path d="M1 6h1.5M3 3.5v5M5 2v8M7 4v4M9 3v6M11 5.5v1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none" />
                </svg>
              )}
              <span className="sn">{r.name}</span>
              {isRoot && r.root?.kind === "list" && <small>{s.sessionOnly}</small>}
              {blocked && (
                <button className="b on mini" onClick={(e) => { e.stopPropagation(); void allow(r.path); }}>{s.reconnect}</button>
              )}
              {r.kind === "file" && info[r.path] && <small className="num">{fmt(info[r.path].seconds)}</small>}
              {isRoot && (
                <button
                  className="del"
                  title={s.removeFolder}
                  onClick={(e) => {
                    e.stopPropagation();
                    void removeRoot(r.path).then(refreshRoots);
                  }}
                >×</button>
              )}
            </div>
          );
        })}
      </div>

      <div className="sfoot">
        <div className="swave">
          <canvas ref={wave} />
          <div className="sprog" ref={progress} />
        </div>
        <div className="smeta num">
          <span className="sn">{selInfo ? selName : s.browserHint}</span>
          {selInfo && <span>{fmt(selInfo.seconds)} · {(selInfo.rate / 1000).toFixed(1)} kHz · {selInfo.channels === 1 ? "mono" : "stereo"}</span>}
        </div>
        <div className="sctl">
          <button
            className="b dark"
            disabled={!sel || !sel.includes("/") || !info[sel]}
            onClick={() => sel && (playing === sel ? stop() : void preview(sel))}
          >{playing && playing === sel ? "■" : "▶"}</button>
          <button className="b dark" disabled={!selInfo} title={s.addToTrack} onClick={() => sel && void add(sel)}>+</button>
          <label className={`b ${prefs.auto ? "on" : "dark"}`} title={s.autoPreviewHint}>
            <input type="checkbox" hidden checked={prefs.auto} onChange={(e) => savePrefs({ ...prefs, auto: e.target.checked })} />
            {s.autoPreview}
          </label>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={prefs.vol}
            title={s.previewVolume}
            onChange={(e) => savePrefs({ ...prefs, vol: Number(e.target.value) })}
          />
        </div>
      </div>

      <input
        ref={listInput}
        type="file"
        hidden
        multiple
        {...{ webkitdirectory: "" }}
        onChange={(e) => {
          const r = addFileList([...(e.target.files ?? [])]);
          e.target.value = "";
          if (!r) return;
          refreshRoots();
          void toggle(r.id, true);
        }}
      />
    </div>
  );
}
