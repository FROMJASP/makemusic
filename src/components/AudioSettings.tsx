"use client";

import { Select } from "@/components/studio/Select";
import Link from "next/link";
import { useRecorder } from "@/lib/useRecorder";
import { LevelMeter } from "./LevelMeter";
import { LatencyCalibration } from "./LatencyCalibration";
import { LocalAudio } from "./LocalAudio";
import { useT } from "@/i18n/client";

/** De geluidsinstellingen: welke kaart, welk kanaal, welke uitgang. */
export function AudioSettings() {
  const { t } = useT();
  const rec = useRecorder();

  return (
    <section className="panel-soft mx-auto max-w-md p-5">
      <h2 className="label mb-1">{t.audioSettings}</h2>
      <p className="mb-4 text-[13px] text-[var(--ink-2)]">{t.audioHint}</p>

      <div className="space-y-3">
        <label className="block">
          <span className="label">{t.input}</span>
          <Select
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
          </Select>
        </label>

        <label className="block">
          <span className="label">{t.output}</span>
          <Select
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
          </Select>
        </label>

        <div className="flex items-center gap-3 pt-1">
          <button
            onClick={rec.open ? rec.close : () => void rec.connect()}
            className={`slot ${rec.open ? "slot-active" : ""} px-3 py-1.5 text-[12px] font-bold`}
          >
            {rec.open ? t.disconnect : t.connect}
          </button>
          <span className="flex-1">
            <LevelMeter analyser={() => rec.analyserFor(0)} height={12} />
          </span>
        </div>

        <hr className="dotted" />
        <LatencyCalibration
          ready={rec.open}
          onOpen={rec.connect}
          context={rec.context}
          input={() => rec.inputNode(0)}
          value={rec.latencyMs}
          onChange={rec.setLatencyMs}
        />

        <hr className="dotted" />
        <LocalAudio />

        {rec.error ? (
          <p className="text-[12px] text-[var(--rust)]">{t.micDenied}</p>
        ) : (
          !rec.open && <p className="text-[12px] text-[var(--ink-3)]">{t.testLevel}</p>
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
