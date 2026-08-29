"use client";

import Link from "next/link";
import { useRecorder } from "@/lib/useRecorder";
import { useT } from "@/i18n/client";

/** De geluidsinstellingen: welke kaart, welk kanaal, welke uitgang. */
export function AudioSettings() {
  const { t } = useT();
  const rec = useRecorder();

  const db = rec.level > 0 ? 20 * Math.log10(rec.level) : -60;
  const filled = Math.max(0, Math.min(1, (db + 54) / 54));

  return (
    <section className="panel-soft mx-auto max-w-md p-5">
      <h2 className="label mb-1">{t.audioSettings}</h2>
      <p className="mb-4 text-[13px] text-[var(--ink-2)]">{t.audioHint}</p>

      <div className="space-y-3">
        <label className="block">
          <span className="label">{t.input}</span>
          <select
            value={rec.deviceId}
            onChange={(e) => rec.setDeviceId(e.target.value)}
            className="mt-1 block w-full text-[13px]"
          >
            <option value="">{t.systemDefault}</option>
            {rec.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="label">{t.inputChannel}</span>
          <select
            value={rec.channel}
            onChange={(e) => rec.setChannel(Number(e.target.value))}
            className="mt-1 block w-full text-[13px]"
            disabled={rec.channels < 2}
          >
            {Array.from({ length: Math.max(1, rec.channels) }, (_, i) => (
              <option key={i} value={i}>
                {t.channelN(i + 1)}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11.5px] text-[var(--ink-3)]">{t.monoNote}</span>
        </label>

        <label className="block">
          <span className="label">{t.output}</span>
          <select
            value={rec.outputDeviceId}
            onChange={(e) => rec.setOutputDeviceId(e.target.value)}
            className="mt-1 block w-full text-[13px]"
          >
            <option value="">{t.systemDefault}</option>
            {rec.outputs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-3 pt-1">
          <button
            onClick={rec.armed ? rec.disarm : () => void rec.arm()}
            className={`slot ${rec.armed ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
          >
            {rec.armed ? t.disconnect : t.connect}
          </button>
          <span className="relative h-3 flex-1 overflow-hidden rounded-full border border-[var(--ink-2)] bg-[var(--parch-deep)]">
            <span
              className="absolute inset-y-0 left-0"
              style={{
                width: `${filled * 100}%`,
                background: db > -3 ? "var(--rust)" : db > -12 ? "var(--gold)" : "var(--sage-deep)",
              }}
            />
          </span>
        </div>

        {rec.error ? (
          <p className="text-[12px] text-[var(--rust)]">{t.micDenied}</p>
        ) : (
          !rec.armed && <p className="text-[12px] text-[var(--ink-3)]">{t.testLevel}</p>
        )}
      </div>
    </section>
  );
}

/** Compacte regel in de werkplek; de keuzes zelf staan bij Instellingen. */
export function AudioStatus() {
  const { t } = useT();
  return (
    <Link href="/instellingen" className="text-[11.5px] text-[var(--ink-3)] hover:text-[var(--ink)]">
      {t.goToSettings} →
    </Link>
  );
}
