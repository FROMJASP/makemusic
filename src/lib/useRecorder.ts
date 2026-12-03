"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAudioSettings } from "./audioSettings";
import { audioContext, outputDelayMs, setOutput } from "./audio";

export interface InputDevice {
  id: string;
  label: string;
}

export interface Recording {
  blob: Blob;
  ms: number;
}

/** Wat er per kanaal uit je geluidskaart komt, klaargelegd om te gebruiken. */
interface Tap {
  analyser: AnalyserNode;
  dest: MediaStreamAudioDestinationNode;
  /** Het kanaal zelf, waar het meeluisteren aan gehangen wordt. */
  pick: GainNode;
  /** Alleen gezet zolang je echt meeluistert; anders is er geen pad. */
  monitor: GainNode | null;
}

interface Live {
  rec: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
}

/** Decibel naar de factor waarmee je vermenigvuldigt. */
function toGain(db: number): number {
  return Math.pow(10, db / 20);
}

function with_(set: ReadonlySet<number>, n: number): ReadonlySet<number> {
  if (set.has(n)) return set;
  const next = new Set(set);
  next.add(n);
  return next;
}

function without(set: ReadonlySet<number>, n: number): ReadonlySet<number> {
  if (!set.has(n)) return set;
  const next = new Set(set);
  next.delete(n);
  return next;
}

/** Het meeluisterpad leggen. Alleen hier ontstaat een weg naar je uitgang. */
function attach(c: AudioContext, tap: Tap) {
  if (tap.monitor) return;
  const gain = c.createGain();
  // Rustig openen in plaats van er vol in: sta je toch te dicht bij je speakers,
  // dan hoor je het aankomen in plaats van dat het je overvalt.
  gain.gain.setValueAtTime(0, c.currentTime);
  gain.gain.linearRampToValueAtTime(1, c.currentTime + 0.12);
  tap.pick.connect(gain);
  gain.connect(c.destination);
  tap.monitor = gain;
}

/**
 * Je geluidskaart, met alle kanalen tegelijk. Elk spoor pikt er zijn eigen
 * kanaal uit, dus je kunt een gitaar en een zanglijn in één keer opnemen. Alle
 * browserbewerking staat uit: echo-onderdrukking en ruisfilters zijn voor
 * spraak en slopen een gitaarsignaal.
 */
