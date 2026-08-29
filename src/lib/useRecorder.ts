"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAudioSettings } from "./audioSettings";

export interface InputDevice {
  id: string;
  label: string;
}

export interface Recording {
  blob: Blob;
  ms: number;
}

interface Live {
  rec: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
}

/**
 * Verbinding met je geluidskaart. Alle browserbewerking staat uit: echo-
 * onderdrukking en ruisfilters zijn voor spraak en slopen een gitaarsignaal.
 */
export function useRecorder() {
  const [settings, setSettings] = useAudioSettings();
  const [devices, setDevices] = useState<InputDevice[]>([]);
  const [outputs, setOutputs] = useState<InputDevice[]>([]);
  const [armed, setArmed] = useState(false);
  const [level, setLevel] = useState(0);
  const [channels, setChannels] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const deviceId = settings.inputDeviceId;
  const setDeviceId = (id: string) => setSettings({ inputDeviceId: id, inputChannel: 0 });
  const channel = settings.inputChannel;
  const setChannel = (n: number) => setSettings({ inputChannel: n });

  const stream = useRef<MediaStream | null>(null);
  /** Het losgetrokken kanaal; dit is wat de recorder te horen krijgt. */
  const picked = useRef<MediaStream | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const raf = useRef(0);
  /** De lopende opname. Elke opname houdt zijn eigen stukjes vast, want bij
      het knippen lopen er heel even twee naast elkaar. */
  const live = useRef<Live | null>(null);

  const refreshDevices = useCallback(async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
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
    void refreshDevices();
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refreshDevices);
  }, [refreshDevices]);

  const disarm = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    picked.current = null;
    analyser.current = null;
    setArmed(false);
    setLevel(0);
  }, []);

  const arm = useCallback(async () => {
    setError(null);
    try {
      // Zoveel kanalen vragen als de kaart wil geven; hieronder pikken we er
      // eentje uit. Vraag je er maar één, dan krijg je altijd de eerste ingang.
      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: { ideal: 16 },
        },
      });
      stream.current = media;

      const track = media.getAudioTracks()[0];
      const got = track.getSettings().channelCount ?? 1;
      const max = track.getCapabilities?.().channelCount?.max ?? got;
      const count = Math.max(1, Math.max(got, max === Infinity ? got : max));
      setChannels(count);

      if (!ctx.current) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx.current = new Ctor();
      }
      if (ctx.current.state === "suspended") await ctx.current.resume();

      if (settings.outputDeviceId && "setSinkId" in ctx.current) {
        try {
          await (ctx.current as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(
            settings.outputDeviceId,
          );
        } catch {
          // uitgang niet beschikbaar; dan blijft de standaard staan
        }
      }

      const source = ctx.current.createMediaStreamSource(media);

      // Eén kanaal eruit pikken, en dat kanaal is wat we meten en opnemen.
      let tap: AudioNode = source;
      if (count > 1) {
        const splitter = ctx.current.createChannelSplitter(count);
        const pick = ctx.current.createGain();
        source.connect(splitter);
        splitter.connect(pick, Math.min(channel, count - 1));
        tap = pick;
      }

      const dest = ctx.current.createMediaStreamDestination();
      tap.connect(dest);
      picked.current = dest.stream;

      const node = ctx.current.createAnalyser();
      node.fftSize = 1024;
      tap.connect(node);
      analyser.current = node;

      // Labels zijn pas zichtbaar nadat toestemming is gegeven.
      void refreshDevices();
      setArmed(true);

      const buf = new Float32Array(node.fftSize);
      const tick = () => {
        node.getFloatTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v));
        setLevel((prev) => Math.max(peak, prev * 0.86));
        raf.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      setError(e instanceof Error ? e.message : "geen toegang tot de ingang");
      setArmed(false);
    }
  }, [deviceId, channel, settings.outputDeviceId, refreshDevices]);

  useEffect(() => () => disarm(), [disarm]);

  /** Een nieuwe opname beginnen op het losgetrokken kanaal. */
  const begin = useCallback((): Live | null => {
    const source = picked.current ?? stream.current;
    if (!source) return null;
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(source, mime ? { mimeType: mime } : undefined);
    const take: Live = { rec, chunks: [], startedAt: performance.now() };
    rec.ondataavailable = (e) => {
      if (e.data.size) take.chunks.push(e.data);
    };
    rec.start(250);
    return take;
  }, []);

  async function finish(take: Live): Promise<Recording> {
    const ms = performance.now() - take.startedAt;
    const done = new Promise<void>((resolve) => {
      take.rec.onstop = () => resolve();
    });
    if (take.rec.state !== "inactive") take.rec.stop();
    await done;
    return { blob: new Blob(take.chunks, { type: take.rec.mimeType || "audio/webm" }), ms };
  }

  const start = useCallback(() => {
    const take = begin();
    if (!take) return false;
    live.current = take;
    return true;
  }, [begin]);

  const stop = useCallback(async (): Promise<Recording | null> => {
    const take = live.current;
    live.current = null;
    if (!take) return null;
    return finish(take);
  }, []);

  /**
   * De opname afknippen en meteen een nieuwe beginnen. De nieuwe wordt eerst
   * gestart en pas daarna de oude gestopt: dan overlappen ze een paar
   * milliseconden in plaats van dat er een gaatje in je spel valt.
   */
  const cut = useCallback(async (): Promise<Recording | null> => {
    const previous = live.current;
    live.current = begin();
    if (!previous) return null;
    return finish(previous);
  }, [begin]);

  return {
    devices,
    outputs,
    deviceId,
    setDeviceId,
    channel,
    setChannel,
    channels,
    outputDeviceId: settings.outputDeviceId,
    setOutputDeviceId: (id: string) => setSettings({ outputDeviceId: id }),
    armed,
    arm,
    disarm,
    level,
    error,
    /** De meter waar de golfvorm uit leest; die tekent zelf, buiten React om. */
    analyser,
    start,
    stop,
    cut,
    recording: () => live.current !== null,
  };
}
