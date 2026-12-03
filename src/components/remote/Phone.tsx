"use client";

// OhMyDAW op de telefoon (docs/remote.md): transport, mixer, markers, eigen knoppen
// en een groot opnamescherm. De app is de baas; deze pagina toont wat hij stuurt en
// stuurt terug wat je aanraakt. Meters en plek buiten React om (requestAnimationFrame).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { byteDb, readMeters, type DeviceMsg, type HostMsg, type Meters, type MixAction, type RemoteStrip } from "@/lib/remoteProto";
import { dbToFader, faderToDb } from "@/lib/mixer";
import "./phone.css";

type State = Extract<HostMsg, { t: "state" }>;
type Tx = Extract<HostMsg, { t: "tx" }>;
type Cmd = Extract<HostMsg, { t: "cmds" }>["list"][number];
type Tab = "tx" | "mix" | "marks" | "keys" | "rec";

const TOKEN = "ohmydaw-remote-token";
const KEYS = "ohmydaw-remote-keys";
const DEFAULT_KEYS = ["undo", "redo", "toStart", "loop", "click", "countIn", "split", "newMono"];

/** Waar de WebSocket staat: dezelfde server als de pagina, of `?ws=` (ontwikkelen). */
function wsUrl(): string {
  const q = new URLSearchParams(location.search).get("ws");
  return `ws://${q || location.host}/ws`;
}
function pairUrl(): string {
  const q = new URLSearchParams(location.search).get("ws");
  return q ? `http://${q}/pair` : "/pair";
}

/** De tablet-pagina (docs/tablet.md): Edit en mixer, met dezelfde koppeling. */
function tabletUrl(): string {
  const q = new URLSearchParams(location.search).get("ws");
  return `/studio/tablet/${q ? `?ws=${encodeURIComponent(q)}` : ""}`;
}

function guessName(): string {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  return "Phone";
}

const fmtTime = (sec: number) => {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};
const fmtBar = (bar: number, num: number) => {
  const b = Math.max(0, bar);
  const whole = Math.floor(b + 1e-6);
  const beat = Math.floor((b - whole) * num + 1e-6);
  return `${whole + 1}.${beat + 1}`;
};
const fmtDb = (db: number | null) => (db == null || !Number.isFinite(db) || db <= -100 ? "-inf" : `${db > 0 ? "+" : ""}${db.toFixed(1)}`);