export function useRecorder() {
  const [settings, setSettings] = useAudioSettings();
  const [devices, setDevices] = useState<InputDevice[]>([]);
  const [outputs, setOutputs] = useState<InputDevice[]>([]);
  const [open, setOpen] = useState(false);
  const [channels, setChannels] = useState(1);
  const [error, setError] = useState<string | null>(null);
  /** De kanalen die nu echt aan je uitgang hangen. Niet wat je aanklikte. */
  const [live_monitors, setLiveMonitorsState] = useState<ReadonlySet<number>>(new Set());
  // Alleen state zetten als er echt iets verandert. Een updater die `prev` teruggeeft
  // laat React toch opnieuw tekenen, en na elk nieuw spoor liep zo een extra ronde;
  // met veel sporen en snel toetsen stapelde dat op tot "Maximum update depth" (3-12-2026).
  const liveRef = useRef<ReadonlySet<number>>(live_monitors);
  const setLiveMonitors = useCallback((fn: ReadonlySet<number> | ((prev: ReadonlySet<number>) => ReadonlySet<number>)) => {
    const next = typeof fn === "function" ? fn(liveRef.current) : fn;
    if (next === liveRef.current) return;
    liveRef.current = next;
    setLiveMonitorsState(next);
  }, []);

  const deviceId = settings.inputDeviceId;

  const stream = useRef<MediaStream | null>(null);
  /** Wat de kaart zegt dat de ingang kost, in seconden. */
  const inputDelay = useRef(0);
  const ctx = useRef<AudioContext | null>(null);
  const splitter = useRef<ChannelSplitterNode | null>(null);
  const taps = useRef(new Map<string, Tap>());
  /** Wat je per kanaal wil meeluisteren, ook als het kanaal er nog niet is. */
  const wanted = useRef(new Map<number, boolean>());
  /** De versterking per kanaal in decibel, ook als het kanaal er nog niet is. */
  const gains = useRef(new Map<number, number>());
  /** De lopende opnames, op spoor-id. Bij het knippen lopen er even twee. */
  const live = useRef(new Map<string, Live>());
  /** Met welke ingang de huidige verbinding is opgezet. */
  const openedWith = useRef<string | null>(null);

  const refreshDevices = useCallback(async () => {
    // In het venster van de Mac-app (WKWebView) bestaat navigator.mediaDevices niet:
    // daar neemt de motor op, niet de browser. Dan is de lijst gewoon leeg.
    const all = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? [];
    setDevices(
      all
        .filter((d) => d.kind === "audioinput")
        .map((d, i) => ({ id: d.deviceId, label: d.label || `Ingang ${i + 1}` })),
    );
    setOutputs(
      all
        .filter((d) => d.kind === "audiooutput")
        .map((d, i) => ({ id: d.deviceId, label: d.label || `Uitgang ${i + 1}` })),
    );
  }, []);

  useEffect(() => {
    // De lijst na de eerste render ophalen; een belofte, dus geen setState midden in het effect.
    const first = window.setTimeout(() => void refreshDevices(), 0);
    const md = navigator.mediaDevices;
    md?.addEventListener("devicechange", refreshDevices);
    return () => {
      window.clearTimeout(first);
      md?.removeEventListener("devicechange", refreshDevices);
    };
  }, [refreshDevices]);

  const close = useCallback(() => {
    for (const tap of taps.current.values()) {
      tap.monitor?.disconnect();
      tap.monitor = null;
    }
    setLiveMonitors(new Set());
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    openedWith.current = null;
    splitter.current = null;
    taps.current.clear();
    setOpen(false);
  }, [setLiveMonitors]);

  /**
   * De ingang openzetten. Dat gebeurt vanzelf zodra je een spoor scherpstelt;
   * een aparte verbind-knop hoort niet in je arrangement.
   */
  const connect = useCallback(async (): Promise<boolean> => {
    // Koos je een andere ingang, dan moet alles opnieuw opgebouwd worden.
    if (stream.current && openedWith.current === deviceId) return true;
    if (stream.current) close();
    setError(null);
    try {
      // Zoveel kanalen vragen als de kaart wil geven. Vraag je er maar één,
      // dan krijg je altijd de eerste ingang en valt er niets te kiezen.
      const media = await navigator.mediaDevices.getUserMedia({
        // `latency` staat niet in de typen maar Chrome luistert er wel naar.
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          // Zo kort mogelijk vasthouden. Alle bewerking staat al uit; dat is
          // waar de meeste vertraging vandaan komt bij meeluisteren.
          latency: 0,
          channelCount: { ideal: 16 },
        } as MediaTrackConstraints & { latency: number },
      });
      stream.current = media;
      openedWith.current = deviceId;

      const track = media.getAudioTracks()[0];
      const settings = track.getSettings() as MediaTrackSettings & { latency?: number };
      inputDelay.current = settings.latency ?? 0;
      const got = settings.channelCount ?? 1;
      const max = track.getCapabilities?.().channelCount?.max ?? got;
      const count = Math.max(1, Math.max(got, max === Infinity ? got : max));
      setChannels(count);

      // Dezelfde context als waarop je stuk klinkt: zo gaat alles naar dezelfde
      // uitgang en houdt de browser er maar eentje open.
      ctx.current = await audioContext();

      const source = ctx.current.createMediaStreamSource(media);
      const split = ctx.current.createChannelSplitter(count);
      source.connect(split);
      splitter.current = split;

      // Labels zijn pas zichtbaar nadat toestemming is gegeven.
      void refreshDevices();
      setOpen(true);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "geen toegang tot de ingang");
      return false;
    }
  }, [deviceId, refreshDevices, close]);

  useEffect(() => () => close(), [close]);

  useEffect(() => {
    void setOutput(settings.outputDeviceId);
  }, [settings.outputDeviceId]);

  /** Het kanaal klaarleggen: meten, opnemen en eventueel meeluisteren. */
  const tapFor = useCallback((channel: number, stereo = false): Tap | null => {
    const c = ctx.current;
    const split = splitter.current;
    if (!c || !split) return null;

    const at = Math.min(channel, split.numberOfOutputs - 1);
    const key = `${at}:${stereo ? "s" : "m"}`;
    const existing = taps.current.get(key);
    if (existing) return existing;

    // Bij mono komt er één kanaal binnen; bij stereo dit kanaal en de volgende.
    // Deze knop bepaalt hoe hard: alles hierna hangt eraan.
    const pick = c.createGain();
    pick.gain.value = toGain(gains.current.get(at) ?? 0);
    split.connect(pick, at);

    const analyser = c.createAnalyser();
    analyser.fftSize = 1024;
    pick.connect(analyser);

    // Het aantal kanalen moet bij het aanmaken vaststaan; achteraf zetten laat
    // de stroom gewoon tweekanaals en dan komt je gitaar dubbel op schijf.
    const dest = new MediaStreamAudioDestinationNode(c, {
      channelCount: stereo ? 2 : 1,
      channelCountMode: "explicit",
    });
    if (stereo && split.numberOfOutputs > at + 1) {
      const right = c.createGain();
      split.connect(right, at + 1);
      const merge = c.createChannelMerger(2);
      pick.connect(merge, 0, 0);
      right.connect(merge, 0, 1);
      merge.connect(dest);
    } else {
      // Eén kanaal hoort ook als één kanaal op schijf te komen, niet als twee
      // dezelfde. Dat scheelt de helft aan opslag en klopt met wat je speelt.
      pick.connect(dest);
    }

    // Het meeluisterpad wordt pas gemaakt als je het aanzet. Een node met het
    // volume op nul die wel aan je uitgang hangt is één verkeerde waarde van
    // een gil verwijderd, en dat is precies wat er gebeurd is.
    const tap: Tap = { analyser, dest, pick, monitor: null };
    taps.current.set(key, tap);
    // Wilde je dit kanaal al meeluisteren voordat het bestond, dan gebeurt dat
    // nu alsnog. Zo kan de volgorde waarin dingen opstarten het niet breken.
    if (wanted.current.get(at)) attach(c, tap);
    return tap;
  }, []);

  /**
   * Hoe hard dit kanaal binnenkomt, in decibel. Nul is zoals je kaart hem
   * aanlevert; hoger is harder, en dat tilt de ruis mee omhoog.
   */
  const setGain = useCallback(
    (channel: number, db: number) => {
      const c = ctx.current;
      const split = splitter.current;
      const at = split ? Math.min(channel, split.numberOfOutputs - 1) : channel;
      gains.current.set(at, db);
      if (!c) return;
      for (const [key, tap] of taps.current) {
        if (Number(key.split(":")[0]) !== at) continue;
        tap.pick.gain.setTargetAtTime(toGain(db), c.currentTime, 0.02);
      }
    },
    [],
  );

  /**
   * De hele rondgang in milliseconden: wat je speelt komt vertraagd binnen, en
   * de klik waar je op speelt kwam ook al vertraagd uit je uitgang. Samen is dat
   * hoeveel je opname achterloopt op de maat waar je hem neerlegt.
   */
  const roundTripMs = useCallback((): number => {
    if (settings.latencyMs !== null) return settings.latencyMs;
    const out = outputDelayMs() ?? 0;
    return Math.round(out + inputDelay.current * 1000);
  }, [settings.latencyMs]);

  const analyserFor = useCallback(
    (channel: number): AnalyserNode | null => tapFor(channel)?.analyser ?? null,
    [tapFor],
  );

  /** Het kale kanaal, om aan te meten. */
  const inputNode = useCallback(
    (channel: number): AudioNode | null => tapFor(channel)?.pick ?? null,
    [tapFor],
  );

  const context = useCallback((): AudioContext | null => ctx.current, []);

  /**
   * Meeluisteren aan of uit. Dicht is de stand waarin hij begint, en dat is met
   * opzet: door je speakers meeluisteren terwijl je opneemt gaat rondzingen.
   */
  const setMonitor = useCallback(
    (channel: number, on: boolean) => {
      const c = ctx.current;
      const split = splitter.current;
      const at = split ? Math.min(channel, split.numberOfOutputs - 1) : channel;
      wanted.current.set(at, on);

      const tap = tapFor(channel);
      if (!tap || !c) {
        setLiveMonitors((prev) => (prev.has(at) ? without(prev, at) : prev));
        return;
      }
      if (on) attach(c, tap);
      else {
        // Loskoppelen, niet zachtzetten: dan is er geen weg meer naar je uitgang.
        tap.monitor?.disconnect();
        tap.monitor = null;
      }
      // Terugmelden wat er nu echt hangt, zodat de knop de waarheid toont.
      setLiveMonitors((prev) => (tap.monitor ? with_(prev, at) : without(prev, at)));
    },
    [tapFor, setLiveMonitors],
  );

  const begin = useCallback(
    (channel: number, stereo: boolean): Live | null => {
      const tap = tapFor(channel, stereo);
      if (!tap) return null;
      const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
      const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const rec = new MediaRecorder(tap.dest.stream, mime ? { mimeType: mime } : undefined);
      const take: Live = { rec, chunks: [], startedAt: performance.now() };
      rec.ondataavailable = (e) => {
        if (e.data.size) take.chunks.push(e.data);
      };
      rec.start(250);
      return take;
    },
    [tapFor],
  );

  async function finish(take: Live): Promise<Recording> {
    const ms = performance.now() - take.startedAt;
    const done = new Promise<void>((resolve) => {
      take.rec.onstop = () => resolve();
    });
    if (take.rec.state !== "inactive") take.rec.stop();
    await done;
    return { blob: new Blob(take.chunks, { type: take.rec.mimeType || "audio/webm" }), ms };
  }

  /** Alle scherpgestelde sporen tegelijk laten lopen. */
  const start = useCallback(
    (tracks: { id: string; channel: number; stereo: boolean }[]) => {
      let any = false;
      for (const track of tracks) {
        const take = begin(track.channel, track.stereo);
        if (!take) continue;
        live.current.set(track.id, take);
        any = true;
      }
      return any;
    },
    [begin],
  );

  const collect = useCallback(
    async (replace: { id: string; channel: number; stereo: boolean }[] | null) => {
      const running = [...live.current.entries()];
      live.current = new Map();
      if (replace) {
        // Eerst de nieuwe starten en dan pas de oude stoppen: dan overlappen ze
        // een paar milliseconden in plaats van dat er een gat in je spel valt.
        for (const track of replace) {
          const take = begin(track.channel, track.stereo);
          if (take) live.current.set(track.id, take);
        }
      }
      const out = new Map<string, Recording>();
      for (const [id, take] of running) out.set(id, await finish(take));
      return out;
    },
    [begin],
  );

  return {
    devices,
    outputs,
    deviceId,
    setDeviceId: (id: string) => setSettings({ inputDeviceId: id }),
    outputDeviceId: settings.outputDeviceId,
    setOutputDeviceId: (id: string) => setSettings({ outputDeviceId: id }),
    channels,
    open,
    connect,
    close,
    analyserFor,
    inputNode,
    context,
    roundTripMs,
    latencyMs: settings.latencyMs,
    setLatencyMs: (ms: number | null) => setSettings({ latencyMs: ms }),
    setGain,
    setMonitor,
    monitoring: live_monitors,
    error,
    start,
    stop: () => collect(null),
    cut: (tracks: { id: string; channel: number; stereo: boolean }[]) => collect(tracks),
  };
}
