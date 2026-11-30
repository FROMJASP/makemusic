"use client";

// Setup > Audio in de desktop-app: welke kaart, driver, samplerate en buffer
// de motor gebruikt, zoals de Playback Engine van Pro Tools. Een wijziging
// geldt meteen (de motor start opnieuw) en wordt per computer onthouden.

import { useEffect, useRef, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import { engine, type DeviceInfo, type RunningInfo } from "@/lib/engine";
import { engineChoice, saveEngineChoice, watchEngine, type EngineChoice } from "@/lib/nativePlayback";

const BUFFERS = [32, 64, 128, 256, 512, 1024, 2048];
const HOST_NAMES: Record<string, string> = { Asio: "ASIO", Wasapi: "Windows Audio (WASAPI)", CoreAudio: "Core Audio", Alsa: "ALSA", Jack: "JACK", PipeWire: "PipeWire", PulseAudio: "PulseAudio" };
const hostName = (h: string) => HOST_NAMES[h] ?? h;

export function EngineSettings({ s }: { s: StudioDict }) {
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [choice, setChoice] = useState<EngineChoice>(engineChoice);
  const [info, setInfo] = useState<RunningInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latEl = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    void engine.devices().then(setDevices).catch((e) => setError(String(e)));
    // Wat de motor nu doet, als hij al draait.
    void engine
      .ensure({ ...engineChoice(), useInput: true })
      .then(setInfo)
      .catch(() => {});
  }, []);

  // De vertraging zoals de driver hem opgeeft, buiten React om.
  useEffect(() => {
    if (!info) return;
    return watchEngine((st) => {
      const el = latEl.current;
      if (!el) return;
      const out = st.outputLatencyMs;
      const inp = st.inputLatencyMs;
      el.textContent = out === null ? "" : `${s.engineOut} ${out.toFixed(1)} ms${inp === null ? "" : ` · ${s.engineIn} ${inp.toFixed(1)} ms · ${s.engineRoundTrip} ${(out + inp).toFixed(1)} ms`}`;
    });
  }, [info, s]);

  const list = devices ?? [];
  const hosts = [...new Set(list.map((d) => d.host))];
  // ASIO voorop: dat is op Windows de weg naar de kleinste vertraging.
  const host = choice.host && hosts.includes(choice.host) ? choice.host : hosts.includes("Asio") ? "Asio" : (hosts[0] ?? null);
  const ofHost = list.filter((d) => d.host === host);
  const single = host === "Asio"; // één driver tegelijk: in en uit zijn hetzelfde apparaat
  const inputs = ofHost.filter((d) => d.inputChannels > 0);
  const outputs = ofHost.filter((d) => d.outputChannels > 0);
  const inDev = list.find((d) => d.id === choice.inputDevice);
  const outDev = list.find((d) => d.id === choice.outputDevice) ?? (single ? inDev : undefined);
  const rates = (outDev?.sampleRates ?? []).filter((r) => !inDev || inDev.sampleRates.includes(r));
  const lo = Math.max(outDev?.bufferMin ?? 0, inDev?.bufferMin ?? 0);
  const hi = Math.min(outDev?.bufferMax ?? Infinity, inDev?.bufferMax ?? Infinity);
  const buffers = BUFFERS.filter((b) => b >= lo && b <= hi);

  async function apply(next: EngineChoice) {
    setChoice(next);
    saveEngineChoice(next);
    setBusy(true);
    setError(null);
    const config = { inputDevice: next.inputDevice, outputDevice: next.outputDevice, sampleRate: next.sampleRate, bufferFrames: next.bufferFrames };
    try {
      setInfo(await engine.start({ ...config, useInput: true }));
    } catch (e) {
      // Zonder ingang dan in elk geval afspelen.
      try {
        setInfo(await engine.start({ ...config, useInput: false }));
        setError(`${s.engineNoInput}: ${String(e)}`);
      } catch (e2) {
        setInfo(null);
        setError(String(e2));
      }
    }
    setBusy(false);
  }

  const pickHost = (h: string) => apply({ host: h, inputDevice: null, outputDevice: null, sampleRate: null, bufferFrames: choice.bufferFrames });
  const ms = (frames: number, rate: number) => ((frames / rate) * 1000).toFixed(1);

  return (
    <div className="engset">
      {devices === null && !error && <p className="muted">{s.engineLooking}</p>}
      {devices !== null && (
        <div className="rows">
          <label>
            <span>{s.engineDriver}</span>
            <select value={host ?? ""} disabled={busy} onChange={(e) => void pickHost(e.target.value)}>
              {hosts.map((h) => (
                <option key={h} value={h}>{hostName(h)}</option>
              ))}
            </select>
          </label>
          {single ? (
            <label>
              <span>{s.engineInterface}</span>
              <select
                value={choice.inputDevice ?? ""}
                disabled={busy}
                onChange={(e) => void apply({ ...choice, host, inputDevice: e.target.value || null, outputDevice: e.target.value || null, sampleRate: null })}
              >
                <option value="">{s.engineChoose}</option>
                {ofHost.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label>
                <span>{s.engineInput}</span>
                <select value={choice.inputDevice ?? ""} disabled={busy} onChange={(e) => void apply({ ...choice, host, inputDevice: e.target.value || null, sampleRate: null })}>
                  <option value="">{s.engineSystemDefault}</option>
                  {inputs.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.inputChannels} in)</option>
                  ))}
                </select>
              </label>
              <label>
                <span>{s.engineOutput}</span>
                <select value={choice.outputDevice ?? ""} disabled={busy} onChange={(e) => void apply({ ...choice, host, outputDevice: e.target.value || null, sampleRate: null })}>
                  <option value="">{s.engineSystemDefault}</option>
                  {outputs.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.outputChannels} out)</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            <span>{s.engineRate}</span>
            <select value={choice.sampleRate ?? ""} disabled={busy} onChange={(e) => void apply({ ...choice, host, sampleRate: Number(e.target.value) || null })}>
              <option value="">{s.engineDeviceDefault}</option>
              {rates.map((r) => (
                <option key={r} value={r}>{(r / 1000).toLocaleString("en", { maximumFractionDigits: 1 })} kHz</option>
              ))}
            </select>
          </label>
          <label>
            <span>{s.engineBuffer}</span>
            <select value={choice.bufferFrames ?? ""} disabled={busy} onChange={(e) => void apply({ ...choice, host, bufferFrames: Number(e.target.value) || null })}>
              <option value="">{s.engineDeviceDefault}</option>
              {buffers.map((b) => (
                <option key={b} value={b}>
                  {b} {s.engineSamples}{info ? ` (${ms(b, info.sampleRate)} ms)` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {hosts.length > 0 && !hosts.includes("Asio") && hosts.includes("Wasapi") && <p className="hint">{s.engineNoAsio}</p>}
      {host === "Asio" && !choice.inputDevice && <p className="hint">{s.engineAsioPick}</p>}
      {busy && <p className="muted">{s.engineStarting}</p>}
      {error && <p className="err">{error}</p>}
      {info && !busy && (
        <div className="now num">
          <b>{info.outputName}</b>
          <span>
            {(info.sampleRate / 1000).toLocaleString("en", { maximumFractionDigits: 1 })} kHz
            {info.bufferFrames ? ` · ${info.bufferFrames} ${s.engineSamples} (${ms(info.bufferFrames, info.sampleRate)} ms)` : ""}
            {` · ${info.inputChannels} in / ${info.outputChannels} out`}
          </span>
          <span ref={latEl} className="muted" />
          <span className="muted">{s.engineSmaller}</span>
        </div>
      )}
    </div>
  );
}