export function Phone() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [conn, setConn] = useState<"off" | "on" | "gone">("off");
  const [state, setState] = useState<State | null>(null);
  const [none, setNone] = useState(false);
  const [tx, setTx] = useState<Tx | null>(null);
  const [cmds, setCmds] = useState<Cmd[]>([]);
  const [tab, setTab] = useState<Tab>("tx");
  const ws = useRef<WebSocket | null>(null);
  const meters = useRef<{ m: Meters; at: number } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- eenmalig uit de browser (geen server-render met token)
    setToken(localStorage.getItem(TOKEN));
    setReady(true);
  }, []);

  const send = useCallback((msg: DeviceMsg) => {
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(msg));
  }, []);
  const act = useCallback((a: MixAction) => send({ t: "action", a }), [send]);
  const cmd = useCallback((c: string) => act({ kind: "cmd", cmd: c }), [act]);

  // Verbinden, en opnieuw na een onderbreking (telefoon op slot, wifi weg).
  useEffect(() => {
    if (!token) return;
    let dead = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let ping: ReturnType<typeof setInterval> | null = null;
    const open = () => {
      const w = new WebSocket(wsUrl());
      w.binaryType = "arraybuffer";
      ws.current = w;
      w.onopen = () => w.send(JSON.stringify({ t: "auth", token }));
      w.onmessage = (e) => {
        if (typeof e.data !== "string") {
          const m = readMeters(e.data as ArrayBuffer);
          if (m) meters.current = { m, at: performance.now() };
          return;
        }
        const msg = JSON.parse(e.data) as HostMsg;
        if (msg.t === "ok") setConn("on");
        else if (msg.t === "state") {
          setState(msg);
          setNone(false);
        } else if (msg.t === "none") {
          setNone(true);
          setState(null);
        } else if (msg.t === "tx") setTx(msg);
        else if (msg.t === "cmds") setCmds(msg.list);
      };
      w.onclose = (e) => {
        if (ping) clearInterval(ping);
        if (dead) return;
        if (e.code === 4401) {
          // Ingetrokken (of nooit gekoppeld): opnieuw koppelen.
          localStorage.removeItem(TOKEN);
          setToken(null);
          setConn("gone");
          return;
        }
        setConn("off");
        retry = setTimeout(open, 1500);
      };
      ping = setInterval(() => w.readyState === 1 && w.send('{"t":"ping"}'), 10000);
    };
    open();
    const wake = () => {
      if (document.visibilityState === "visible" && ws.current && ws.current.readyState > 1) {
        if (retry) clearTimeout(retry);
        open();
      }
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      dead = true;
      if (retry) clearTimeout(retry);
      if (ping) clearInterval(ping);
      document.removeEventListener("visibilitychange", wake);
      ws.current?.close();
    };
  }, [token]);

  if (!ready) return <div className="omdr" />;
  if (!token)
    return (
      <Pair
        gone={conn === "gone"}
        onPaired={(t) => {
          localStorage.setItem(TOKEN, t);
          // Gekomen van de tablet-pagina: daar weer heen.
          if (new URLSearchParams(location.search).get("next") === "tablet") return location.replace(tabletUrl());
          setToken(t);
          setConn("off");
        }}
      />
    );

  const body =
    conn !== "on" ? (
      <div className="empty"><span className="spin" />Connecting</div>
    ) : none || !state ? (
      <div className="empty">Open a project on the computer</div>
    ) : tab === "tx" ? (
      <Transport tx={tx} state={state} cmd={cmd} meters={meters} />
    ) : tab === "mix" ? (
      <Mixer state={state} act={act} meters={meters} />
    ) : tab === "marks" ? (
      <Markers state={state} meters={meters} locate={(bar) => send({ t: "locate", bar })} />
    ) : tab === "keys" ? (
      <Keys cmds={cmds} cmd={cmd} />
    ) : (
      <Rec tx={tx} state={state} cmd={cmd} meters={meters} />
    );

  return (
    <div className={`omdr ${tx?.recording ? "recording" : ""} tab-${tab}`}>
      {tab !== "rec" && (
        <header className="top">
          <span className={`dot ${conn === "on" ? "on" : ""}`} />
          <span className="title">{state?.title ?? "OhMyDAW"}</span>
          {state && tab !== "tx" && <Pos meters={meters} state={state} small />}
          <a className="totab" href={tabletUrl()} aria-label="Edit">Edit</a>
        </header>
      )}
      <main className="body">{body}</main>
      <nav className="tabs">
        <TabBtn id="tx" tab={tab} setTab={setTab} label="Transport"><path d="M7 5v14l11-7z" /></TabBtn>
        <TabBtn id="mix" tab={tab} setTab={setTab} label="Mixer"><path d="M6 3v18M12 3v18M18 3v18" stroke="currentColor" strokeWidth="2" fill="none" /><rect x="3.5" y="13" width="5" height="3" rx="1" /><rect x="9.5" y="7" width="5" height="3" rx="1" /><rect x="15.5" y="15" width="5" height="3" rx="1" /></TabBtn>
        <TabBtn id="marks" tab={tab} setTab={setTab} label="Markers"><path d="M6 21V4h11l-2 4 2 4H8v9z" /></TabBtn>
        <TabBtn id="keys" tab={tab} setTab={setTab} label="Keys"><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></TabBtn>
        <TabBtn id="rec" tab={tab} setTab={setTab} label="Record"><circle cx="12" cy="12" r="7" /></TabBtn>
      </nav>
    </div>
  );
}

function TabBtn({ id, tab, setTab, label, children }: { id: Tab; tab: Tab; setTab: (t: Tab) => void; label: string; children: React.ReactNode }) {
  return (
    <button className={`tb ${tab === id ? "on" : ""} ${id}`} aria-label={label} onClick={() => setTab(id)}>
      <svg viewBox="0 0 24 24" fill="currentColor">{children}</svg>
    </button>
  );
}

function Pair({ onPaired, gone }: { onPaired: (token: string) => void; gone: boolean }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(gone ? "Unpaired. Pair again." : null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- eenmalig uit de browser
    setName(guessName());
    const m = /c=(\d{6})/.exec(location.hash);
    if (m) setCode(m[1]);
  }, []);
  async function pair() {
    setBusy(true);
    setErr(null);
    const r = await fetch(pairUrl(), { method: "POST", body: JSON.stringify({ code, name }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) {
      const j = (await r.json()) as { token: string };
      history.replaceState(null, "", location.pathname + location.search);
      onPaired(j.token);
    } else setErr(r?.status === 429 ? "Too many tries. Get a new code on the computer." : r ? "Wrong code" : "Computer not reachable");
  }
  return (
    <div className="omdr pair">
      <div className="logo">OMD</div>
      <p className="hint">Setup &gt; Remote on the computer</p>
      <input className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} aria-label="Code" />
      <input className="name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Device name" />
      <button className="go" disabled={code.length !== 6 || busy} onClick={() => void pair()}>Pair</button>
      {err && <p className="err">{err}</p>}
    </div>
  );
}

