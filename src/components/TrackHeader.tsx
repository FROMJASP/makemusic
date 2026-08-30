"use client";

import { useT } from "@/i18n/client";
import { TrackSpec } from "@/lib/song";
import { LevelMeter } from "./LevelMeter";
import { Waveform } from "./Waveform";

/**
 * De kop van één geluidsspoor: hoe het heet, welk kanaal van je geluidskaart
 * het pakt, of het meeneemt als je opneemt en of je meeluistert. De opnames van
 * dit spoor liggen als blokken op de baan ernaast.
 */
export function TrackHeader({
  track,
  channels,
  inputOpen,
  recording,
  analyser,
  monitor,
  onMonitor,
  onStereo,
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
  onStereo: () => void;
  onGain: (db: number) => void;
  onChange: (fn: (t: TrackSpec) => void) => void;
  onRemove?: () => void;
}) {
  const { t } = useT();

  return (
    <div className="space-y-1.5 pr-1">
      <div className="flex items-center gap-1.5">
        {/* Scherpstellen. Dit spoor gaat mee zodra je op opnemen drukt, en de
            ingang gaat vanzelf open; een verbind-knop hoort hier niet. */}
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

      <div className="flex items-center gap-1.5">
        <select
          value={track.channel}
          onChange={(e) => onChange((x) => void (x.channel = Number(e.target.value)))}
          title={t.inputChannel}
          className="text-[10.5px]"
        >
          {Array.from({ length: Math.max(1, channels) }, (_, i) => (
            <option key={i} value={i}>
              {t.channelN(i + 1)}
            </option>
          ))}
        </select>

        {/* Eén kanaal of twee. Een gitaar komt op één binnen en hoort niet als
            stereo op schijf te komen. */}
        <button
          onClick={onStereo}
          title={t.stereoHint}
          className={`slot ${track.stereo ? "slot-active" : ""} px-1.5 py-0.5 text-[10.5px] font-bold`}
        >
          {track.stereo ? t.stereo : t.mono}
        </button>

        {/* Meeluisteren. Uit tenzij je het aanzet, want via je speakers gaat
            dit rondzingen; met een koptelefoon is het juist wat je wil. */}
        <button
          onClick={onMonitor}
          title={t.monitorHint}
          className={`slot ${monitor ? "slot-active" : ""} px-2 py-0.5 text-[10.5px] font-bold`}
          style={monitor ? { borderColor: "var(--rust)", color: "var(--rust)" } : undefined}
        >
          {monitor ? `🎧 ${t.monitor}` : t.monitor}
        </button>
      </div>

      {/* Komt je gitaar zacht binnen, dan draai je hem hier op. Dit zit voor de
          meter, dus je ziet meteen wat het doet. */}
      <label className="flex items-center gap-1.5">
        <span className="w-[1.4rem] shrink-0 text-[10px] font-bold text-[var(--ink-3)]">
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
      <p className="text-[10px] font-bold leading-none text-[var(--ink-3)]">
        {inputOpen ? t.inputOpenLabel(channels) : t.inputClosed}
      </p>

      {track.armed && <Waveform analyser={analyser} recording={recording} height={26} />}
    </div>
  );
}
