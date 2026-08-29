"use client";

import { RefObject } from "react";
import { useT } from "@/i18n/client";
import { InputDevice } from "@/lib/useRecorder";
import { AudioStatus } from "./AudioSettings";
import { Waveform } from "./Waveform";

/**
 * De kop van het geluidsspoor. Hier staat waar je geluid vandaan komt en hoe
 * hard het binnenkomt; je opnames zelf liggen als blokken op de tijdbalk
 * ernaast. Zo blijft het arrangement schoon.
 */
export function RecordBar({
  devices,
  deviceId,
  channel,
  channels,
  armed,
  onArm,
  onDisarm,
  level,
  analyser,
  error,
  recording,
  hasComp,
  compPlaying,
  onPlayComp,
  onStopComp,
  onClearComp,
  disabledReason,
}: {
  devices: InputDevice[];
  deviceId: string;
  channel: number;
  channels: number;
  armed: boolean;
  onArm: () => void;
  onDisarm: () => void;
  level: number;
  analyser: RefObject<AnalyserNode | null>;
  error: string | null;
  /** Alleen om de golfvorm te kleuren; de knop zit in het transport. */
  recording: boolean;
  hasComp: boolean;
  compPlaying: boolean;
  onPlayComp: () => void;
  onStopComp: () => void;
  onClearComp: () => void;
  disabledReason: string | null;
}) {
  const { t } = useT();
  // Een logaritmische balk leest prettiger dan een lineaire: zacht spel is
  // anders bijna onzichtbaar.
  const db = level > 0 ? 20 * Math.log10(level) : -60;
  const filled = Math.max(0, Math.min(1, (db + 54) / 54));

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="label">{t.audioTrack}</span>
        <AudioStatus />
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={armed ? onDisarm : onArm}
          className={`slot ${armed ? "slot-active" : ""} px-2.5 py-1 text-[11px] font-bold`}
        >
          {armed ? t.disconnect : t.connect}
        </button>
        <span className="relative h-2.5 flex-1 overflow-hidden rounded-full border border-[var(--ink-2)] bg-[var(--parch-deep)]">
          <span
            className="absolute inset-y-0 left-0 transition-[width] duration-75"
            style={{
              width: `${filled * 100}%`,
              background: db > -3 ? "var(--rust)" : db > -12 ? "var(--gold)" : "var(--sage-deep)",
            }}
          />
          <span className="absolute inset-y-0 right-[8%] w-px bg-[var(--ink-2)] opacity-50" />
        </span>
      </div>

      <p className="truncate text-[11px] font-bold text-[var(--ink-3)]" title={t.input}>
        {devices.find((d) => d.id === deviceId)?.label ?? t.systemDefault}
        {channels > 1 ? ` · ${t.channelN(channel + 1)}` : ""}
      </p>

      {armed && <Waveform analyser={analyser} recording={recording} height={34} />}

      {hasComp && (
        <div className="flex items-center gap-2 pt-0.5">
          <button
            onClick={compPlaying ? onStopComp : onPlayComp}
            className={`slot ${compPlaying ? "slot-active" : ""} px-2.5 py-1 text-[11px] font-bold`}
          >
            {compPlaying ? `■ ${t.compStop}` : `▶ ${t.compPlay}`}
          </button>
          <button
            onClick={onClearComp}
            className="text-[10px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]"
          >
            {t.compClear}
          </button>
        </div>
      )}

      {error && <p className="text-[11px] leading-snug text-[var(--rust)]">{t.micDenied}</p>}
      {!error && disabledReason && (
        <p className="text-[11px] leading-snug text-[var(--ink-3)]">{disabledReason}</p>
      )}
    </div>
  );
}
