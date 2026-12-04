"use client";

// Het losse Mix-venster. Het tekent de stroken die het hoofdvenster stuurt en
// stuurt terug wat je doet; zelf bewaart het niets. Sneltoetsen (afspelen,
// opnemen) gaan naar het hoofdvenster, zodat je ook vanaf dit scherm bedient.

import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/i18n/dict";
import { STUDIO } from "@/i18n/studio";
import { comboOf } from "@/lib/hotkeys";
import { hasEngine } from "@/lib/engine";
import { openMixLink, type MixAction, type MixLink, type RemoteItem, type RemoteStrip } from "@/lib/mixLink";
import type { Effect } from "@/lib/effects";
import { MixWindow, type StripSpec } from "./MixWindow";
import { FxWindow } from "./FxWindow";
import { useHotkeys } from "./Hotkeys";
import { ContextMenu, useContextMenu, type MenuItem } from "./ContextMenu";
import { addSendMenu, sendMenu, type SendOp } from "./sendMenu";
import { setAutoBar, setAutoLanes, setAutoPlaying, setModLanes, setTouchSink, setVcaOffsets } from "@/lib/autoLive";
import type { AutoMode } from "@/lib/automation";
import { autoModeItem } from "./autoModeMenu";

/** Dit venster sluiten; in de app via Tauri, anders als popup. */
async function closeSelf() {
  if (hasEngine()) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  } else window.close();
}