type MetersRef = React.RefObject<{ m: Meters; at: number } | null>;

/** De plek, tijdens afspelen doorgeschat tussen de frames. Schrijft zelf in de DOM. */
function usePos(meters: MetersRef, state: State) {
  const bar = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const x = meters.current;
      if (!x) return;
      const dt = x.m.playing ? Math.min(0.5, (performance.now() - x.at) / 1000) : 0;
      const [num, den] = state.sig;
      const barSec = (60 / state.tempo) * num * (4 / den);
      if (bar.current) bar.current.textContent = fmtBar(x.m.bar + dt / barSec, num);
      if (time.current) time.current.textContent = fmtTime(x.m.sec + dt);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [meters, state.sig, state.tempo]);
  return { bar, time };
}

function Pos({ meters, state, small }: { meters: MetersRef; state: State; small?: boolean }) {
  const { bar, time } = usePos(meters, state);
  return (
    <span className={`pos ${small ? "small" : ""}`}>
      <span className="bars" ref={bar}>1.1</span>
      <span className="time" ref={time}>0:00.0</span>
    </span>
  );
}

const I = {
  start: <svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>,
  play: <svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z" /></svg>,
  stop: <svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1" /></svg>,
  rec: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" /></svg>,
  loop: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M4 12a6 6 0 0 1 6-6h8l-3-3M20 12a6 6 0 0 1-6 6H6l3 3" /></svg>,
  click: <svg viewBox="0 0 24 24"><path d="M9.5 3h5l4.5 18H5zM11 6l-3.6 13h9.2L15 13l3-6-1.3-.7-2.3 4.6L13 6z" fillRule="evenodd" /></svg>,
  countIn: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><text x="12" y="16" fontSize="10" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="700">1234</text></svg>,
};

function Transport({ tx, state, cmd, meters }: { tx: Tx | null; state: State; cmd: (c: string) => void; meters: MetersRef }) {
  return (
    <div className="transport">
      <Pos meters={meters} state={state} />
      <div className="tempo">{Math.round(state.tempo * 100) / 100} <small>BPM</small> · {state.sig[0]}/{state.sig[1]}</div>
      <div className="big">
        <button aria-label="Return to zero" onClick={() => cmd("toStart")}>{I.start}</button>
        <button aria-label={tx?.playing ? "Stop" : "Play"} className={`play ${tx?.playing ? "on" : ""}`} onClick={() => cmd(tx?.playing ? "stop" : "play")}>{tx?.playing ? I.stop : I.play}</button>
        <button aria-label="Record" className={`rec ${tx?.recording ? "on" : ""}`} onClick={() => cmd(tx?.recording ? "stop" : "record")}>{I.rec}</button>
      </div>
      <div className="toggles">
        <button aria-label="Loop" className={tx?.loop ? "on" : ""} onClick={() => cmd("loop")}>{I.loop}</button>
        <button aria-label="Click" className={tx?.click ? "on" : ""} onClick={() => cmd("click")}>{I.click}</button>
        <button aria-label="Count In" className={tx?.countIn ? "on" : ""} onClick={() => cmd("countIn")}>{I.countIn}</button>
      </div>
    </div>
  );
}

/** De meters van alle stroken, vloeiend: snel omhoog, 20 dB/s omlaag. Schrijft `--m` op de balken. */
function useMeterBars(meters: MetersRef, root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    let raf = 0;
    let shown: number[] = [];
    let last = performance.now();
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      const lv = meters.current?.m.levels;
      const bars = root.current?.querySelectorAll<HTMLElement>("[data-meter]");
      if (!bars || !lv) return;
      bars.forEach((el) => {
        const i = Number(el.dataset.meter);
        const db = byteDb(lv[i] ?? 0);
        const target = Number.isFinite(db) ? (db + 60) / 66 : 0;
        const cur = shown[i] ?? 0;
        const next = target > cur ? target : Math.max(target, cur - (20 / 66) * dt);
        if (Math.abs(next - cur) > 0.001 || shown[i] === undefined) el.style.setProperty("--m", next.toFixed(3));
        shown[i] = next;
      });
    };
    draw();
    return () => {
      cancelAnimationFrame(raf);
      shown = [];
    };
  }, [meters, root]);
}

