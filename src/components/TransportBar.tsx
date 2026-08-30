"use client";

import { useT } from "@/i18n/client";

/**
 * De transportbalk, bovenaan en in het midden zoals in elke studio-app. Alles
 * wat met spelen te maken heeft staat hier bij elkaar: waar je bent, de
 * knoppen, en hoe snel het gaat. De werkplek eronder gaat alleen over je stuk.
 */
export function TransportBar({
  playing,
  countingIn,
  positionBar,
  onPlay,
  onStop,
  bpm,
  onBpm,
  metronome,
  onMetronome,
  chordsAlong,
  onChordsAlong,
  countIn,
  onCountIn,
  output,
  onResetOutput,
  loop,
  totalBars,
  onToggleLoop,
  onClearLoop,
  recording,
  onRecord,
  onStopRecord,
  inputError,
}: {
  playing: boolean;
  countingIn: boolean;
  positionBar: number | null;
  onPlay: () => void;
  onStop: () => void;
  bpm: number;
  onBpm: (n: number) => void;
  metronome: boolean;
  onMetronome: () => void;
  chordsAlong: boolean;
  onChordsAlong: () => void;
  countIn: boolean;
  onCountIn: () => void;
  /** De uitgang waar alles heen gaat, of null als die niet meer bestaat. */
  output: string | null;
  onResetOutput: () => void;
  loop: { from: number; to: number } | null;
  totalBars: number;
  onToggleLoop: () => void;
  onClearLoop: () => void;
  recording: boolean;
  onRecord: () => void;
  onStopRecord: () => void;
  /** Ging de ingang niet open, dan hoor je dat te lezen waar je drukte. */
  inputError: string | null;
}) {
  const { t } = useT();
  const whole = loop && loop.from === 0 && loop.to === totalBars - 1;

  return (
    <section className="panel grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-2">
      {/* Links: waar je bent. Een vast, breed vakje, anders springt de balk
          heen en weer zodra het maatnummer een cijfer langer wordt. */}
      <div className="flex items-center gap-2">
        <span className="label">{t.positionLabel}</span>
        <span className="display w-[4.5rem] tabular-nums text-[19px] leading-none text-[var(--ink)]">
          {countingIn ? "–" : positionBar === null ? "–" : positionBar + 1}
        </span>
        {countingIn && (
          <span className="text-[11px] font-bold text-[var(--ink-3)]">{t.countingIn}</span>
        )}
      </div>

      {/* Midden: de knoppen. */}
      <div className="flex items-center gap-2">
        <button
          onClick={playing ? onStop : onPlay}
          className={`slot ${playing ? "slot-active" : ""} flex items-center gap-2 px-4 py-1.5 text-[14px] font-bold`}
        >
          {playing ? "■" : "▶"} {playing ? t.stop : t.play}
        </button>

        {/* Nooit uitgeschakeld. Staat er niets scherp, dan regelt de knop dat
            zelf; een knop waar je niet op kunt klikken legt niets uit. */}
        <button
          onClick={recording ? onStopRecord : onRecord}
          title={t.recordHint}
          className={`slot flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-bold ${
            recording ? "slot-active" : ""
          }`}
        >
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ background: recording ? "var(--rust)" : "var(--ink-3)" }}
          />
          {recording ? t.recording : t.record}
        </button>

        <span
          className={`slot ${loop ? "slot-active" : ""} flex items-center gap-2 px-3 py-1.5 text-[12px] font-bold`}
        >
          <button onClick={onToggleLoop}>⟲ {loop ? t.loop : t.loopOff}</button>
          {loop && (
            <>
              <span className="text-[var(--ink-2)]">
                {whole ? t.loopWhole : t.loopBars(loop.from + 1, loop.to + 1)}
              </span>
              <button
                onClick={onClearLoop}
                title={t.loopOff}
                className="text-[var(--ink-3)] hover:text-[var(--rust)]"
              >
                ×
              </button>
            </>
          )}
        </span>
      </div>

      {/* Rechts: hoe snel, en wat je erbij hoort. */}
      <div className="flex items-center justify-end gap-2">
        <span className="slot flex items-center gap-2 px-3 py-1.5 text-[12px] font-bold">
          {t.tempo}
          <input
            type="range"
            min={50}
            max={180}
            value={bpm}
            onChange={(e) => onBpm(Number(e.target.value))}
            className="w-24 accent-[var(--sage-deep)]"
          />
          <span className="w-8 tabular-nums text-[var(--ink-2)]">{bpm}</span>
        </span>

        <button
          onClick={onMetronome}
          className={`slot ${metronome ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
        >
          {t.metronome}
        </button>

        <button
          onClick={onChordsAlong}
          className={`slot ${chordsAlong ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
        >
          {t.chordsAlong}
        </button>

        <button
          onClick={onCountIn}
          title={t.countInHint}
          className={`slot ${countIn ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
        >
          {t.countIn}
        </button>
      </div>

      {/* Waar het geluid heen gaat. Hoor je niets terwijl de meter uitslaat, dan
          staat het antwoord hier: het gaat naar een uitgang waar je niet
          luistert, of naar een die er niet meer is. */}
      <div className="col-span-3 flex items-center justify-center gap-2 text-[11px] text-[var(--ink-3)]">
        <span>{t.outputLabel}</span>
        <span className={output ? "font-bold" : "font-bold text-[var(--rust)]"}>
          {output ?? t.outputGone}
        </span>
        <button onClick={onResetOutput} className="font-bold underline hover:text-[var(--ink)]">
          {t.useSystemOutput}
        </button>
      </div>

      {inputError && (
        <p className="col-span-3 text-center text-[11.5px] text-[var(--rust)]">{inputError}</p>
      )}
    </section>
  );
}
