"use client";

// Bediening van de geluidsmotor in de desktop-app: apparaten kiezen, klik met
// tempo en maatsoort, meeluisteren en opnemen. Dit is de eerste laag; de
// tijdbalk van de werkplek gaat later op dezelfde motor draaien.
//
// Meters en positie gaan buiten React om via refs; dertig keer per seconde de
// staat verzetten laat het scherm hertekenen.

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { DESKTOP } from "@/i18n/desktop";
import { DeviceInfo, engine, hasEngine, Recording, RunningInfo } from "@/lib/engine";

const BUFFERS = [32, 64, 128, 256, 512, 1024];
const DENS = [2, 4, 8, 16];

const fmt = (v: number, digits = 1) => v.toFixed(digits).replace(".", ",");

export function EnginePanel() {
  const { lang } = useT();
  const d = DESKTOP[lang];

  const [available, setAvailable] = useState<boolean | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [inputId, setInputId] = useState<string>("");
  const [outputId, setOutputId] = useState<string>("");
  const [buffer, setBuffer] = useState<number | null>(128);
  const [rate, setRate] = useState<number | null>(null);
  const [info, setInfo] = useState<RunningInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [bpm, setBpm] = useState(100);
  const [num, setNum] = useState(4);
  const [den, setDen] = useState(4);
  const [click, setClick] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [monitor, setMonitor] = useState<number | null>(null);
  const [monitorDb, setMonitorDb] = useState(0);
  const [recChannels, setRecChannels] = useState<number[]>([0]);
  const [recording, setRecording] = useState(false);
  const [lastTake, setLastTake] = useState<null | { rec: Recording; bar: number; beat: number; ms: number }>(null);
  const [extra, setExtra] = useState(0);

  const posEl = useRef<HTMLSpanElement>(null);
  const latEl = useRef<HTMLSpanElement>(null);
  const meterEls = useRef<(HTMLDivElement | null)[]>([]);

  // Pas na het laden weten we of we in de app zitten.
  useEffect(() => {
    const yes = hasEngine();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- eenmalig vaststellen waar we draaien
    setAvailable(yes);
    if (!yes) return;
    engine.devices().then((list) => {
      setDevices(list);
      setInputId(list.find((x) => x.defaultInput)?.id ?? "");
      setOutputId(list.find((x) => x.defaultOutput)?.id ?? "");
    });
  }, []);

  const output = devices.find((x) => x.id === outputId);
  const inputs = devices.filter((x) => x.inputChannels > 0);
  const outputs = devices.filter((x) => x.outputChannels > 0);

  const start = async () => {
    setError(null);
    try {
      const i = await engine.start({
        inputDevice: inputId || null,
        outputDevice: outputId || null,
        sampleRate: rate,
        bufferFrames: buffer,
        useInput: !!inputId,
      });
      setInfo(i);
      setPlaying(false);
      setRecording(false);
      await engine.setTempo([{ startBar: 0, bpm, num, den }]);
      await engine.setClick(click);
      await engine.setMonitor(monitor, Math.pow(10, monitorDb / 20));
      await engine.setExtraLatency(extra);
    } catch (e) {
      setError(String(e));
      setInfo(null);
    }
  };

  // Statusronde zolang de motor loopt.
  useEffect(() => {
    if (!info) return;
    const id = window.setInterval(async () => {
      let s;
      try {
        s = await engine.status();
      } catch {
        return;
      }
      if (posEl.current) posEl.current.textContent = d.where(s.position.bar + 1, s.position.beat + 1);
      if (latEl.current) {
        const parts = [];
        if (s.outputLatencyMs !== null) parts.push(`${d.latencyOut} ${fmt(s.outputLatencyMs)} ms`);
        if (s.inputLatencyMs !== null) parts.push(`${d.latencyIn} ${fmt(s.inputLatencyMs)} ms`);
        if (s.outputLatencyMs !== null && s.inputLatencyMs !== null)
          parts.push(`${d.latencyTotal} ${fmt(s.outputLatencyMs + s.inputLatencyMs)} ms`);
        parts.push(d.dropouts(s.dropouts));
        latEl.current.textContent = parts.join(" · ");
      }
      s.peaks.forEach((p, i) => {
        const el = meterEls.current[i];
        if (!el) return;
        const db = p > 0 ? 20 * Math.log10(p) : -90;
        // -60 dB tot 0 dB over de hele breedte.
        el.style.width = `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;
        el.style.background = db > -1 ? "var(--rust)" : db > -12 ? "var(--gold)" : "var(--sage-deep)";
      });
    }, 33);
    return () => window.clearInterval(id);
  }, [info, d]);

  // Instellingen meteen doorgeven als de motor loopt.
  useEffect(() => {
    if (!info) return;
    engine.setTempo([{ startBar: 0, bpm, num, den }]).catch((e) => setError(String(e)));
  }, [info, bpm, num, den]);
  useEffect(() => {
    if (info) void engine.setClick(click);
  }, [info, click]);
  useEffect(() => {
    if (info) void engine.setMonitor(monitor, Math.pow(10, monitorDb / 20));
  }, [info, monitor, monitorDb]);
  useEffect(() => {
    if (info) void engine.setExtraLatency(extra);
  }, [info, extra]);

  const finishTake = async (rec: Recording | null) => {
    setRecording(false);
    if (!rec || !info) return;
    const pos = await engine.position(rec.startFrame);
    const beatMs = (60000 / bpm) * (4 / den);
    setLastTake({ rec, bar: pos.bar + 1, beat: pos.beat + 1, ms: pos.fraction * beatMs });
  };

  const play = async () => {
    await engine.play();
    setPlaying(true);
  };
  const stop = async () => {
    const rec = await engine.stop();
    setPlaying(false);
    await finishTake(rec);
  };
  const rewind = () => engine.seek(0);
  const record = async () => {
    if (recording) {
      await finishTake(await engine.recordStop());
      return;
    }
    setError(null);
    try {
      await engine.recordStart(recChannels);
      setRecording(true);
      if (!playing) await play();
    } catch (e) {
      setError(String(e));
    }
  };

  if (available === null) return null;
  if (!available) {
    return <p className="mx-auto max-w-xl text-center text-[14px] text-[var(--ink-2)]">{d.onlyDesktop}</p>;
  }

  const bufLabel = (n: number | null, sr: number) => (n ? d.frames(n, fmt((n / sr) * 1000)) : d.bufferDefault);
  const sr = info?.sampleRate ?? rate ?? (output?.sampleRates.includes(48000) ? 48000 : 44100);

  return (
    <div className="mx-auto grid max-w-5xl gap-5 lg:grid-cols-[320px_1fr]">
      {/* Apparaten */}
      <section className="panel-soft flex flex-col gap-3 p-4">
        <label className="flex flex-col gap-1">
          <span className="label">{d.input}</span>
          <select className="slot px-2 py-1.5 text-[13px]" value={inputId} onChange={(e) => setInputId(e.target.value)}>
            <option value="">{d.noInput}</option>
            {inputs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({d.channels(x.inputChannels)}, {x.host})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">{d.output}</span>
          <select className="slot px-2 py-1.5 text-[13px]" value={outputId} onChange={(e) => setOutputId(e.target.value)}>
            {outputs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({d.channels(x.outputChannels)}, {x.host})
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <label className="flex flex-1 flex-col gap-1">
            <span className="label">{d.rate}</span>
            <select
              className="slot px-2 py-1.5 text-[13px]"
              value={rate ?? ""}
              onChange={(e) => setRate(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">{d.bufferDefault}</option>
              {(output?.sampleRates ?? []).map((r) => (
                <option key={r} value={r}>
                  {r / 1000} kHz
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-1 flex-col gap-1">
            <span className="label">{d.buffer}</span>
            <select
              className="slot px-2 py-1.5 text-[13px]"
              value={buffer ?? ""}
              onChange={(e) => setBuffer(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">{d.bufferDefault}</option>
              {BUFFERS.filter(
                (b) => (output?.bufferMin ?? 0) <= b && b <= (output?.bufferMax ?? Infinity),
              ).map((b) => (
                <option key={b} value={b}>
                  {bufLabel(b, sr)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[11.5px] text-[var(--ink-3)]">{d.bufferHint}</p>
        <div className="flex gap-2">
          <button onClick={start} className="slot slot-active flex-1 px-3 py-2 text-[14px] font-extrabold">
            {info ? d.restart : d.start}
          </button>
          {info && (
            <button
              onClick={async () => {
                await engine.shutdown();
                setInfo(null);
                setPlaying(false);
              }}
              className="slot px-3 py-2 text-[13px] font-bold"
            >
              {d.shutdown}
            </button>
          )}
        </div>
        {error && <p className="text-[13px] text-[var(--rust)]">{error}</p>}
        {info && (
          <div className="text-[12.5px] text-[var(--ink-2)]">
            <p>{d.running(info.sampleRate, bufLabel(info.bufferFrames, info.sampleRate))}</p>
            <p className="mt-1">
              <span className="label">{d.latency}</span>
              <br />
              <span ref={latEl}>…</span>
            </p>
          </div>
        )}
      </section>

      {info && (
        <div className="flex flex-col gap-4">
          {/* Transport */}
          <section className="panel-soft flex flex-wrap items-end gap-4 p-4">
            <label className="flex flex-col gap-1">
              <span className="label">{d.tempo}</span>
              <input
                type="number"
                min={20}
                max={300}
                value={bpm}
                onChange={(e) => setBpm(Math.max(20, Math.min(300, Number(e.target.value) || 0)))}
                className="slot w-20 px-2 py-1.5 text-[15px] font-bold"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">{d.meter}</span>
              <span className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={32}
                  value={num}
                  onChange={(e) => setNum(Math.max(1, Math.min(32, Number(e.target.value) || 1)))}
                  className="slot w-14 px-2 py-1.5 text-[15px] font-bold"
                />
                <span className="font-bold">/</span>
                <select value={den} onChange={(e) => setDen(Number(e.target.value))} className="slot px-2 py-1.5 text-[15px] font-bold">
                  {DENS.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </span>
            </label>
            <label className="flex items-center gap-1.5 pb-2 text-[13px] font-bold">
              <input type="checkbox" checked={click} onChange={(e) => setClick(e.target.checked)} />
              {d.click}
            </label>
            <div className="flex gap-1.5">
              <button onClick={rewind} className="slot px-3 py-1.5 text-[13px] font-bold">
                {d.rewind}
              </button>
              <button
                onClick={playing ? stop : play}
                className={`slot ${playing ? "slot-active" : ""} px-4 py-1.5 text-[14px] font-extrabold`}
              >
                {playing ? d.stop : d.play}
              </button>
              {info.inputChannels > 0 && (
                <button
                  onClick={record}
                  className="slot px-4 py-1.5 text-[14px] font-extrabold"
                  style={recording ? { background: "var(--rust)", color: "var(--parch-lit)" } : undefined}
                >
                  {recording ? d.recording : d.record}
                </button>
              )}
            </div>
            <span ref={posEl} className="display ml-auto pb-1 text-[20px]">
              {d.where(1, 1)}
            </span>
          </section>

          {/* Ingangen */}
          {info.inputChannels > 0 && (
            <section className="panel-soft flex flex-col gap-3 p-4">
              <h2 className="label">{d.meters}</h2>
              <div className="flex flex-col gap-1.5">
                {Array.from({ length: info.inputChannels }, (_, i) => (
                  <div key={i} className="flex items-center gap-2 text-[12px]">
                    <label className="flex w-28 items-center gap-1">
                      <input
                        type="checkbox"
                        checked={recChannels.includes(i)}
                        disabled={recording}
                        onChange={(e) =>
                          setRecChannels((cur) =>
                            e.target.checked ? [...cur, i].sort((a, b) => a - b) : cur.filter((c) => c !== i),
                          )
                        }
                      />
                      {d.channel(i + 1)}
                    </label>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full border border-[var(--ink-3)] bg-[var(--parch-deep)]">
                      <div
                        ref={(el) => {
                          meterEls.current[i] = el;
                        }}
                        className="h-full w-0"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11.5px] text-[var(--ink-3)]">{d.recordWhich}</p>

              <div className="flex flex-wrap items-center gap-2">
                <span className="label">{d.monitor}</span>
                <select
                  value={monitor ?? ""}
                  onChange={(e) => setMonitor(e.target.value === "" ? null : Number(e.target.value))}
                  className="slot px-2 py-1 text-[13px]"
                >
                  <option value="">{d.monitorOff}</option>
                  {Array.from({ length: info.inputChannels }, (_, i) => (
                    <option key={i} value={i}>
                      {d.channel(i + 1)}
                    </option>
                  ))}
                </select>
                <input
                  type="range"
                  min={-30}
                  max={6}
                  step={0.5}
                  value={monitorDb}
                  onChange={(e) => setMonitorDb(Number(e.target.value))}
                />
                <span className="w-14 text-[12px]">{fmt(monitorDb)} dB</span>
              </div>
              <p className="text-[11.5px] text-[var(--ink-3)]">{d.monitorHint}</p>

              <div className="flex flex-wrap items-center gap-2">
                <span className="label">{d.extra}</span>
                <input
                  type="number"
                  value={extra}
                  onChange={(e) => setExtra(Math.round(Number(e.target.value) || 0))}
                  className="slot w-24 px-2 py-1 text-[13px]"
                />
              </div>
              <p className="text-[11.5px] text-[var(--ink-3)]">{d.extraHint}</p>
            </section>
          )}

          {lastTake && (
            <section className="panel-soft p-4 text-[13px]">
              <p className="font-bold">{d.recorded(fmt(lastTake.rec.frames / lastTake.rec.sampleRate, 2))}</p>
              <p>{d.placed(lastTake.bar, lastTake.beat, fmt(lastTake.ms))}</p>
              <p className="mt-1 break-all text-[11.5px] text-[var(--ink-3)]">
                {d.savedAt}: {lastTake.rec.path}
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