function Mixer({ state, act, meters }: { state: State; act: (a: MixAction) => void; meters: MetersRef }) {
  const root = useRef<HTMLDivElement>(null);
  useMeterBars(meters, root);
  return (
    <div className="mixer" ref={root}>
      {state.strips.map((st, i) => (
        <Strip key={st.id} st={st} index={i} act={act} />
      ))}
    </div>
  );
}

function Strip({ st, index, act }: { st: RemoteStrip; index: number; act: (a: MixAction) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const db = drag ?? (st.db == null ? -Infinity : st.db);
  const pos = dbToFader(db);
  const tid = `${st.id}|volume`;
  const isMaster = st.kind === "master";
  const start = useRef<{ y: number; p: number } | null>(null);
  return (
    <div className={`strip ${isMaster ? "master" : ""}`} style={{ "--c": st.color } as React.CSSProperties}>
      <div className="nm">{st.name}</div>
      {isMaster && (
        <>
          <div className="btns ghost"><button>M</button><button>S</button><button>●</button><button>I</button></div>
          <div className="pan ghost" />
        </>
      )}
      {!isMaster && (
        <div className="btns">
          <button className={`m ${st.muted ? "on" : ""}`} onClick={() => act({ kind: "mute", id: st.id })}>M</button>
          <button className={`s ${st.soloed ? "on" : ""}`} onClick={() => act({ kind: "solo", id: st.id })}>S</button>
          {!(st.kind === "track" && !st.aux && !st.instrument) && (
            <>
              <button className="ghost">●</button>
              <button className="ghost">I</button>
            </>
          )}
          {st.kind === "track" && !st.aux && !st.instrument && (
            <>
              <button className={`r ${st.armed ? "on" : ""}`} aria-label="Arm" onClick={() => act({ kind: "arm", id: st.id })}>●</button>
              <button className={`i ${st.monitoring ? "on" : ""}`} aria-label="Monitor" onClick={() => act({ kind: "monitor", id: st.id })}>I</button>
            </>
          )}
        </div>
      )}
      {st.pan != null ? <Pan st={st} act={act} /> : !isMaster && <div className="pan ghost" />}
      <div
        className="fader"
        ref={track}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          // Slepen verschuift vanaf waar de kap stond (geen sprong naar je vinger).
          start.current = { y: e.clientY, p: pos };
          setDrag(db);
          act({ kind: "touch", id: tid, phase: "start", value: db });
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const r = track.current!.getBoundingClientRect();
          const p = Math.max(0, Math.min(1, start.current.p - (e.clientY - start.current.y) / r.height));
          const v = Math.round(faderToDb(p) * 10) / 10;
          setDrag(v);
          act({ kind: "touch", id: tid, phase: "move", value: v });
          act({ kind: "db", id: st.id, value: v });
        }}
        onPointerUp={() => {
          start.current = null;
          act({ kind: "touch", id: tid, phase: "end", value: drag ?? 0 });
          setTimeout(() => setDrag(null), 300);
        }}
        onDoubleClick={() => act({ kind: "db", id: st.id, value: 0 })}
      >
        <div className="meter" data-meter={index * 2} />
        <div className="meter r" data-meter={index * 2 + 1} />
        <div className="cap" style={{ bottom: `calc(${pos * 100}% - 14px)` }} />
      </div>
      <div className="db">{fmtDb(db)}</div>
    </div>
  );
}

function Pan({ st, act }: { st: RemoteStrip; act: (a: MixAction) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; v: number; w: number } | null>(null);
  const v = drag ?? st.pan ?? 0;
  const tid = `${st.id}|pan`;
  return (
    <div
      className="pan"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, v, w: e.currentTarget.getBoundingClientRect().width };
        setDrag(v);
        act({ kind: "touch", id: tid, phase: "start", value: v });
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const n = Math.round(Math.max(-1, Math.min(1, start.current.v + ((e.clientX - start.current.x) / start.current.w) * 2)) * 100) / 100;
        setDrag(n);
        act({ kind: "touch", id: tid, phase: "move", value: n });
        act({ kind: "pan", id: st.id, value: n });
      }}
      onPointerUp={() => {
        start.current = null;
        act({ kind: "touch", id: tid, phase: "end", value: drag ?? 0 });
        setTimeout(() => setDrag(null), 300);
      }}
      onDoubleClick={() => act({ kind: "pan", id: st.id, value: 0 })}
    >
      <span className="pk" style={{ left: `${(v + 1) * 50}%` }} />
      <span className="pv">{Math.abs(v) < 0.005 ? "C" : `${v < 0 ? "L" : "R"}${Math.round(Math.abs(v) * 100)}`}</span>
    </div>
  );
}

