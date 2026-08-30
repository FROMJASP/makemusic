"use client";

import { useT } from "@/i18n/client";
import { TrackSpec } from "@/lib/song";
import { LevelMeter } from "./LevelMeter";
import { MonitorDelay } from "./MonitorDelay";
import { Waveform } from "./Waveform";

/**
 * De kop van één geluidsspoor: hoe het heet, welke ingang het pakt, hoe hard
 * dat binnenkomt en of je meeluistert. De opnames van dit spoor liggen als
 * blokken op de baan ernaast.
 */
export function TrackHeader({
  track,
  channels,
  inputOpen,
  recording,
  analyser,
  monitor,
  onMonitor,
  onInput,
  onGain,
  onChange,
  onRemove,
}: {
  track: TrackSpec;
  channels: number;
  /** Staat de ingang echt open? Anders slaat er ook niets uit.  */
  inputOpen: boolean;
  recording: boolean;
  analyser: () => AnalyserNode | null;
  /**
   * Of dit kanaal er nu echt doorheen komt. Dit is wat er hangt, niet wat je
   * aanklikte; klik je en gaat hij niet aan, dan ligt het niet aan de knop.
   */
  monitor: boolean;
  onMonitor: () => void;
  onInput: (channel: number, stereo: boolean) => void;
  onGain: (db: number) => void;
  onChange: (fn: (t: TrackSpec) => void) => void;
  onRemove?: () => void;
}) {
  const { t } = useT();
  const count = Math.max(1, channels);

  // Eén ingang kiezen in plaats van een kanaal én een los knopje voor mono of
  // stereo: je kiest kanaal 1, of het paar 1-2. Zo staat het ook op je kaart.
  const value = track.stereo ? `${track.channel}s` : `${track.channel}`;
  const pairs: number[] = [];
  for (let i = 0; i + 1 < count; i += 2) pairs.push(i);

  return (
    <div className="space-y-1.5 pr-1">
      <div className="flex items-center gap-1.5">
        {/* Scherpstellen: dit spoor gaat mee zodra je op opnemen drukt. */}
        <button
          onClick={() => onChange((x) => void (x.armed = !x.armed))}
          title={track.armed ? t.disarmTrack : t.armTrack}
          className={`slot flex h-6 w-6 shrink-0 items-center justify-center ${
            track.armed ? "slot-active" : ""
          }`}
        >
          <span
            className="block h-2.5 w-2.5 rounded-full"
            style={{
              background: track.armed
                ? recording
                  ? "var(--rust)"
                  : "color-mix(in srgb, var(--rust) 65%, transparent)"
                : "var(--ink-3)",
            }}
          />
        </button>

        <input
          value={track.name}
          onChange={(e) => onChange((x) => void (x.name = e.target.value))}
          className="display min-w-0 flex-1 bg-transparent text-[13px] outline-none"
        />

        {/* Meeluisteren. Licht op zodra het kanaal er echt doorheen komt. */}
        <button
          onClick={onMonitor}
          title={t.monitorHint}
          aria-label={t.monitor}
          className={`slot flex h-6 w-6 shrink-0 items-center justify-center ${
            monitor ? "slot-active" : ""
          }`}
          style={monitor ? { borderColor: "var(--rust)" } : undefined}
        >
          <Headphones on={monitor} />
        </button>

        {onRemove && (
          <button
            onClick={onRemove}
            title={t.removeTrack}
            className="shrink-0 text-[12px] leading-none text-[var(--ink-3)] hover:text-[var(--rust)]"
          >
            ×
          </button>
        )}
      </div>

      <label className="flex items-center gap-1.5">
        <span className="w-[1.9rem] shrink-0 text-[10px] font-bold text-[var(--ink-3)]">
          {t.inputShort}
        </span>
        <select
          value={value}
          onChange={(e) => {
            const raw = e.target.value;
            onInput(Number(raw.replace("s", "")), raw.endsWith("s"));
          }}
          title={t.inputPickHint}
          className="min-w-0 flex-1 text-[10.5px]"
        >
          {Array.from({ length: count }, (_, i) => (
            <option key={i} value={String(i)}>
              {t.channelN(i + 1)}
            </option>
          ))}
          {pairs.map((i) => (
            <option key={`${i}s`} value={`${i}s`}>
              {t.channelPair(i + 1, i + 2)}
            </option>
          ))}
        </select>
      </label>

      {/* Komt je gitaar zacht binnen, dan draai je hem hier op. Dit zit voor de
          meter, dus je ziet meteen wat het doet. */}
      <label className="flex items-center gap-1.5">
        <span className="w-[1.9rem] shrink-0 text-[10px] font-bold text-[var(--ink-3)]">
          {t.gain}
        </span>
        <input
          type="range"
          min={-12}
          max={30}
          step={1}
          value={track.gainDb ?? 0}
          onChange={(e) => onGain(Number(e.target.value))}
          onDoubleClick={() => onGain(0)}
          title={t.gainHint}
          className="min-w-0 flex-1 accent-[var(--sage-deep)]"
        />
        <span className="w-[2.4rem] shrink-0 text-right text-[10px] font-bold tabular-nums text-[var(--ink-2)]">
          {(track.gainDb ?? 0) > 0 ? "+" : ""}
          {track.gainDb ?? 0} dB
        </span>
      </label>

      <LevelMeter analyser={analyser} />
      {monitor && <MonitorDelay />}
      {!inputOpen && (
        <p className="text-[10px] font-bold leading-none text-[var(--ink-3)]">{t.inputClosed}</p>
      )}

      {track.armed && <Waveform analyser={analyser} recording={recording} height={22} />}
    </div>
  );
}

/** Een koptelefoontje; met de beugel dicht als je meeluistert. */
function Headphones({ on }: { on: boolean }) {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden fill="none">
      <path
        d="M2.4 9V7a4.6 4.6 0 0 1 9.2 0v2"
        stroke={on ? "var(--rust)" : "var(--ink-2)"}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <rect
        x="1"
        y="8.4"
        width="2.9"
        height="4"
        rx="1.1"
        fill={on ? "var(--rust)" : "var(--ink-2)"}
      />
      <rect
        x="10.1"
        y="8.4"
        width="2.9"
        height="4"
        rx="1.1"
        fill={on ? "var(--rust)" : "var(--ink-2)"}
      />
    </svg>
  );
}
