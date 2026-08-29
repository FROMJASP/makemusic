"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface InputDevice {
  id: string;
  label: string;
}

export interface Recording {
  blob: Blob;
  ms: number;
}

/**
 * Verbinding met je geluidskaart. Alle browserbewerking staat uit: echo-
 * onderdrukking en ruisfilters zijn voor spraak en slopen een gitaarsignaal.
 */
export function useRecorder() {
  const [devices, setDevices] = useState<InputDevice[]>([]);
  const [deviceId, setDeviceId] = useState<string>("");
  const [armed, setArmed] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const stream = useRef<MediaStream | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const raf = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);

  const refreshDevices = useCallback(async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    const ins = all
      .filter((d) => d.kind === "audioinput")
      .map((d, i) => ({ id: d.deviceId, label: d.label || `Ingang ${i + 1}` }));
    setDevices(ins);
    setDeviceId((cur) => cur || ins[0]?.id || "");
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
    analyser.current = null;
    setArmed(false);
    setLevel(0);
  }, []);

  const arm = useCallback(async () => {
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      stream.current = media;

      if (!ctx.current) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx.current = new Ctor();
      }
      if (ctx.current.state === "suspended") await ctx.current.resume();

      const source = ctx.current.createMediaStreamSource(media);
      const node = ctx.current.createAnalyser();
      node.fftSize = 1024;
      source.connect(node);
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
  }, [deviceId, refreshDevices]);

  useEffect(() => () => disarm(), [disarm]);

  const start = useCallback(() => {
    if (!stream.current) return false;
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(stream.current, mime ? { mimeType: mime } : undefined);
    chunks.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.current.push(e.data);
    };
    rec.start(250);
    recorder.current = rec;
    startedAt.current = performance.now();
    return true;
  }, []);

  const stop = useCallback(async (): Promise<Recording | null> => {
    const rec = recorder.current;
    if (!rec || rec.state === "inactive") return null;
    const ms = performance.now() - startedAt.current;
    const done = new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
    });
    rec.stop();
    await done;
    recorder.current = null;
    const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
    chunks.current = [];
    return { blob, ms };
  }, []);

  return { devices, deviceId, setDeviceId, armed, arm, disarm, level, error, start, stop };
}