function Markers({ state, locate, meters }: { state: State; locate: (bar: number) => void; meters: MetersRef }) {
  const [now, setNow] = useState(-1);
  useEffect(() => {
    const id = setInterval(() => {
      const b = meters.current?.m.bar ?? 0;
      let n = -1;
      state.markers.forEach((m, i) => b + 1e-6 >= m.bar && (n = i));
      setNow(n);
    }, 200);
    return () => clearInterval(id);
  }, [meters, state.markers]);
  return (
    <div className="marks">
      <button className="mk start" onClick={() => locate(0)}><span className="n">⏮</span><span className="b">1</span></button>
      {state.markers.map((m, i) => (
        <button key={i} className={`mk ${i === now ? "on" : ""}`} onClick={() => locate(m.bar)}>
          <span className="n">{m.name || `Part ${i + 1}`}</span>
          <span className="b">{m.bar + 1}</span>
        </button>
      ))}
    </div>
  );
}

function Keys({ cmds, cmd }: { cmds: Cmd[]; cmd: (c: string) => void }) {
  const [keys, setKeys] = useState<string[]>(DEFAULT_KEYS);
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    try {
      const k = JSON.parse(localStorage.getItem(KEYS) ?? "null") as string[] | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- eenmalig uit de browser
      if (Array.isArray(k)) setKeys(k);
    } catch {}
  }, []);
  const save = (k: string[]) => {
    setKeys(k);
    localStorage.setItem(KEYS, JSON.stringify(k));
  };
  const label = useMemo(() => Object.fromEntries(cmds.map((c) => [c.id, c.label])), [cmds]);
  const groups = useMemo(() => [...new Set(cmds.map((c) => c.group))], [cmds]);
  return (
    <div className="keys">
      {!edit ? (
        <div className="grid">
          {keys.filter((k) => label[k]).map((k) => (
            <button key={k} className="key" onClick={() => cmd(k)}>{label[k]}</button>
          ))}
        </div>
      ) : (
        <div className="pick">
          {groups.map((g) => (
            <div key={g} className="grp">
              <div className="gt">{g}</div>
              {cmds.filter((c) => c.group === g).map((c) => {
                const on = keys.includes(c.id);
                return (
                  <button key={c.id} className={`row ${on ? "on" : ""}`} onClick={() => save(on ? keys.filter((k) => k !== c.id) : [...keys, c.id])}>
                    <span className="ck">{on ? "✓" : ""}</span>{c.label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <button className={`editk ${edit ? "on" : ""}`} aria-label="Choose buttons" onClick={() => setEdit(!edit)}>
        {edit ? "✓" : <svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 17v3h3l10-10-3-3zM19 8l-3-3 1.5-1.5a1 1 0 0 1 1.4 0l1.6 1.6a1 1 0 0 1 0 1.4z" /></svg>}
      </button>
    </div>
  );
}

function Rec({ tx, state, cmd, meters }: { tx: Tx | null; state: State; cmd: (c: string) => void; meters: MetersRef }) {
  const clock = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const armed = state.strips.filter((s) => s.armed);
  // Alleen de meters van de scherpe sporen, groot.
  const idx = state.strips.map((s, i) => (s.armed ? i : -1)).filter((i) => i >= 0);
  useMeterBars(meters, root);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const x = meters.current;
      if (!x || !clock.current) return;
      const sec = x.m.sec + (x.m.playing ? Math.min(0.5, (performance.now() - x.at) / 1000) : 0);
      clock.current.textContent = fmtTime(tx?.rec ? sec - tx.rec.from : sec);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [meters, tx?.rec]);
  const rec = !!tx?.recording;
  return (
    <div className="recscreen" ref={root}>
      <div className="clock" ref={clock}>0:00.0</div>
      <div className="take">{rec ? (tx?.rec?.tracks.join(" · ") || state.title) : armed.length ? armed.map((a) => a.name).join(" · ") : "No track armed"}</div>
      <button className={`bigrec ${rec ? "on" : ""}`} aria-label={rec ? "Stop" : "Record"} onClick={() => cmd(rec ? "stop" : "record")}>
        <span />
      </button>
      <div className="recmeters">
        {idx.map((i) => (
          <div key={i} className="rm">
            <div className="meter" data-meter={i * 2} />
            <div className="meter" data-meter={i * 2 + 1} />
          </div>
        ))}
      </div>
    </div>
  );
}
