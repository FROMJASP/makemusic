"use client";

import { useT } from "@/i18n/client";
import { InputDevice } from "@/lib/useRecorder";
import { Take } from "@/db/schema";

/** De opnamebalk: welke ingang, hoe hard, en wat er al opgenomen is. */
export function RecordBar({
  devices,
  deviceId,
  setDeviceId,
  armed,
  onArm,
  onDisarm,
  level,
  error,
  recording,
  onRecord,
  onStopRecord,
  takes,
  onDeleteTake,
  disabledReason,
}: {
  devices: InputDevice[];
  deviceId: string;
  setDeviceId: (id: string) => void;
  armed: boolean;
  onArm: () => void;
  onDisarm: () => void;
  level: number;
  error: string | null;
  recording: boolean;
  onRecord: () => void;
  onStopRecord: () => void;
  takes: Take[];
  onDeleteTake: (id: string) => void;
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

        <select
          value={deviceId}
          onChange={(e) => setDeviceId(e.target.value)}
          className="max-w-[15rem] text-[12px]"
        >
          {devices.length === 0 && <option value="">—</option>}
          {devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>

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
                <span className="display w-[5.5rem] shrink-0 truncate text-[13px]">
                  {take.name}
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