export function RemoteMix({ lang }: { lang: Lang }) {
  const s = STUDIO[lang];
  const hot = useHotkeys();
  const [song] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("song") ?? ""));
  const [state, setState] = useState<{ title: string; strips: RemoteStrip[]; recording: boolean } | null>(null);
  const meters = useRef<Record<string, number[]>>({});
  const link = useRef<MixLink | null>(null);
  const menuReq = useRef<{ req: number; x: number; y: number; id: string; which: "add" | "fx" | "track" | "inst" | "out"; fx?: string; anchor: Element | null } | null>(null);
  const menuReplyRef = useRef<(req: number, items: RemoteItem[]) => void>(() => {});
  const reqSeq = useRef(0);
  const shownKey = useRef("");

  useEffect(() => {
    if (!song) return;
    const l = openMixLink((msg) => {
      if (!("song" in msg) || msg.song !== song) return;
      if (msg.t === "state") {
        setState({ title: msg.title, strips: msg.strips, recording: msg.recording });
        // Automation: de knoppen hier volgen dezelfde lijnen als in het hoofdvenster.
        const own = msg.strips.filter((x) => x.autoMode);
        setAutoLanes(Object.fromEntries(own.map((x) => [x.id, x.lanes ?? null])), Object.fromEntries(own.map((x) => [x.id, x.autoMode as AutoMode])));
        // Modulatoren en VCA's: de knoppen bewegen mee zoals in het hoofdvenster (alleen tonen).
        setVcaOffsets(Object.fromEntries(msg.strips.filter((x) => x.vca !== undefined).map((x) => [x.id, x.vca!])));
        const shown = Object.fromEntries(msg.strips.filter((x) => x.shown).map((x) => [x.id, x.shown]));
        const key = JSON.stringify(shown);
        if (key !== shownKey.current) {
          shownKey.current = key;
          setModLanes(shown);
        }
      }
      if (msg.t === "meters") {
        meters.current = msg.m;
        if (msg.at) {
          setAutoPlaying(msg.at[1]);
          setAutoBar(msg.at[0]);
        }
      }
      if (msg.t === "menu") menuReplyRef.current(msg.req, msg.items);
      if (msg.t === "close") void closeSelf();
    });
    link.current = l;
    // Aanraken van een knop gaat naar het hoofdvenster; dat schrijft de automation.
    const touch = (phase: "start" | "move" | "end") => (id: string, value: number) => l.send({ t: "action", song, a: { kind: "touch", id, phase, value } });
    setTouchSink({ start: touch("start"), move: touch("move"), end: touch("end") });
    l.send({ t: "hello", song });
    // Een hartslag: zo weet het hoofdvenster ook dat dit venster dicht is als het
    // afscheid niet aankwam (een venster dat sluit wacht niet op een bericht).
    const beat = setInterval(() => l.send({ t: "ping", song }), 1000);
    const bye = () => l.send({ t: "bye", song });
    window.addEventListener("beforeunload", bye);
    // In de app: eerst afmelden, dan pas sluiten.
    let unClose: (() => void) | null = null;
    if (hasEngine()) {
      void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
        const w = getCurrentWindow();
        unClose = await w.onCloseRequested(async () => {
          await l.sendNow({ t: "bye", song });
        });
      });
    }
    return () => {
      setTouchSink(null);
      clearInterval(beat);
      bye();
      unClose?.();
      window.removeEventListener("beforeunload", bye);
      l.close();
    };
  }, [song]);

  useEffect(() => {
    if (state) document.title = `${s.mix}: ${state.title}`;
  }, [state, s.mix]);

  const act = (a: MixAction) => link.current?.send({ t: "action", song, a });

  // Insertmenu's komen van het hoofdvenster (daar staan de plug-ins en de handelingen);
  // hier tekenen we ze op de plek van de klik en sturen de gekozen regel terug.
  const askMenu = (e: React.MouseEvent, id: string, which: "add" | "fx" | "track" | "inst" | "out", fx?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const req = ++reqSeq.current;
    menuReq.current = { req, x: e.clientX, y: e.clientY, id, which, fx, anchor: e.currentTarget instanceof Element ? e.currentTarget : null };
    act({ kind: "menu", id, which, fx, req });
  };

  // Het effectvenster in dit venster. Een effect dat je hier toevoegt, opent hier zodra het in de stand staat.
  const [openFx, setOpenFx] = useState<{ strip: string; id: string } | null>(null);
  const addedOn = useRef<{ strip: string; before: Set<string> } | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    const w = addedOn.current;
    if (!w || !state) return;
    const st = state.strips.find((x) => x.id === w.strip);
    const fresh = st?.inserts?.find((x) => !w.before.has(x.id));
    if (!fresh) return;
    addedOn.current = null;
    if (fresh.type !== "plugin") setOpenFx({ strip: w.strip, id: fresh.id });
  }, [state]);

  // Sneltoetsen naar het hoofdvenster.
  const hotRef = useRef(hot);
  useEffect(() => {
    hotRef.current = hot;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      const combo = comboOf(e, hotRef.current.mac);
      const cmd = combo ? hotRef.current.commandFor(combo) : null;
      if (!cmd || e.repeat) return;
      e.preventDefault();
      link.current?.send({ t: "action", song, a: { kind: "cmd", cmd } });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [song]);

  const peakSource = (id: string, i: number) =>
    ({ fftSize: 32, getFloatTimeDomainData: (buf: Float32Array) => buf.fill(meters.current[id]?.[i] ?? 0) }) as unknown as AnalyserNode;

  const ctx = useContextMenu();
  useEffect(() => {
    menuReplyRef.current = (req, items) => {
      const m = menuReq.current;
      if (!m || m.req !== req) return;
      const list: MenuItem[] = items.map((it, index) =>
        it.kind === "sep"
          ? { kind: "sep" }
          : it.kind === "title"
            ? { kind: "title", label: it.label ?? "" }
            : { label: it.label ?? "", hint: it.hint, checked: it.checked, disabled: it.disabled, onClick: () => {
                // "Open" op een eigen effect: hier openen, net als een klik op het vak.
                const own = m.which === "fx" && m.fx && it.label === s.fxOpen && stateRef.current?.strips.find((x) => x.id === m.id)?.inserts?.find((x) => x.id === m.fx)?.type !== "plugin";
                if (own) return setOpenFx({ strip: m.id, id: m.fx! });
                if (m.which === "add") addedOn.current = { strip: m.id, before: new Set((stateRef.current?.strips.find((x) => x.id === m.id)?.inserts ?? []).map((x) => x.id)) };
                act({ kind: "pick", id: m.id, which: m.which, fx: m.fx, index });
              } },
      );
      const fake = { preventDefault() {}, stopPropagation() {}, currentTarget: m.anchor, clientX: m.x, clientY: m.y, type: "contextmenu", timeStamp: performance.now() } as unknown as React.MouseEvent;
      ctx.open(fake, list);
    };
  });
  const sendOp = (id: string) => (op: SendOp) => act({ kind: "send", id, op });
  const strips: StripSpec[] = (state?.strips ?? []).map((st) => ({
    id: st.id,
    name: st.name,
    color: st.color,
    db: st.db,
    pan: st.pan,
    master: st.kind === "master",
    output: st.output,
    onOutput: st.outputs ? (e) => askMenu(e, st.id, "out") : undefined,
    onDb: (value) => act({ kind: "db", id: st.id, value }),
    onPan: st.pan === null ? undefined : (value) => act({ kind: "pan", id: st.id, value }),
    onRename: st.kind === "track" || st.kind === "group" ? (value) => act({ kind: "rename", id: st.id, value }) : undefined,
    meter: () => (meters.current[st.id] ?? [0]).map((_, i) => peakSource(st.id, i)),
    input: st.input ? <span className="slot">{st.input}</span> : undefined,
    inserts: st.inserts as Effect[] | undefined,
    // Het instrument: een venster (plug-in, drumsequencer) opent via het hoofdvenster, anders het menu.
    ...(st.instrument ? {
      instrument: st.instrument,
      onInstrument: (e: React.MouseEvent) => (st.instrument?.opens ? act({ kind: "instrument", id: st.id }) : askMenu(e, st.id, "inst")),
      onInstrumentMenu: (e: React.MouseEvent) => { e.preventDefault(); askMenu(e, st.id, "inst"); },
    } : {}),
    // Eigen effecten openen hier; een plug-in van anderen heeft een eigen venster (via het hoofdvenster).
    onOpenInsert: (fx, e) =>
      st.frozen === "frozen"
        ? e && askMenu(e, st.id, "track")
        : st.inserts?.find((x) => x.id === fx)?.type === "plugin" || fx.startsWith("inst:") ? act({ kind: "openInsert", id: st.id, value: fx }) : setOpenFx({ strip: st.id, id: fx }),
    onAddInsert: st.kind === "click" ? undefined : (e) => askMenu(e, st.id, st.frozen === "frozen" ? "track" : "add"),
    onInsertMenu: (fx, e) => askMenu(e, st.id, st.frozen === "frozen" ? "track" : "fx", fx),
    frozen: st.frozen,
    onMenu: st.kind === "track" ? (e) => askMenu(e, st.id, "track") : undefined,
    sends: st.sends,
    aux: st.aux,
    auto: st.autoMode ? st.id : undefined,
    autoMode: st.autoMode,
    onAutoMode: st.autoMode ? (e) => ctx.open(e, [autoModeItem(st.autoMode!, (mode) => act({ kind: "autoMode", id: st.id, mode }))]) : undefined,
    onAddSend: st.sends ? (e) => ctx.open(e, addSendMenu(st.targets ?? [], sendOp(st.id))) : undefined,
    onSendMenu: (sid, e) => {
      const x = st.sends?.find((v) => v.id === sid);
      if (x) ctx.open(e, sendMenu(x, st.targets ?? [], sendOp(st.id), true));
    },
    onSendDb: (sid, db) => act({ kind: "send", id: st.id, op: { set: sid, patch: { db } } }),
    onSendPan: (sid, pan) => act({ kind: "send", id: st.id, op: { set: sid, patch: { pan } } }),
    buttons:
      st.kind === "master" ? undefined : (
        <>
          {st.kind === "track" && (
            <div className="row">
              <button className={`b rec ${st.armed ? (state?.recording ? "on" : "on blink") : ""}`} disabled={state?.recording} title={s.recArm} onClick={() => act({ kind: "arm", id: st.id })}>●</button>
              <button className={`b inp ${st.monitoring ? "on" : ""}`} title={s.inputMonitor} onClick={() => act({ kind: "monitor", id: st.id })}>I</button>
            </div>
          )}
          <div className="row">
            <button className={`b solo ${st.soloed ? "on" : ""}`} onClick={() => act({ kind: "solo", id: st.id })}>S</button>
            <button className={`b mute ${st.muted ? "on" : ""}`} onClick={() => act({ kind: "mute", id: st.id })}>M</button>
            {(st.kind === "track" || st.kind === "group") && (
              <button className={`b phase ${st.phase ? "on" : ""}`} title={s.phaseHint} onClick={() => act({ kind: "phase", id: st.id })}>Ø</button>
            )}
          </div>
        </>
      ),
  }));

  const openSt = openFx ? state?.strips.find((x) => x.id === openFx.strip) : undefined;
  const openEff = openFx ? openSt?.inserts?.find((x) => x.id === openFx.id) : undefined;
  function onFxChange(next: Effect) {
    if (openFx) act({ kind: "fxSet", id: openFx.strip, fx: openFx.id, effect: next });
  }
  function onFxRemove() {
    if (openFx) act({ kind: "fxSet", id: openFx.strip, fx: openFx.id, effect: null });
    setOpenFx(null);
  }
  return (
    <div className="studio remotemix">
      <div className="appbar" data-tauri-drag-region>
        <span className="ttl" data-tauri-drag-region>{state ? `${s.mix}: ${state.title}` : s.mix}</span>
      </div>
      {state ? <MixWindow strips={strips} s={s} /> : <div className="remotewait">{s.mixWaiting}</div>}
      {openSt && openEff && (
        <FxWindow
          effect={openEff}
          strip={openSt.name}
          s={s}
          auto={openSt.autoMode ? openSt.id : undefined}
          onChange={onFxChange}
          onRemove={onFxRemove}
          onClose={() => setOpenFx(null)}
        />
      )}
      <ContextMenu menu={ctx.menu} onClose={ctx.close} />
    </div>
  );
}
