"use client";

import { useT } from "@/i18n/client";
import { RefObject } from "react";
import { InputDevice } from "@/lib/useRecorder";
import { Waveform } from "./Waveform";
import { AudioStatus } from "./AudioSettings";
import { Take } from "@/db/schema";

/** De opnamebalk: welke ingang, hoe hard, en wat er al opgenomen is. */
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
  onRecord,
  onStopRecord,
  takes,
  onDeleteTake,
  loopLabel,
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
  recording: boolean;
  onRecord: () => void;
  onStopRecord: () => void;
  takes: Take[];
  onDeleteTake: (id: string) => void;
  /** Wat de lus doet, als hij aanstaat. Anders niets. */
  loopLabel: string | null;
  disabledReason: string | null;
}) {
  const { t } = useT();
  // Een logaritmische balk leest prettiger dan een lineaire: zacht spel is
  // anders bijna onzichtbaar.
  const db = level > 0 ? 20 * Math.log10(level) : -60;
  const filled = Math.max(0, Math.min(1, (db + 54) / 54));

  return (
    <section className="panel-soft mt-4 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="label">{t.input}</span>
        <span className="max-w-[15rem] truncate text-[12px] font-bold text-[var(--ink-2)]">
          {devices.find((d) => d.id === deviceId)?.label ?? t.systemDefault}
          {channels > 1 ? ` · ${t.channelN(channel + 1)}` : ""}
        </span>
        <AudioStatus />

        <button
          onClick={armed ? onDisarm : onArm}
          className={`slot ${armed ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
        >
          {armed ? t.disconnect : t.connect}
        </button>

        {/* Niveaumeter met een streepje waar het te hard wordt. */}
        <span className="relative h-3 w-40 overflow-hidden rounded-full border border-[var(--ink-2)] bg-[var(--parch-deep)]">
          <span
            className="absolute inset-y-0 left-0 transition-[width] duration-75"
            style={{
              width: `${filled * 100}%`,
              background: db > -3 ? "var(--rust)" : db > -12 ? "var(--gold)" : "var(--sage-deep)",
            }}
          />
          <span className="absolute inset-y-0 right-[8%] w-px bg-[var(--ink-2)] opacity-50" />
        </span>

        <button
          onClick={recording ? onStopRecord : onRecord}
          disabled={!armed || !!disabledReason}
          title={disabledReason ?? undefined}
          className={`slot ml-auto px-3.5 py-1.5 text-[13px] font-bold ${
            recording ? "slot-active" : ""
          } ${!armed || disabledReason ? "opacity-45" : ""}`}
        >
          <span
            className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle"
            style={{ background: recording ? "var(--rust)" : "var(--ink-3)" }}
          />
          {recording ? t.recording : t.record}
        </button>
      </div>

      {/* De golfvorm loopt mee zodra je verbonden bent, ook voor je opneemt:
          zo zie je eerst of er iets binnenkomt en hoe hard. */}
      {armed && (
        <div className="mt-2.5">
          <Waveform analyser={analyser} recording={recording} />
        </div>
      )}

      {loopLabel && <p className="mt-2 text-[12px] text-[var(--ink-3)]">⟲ {loopLabel}</p>}
      {error && <p className="mt-2 text-[12px] text-[var(--rust)]">{t.micDenied}</p>}
      {!error && disabledReason && (
        <p className="mt-2 text-[12px] text-[var(--ink-3)]">{disabledReason}</p>
      )}

      <div className="mt-3">
        <p className="label mb-1.5">{t.takesLabel}</p>
        {takes.length === 0 ? (
          <p className="text-[12px] text-[var(--ink-3)]">{t.noTakes}</p>
        ) : (
          <ul className="space-y-1.5">
            {takes.map((take) => (
              <li key={take.id} className="slot flex items-center gap-3 px-3 py-1.5">
                <span className="w-[9rem] shrink-0">
                  <span className="display block truncate text-[13px] leading-tight">
                    {take.name}
                  </span>
                  {take.barCount > 0 && (
                    <span className="block text-[10px] font-bold leading-tight text-[var(--ink-3)]">
                      {t.takeBars(take.startBar + 1, take.startBar + take.barCount)}
                    </span>
                  )}
                </span>
                <audio
                  controls
                  preload="none"
                  src={`/api/takes/${take.id}`}
                  className="h-8 min-w-0 flex-1"
                />
                <button
                  onClick={() => onDeleteTake(take.id)}
                  className="shrink-0 text-[11px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]"
                >
                  {t.deleteTake}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
