"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";
import { measureRoundTrip } from "@/lib/latency";

/**
 * De rondgang meten in plaats van hem te schatten. We spelen een paar tikjes
 * uit je uitgang en kijken hoeveel later ze weer binnenkomen. Dat pakt de hele
 * keten, inclusief alles waar je geluidskaart over zwijgt.
 */
export function LatencyCalibration({
  ready,
  onOpen,
  context,
  input,
  value,
  onChange,
}: {
  ready: boolean;
  onOpen: () => Promise<boolean>;
  context: () => AudioContext | null;
  input: () => AudioNode | null;
  value: number | null;
  onChange: (ms: number | null) => void;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function measure() {
    setFailed(false);
    setBusy(true);
    try {
      if (!ready && !(await onOpen())) return;
      const ctx = context();
      const node = input();
      if (!ctx || !node) {
        setFailed(true);
        return;
      }
      const result = await measureRoundTrip(ctx, node);
      if (result.ms === null) setFailed(true);
      else onChange(result.ms);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="label">{t.latencyTitle}</span>
        <span className="text-[12px] font-bold text-[var(--ink-2)]">
          {value === null ? t.latencyGuessed : t.latencyMeasured(value)}
        </span>
      </div>
      <p className="mt-1 text-[12px] leading-snug text-[var(--ink-3)]">{t.latencyHint}</p>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          onClick={() => void measure()}
          disabled={busy}
          className={`slot px-3 py-1.5 text-[12px] font-bold ${busy ? "opacity-50" : ""}`}
        >
          {busy ? t.latencyBusy : t.latencyMeasure}
        </button>

        <label className="flex items-center gap-1.5 text-[11.5px] font-bold text-[var(--ink-3)]">
          {t.latencyByHand}
          <input
            type="number"
            value={value ?? ""}
            placeholder="–"
            onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
            className="w-16 border-b border-dotted border-[var(--ink-3)] text-right tabular-nums outline-none"
          />
          ms
        </label>

        {value !== null && (
          <button
            onClick={() => onChange(null)}
            className="text-[11.5px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]"
          >
            {t.latencyForget}
          </button>
        )}
      </div>

      {failed && <p className="mt-2 text-[12px] leading-snug text-[var(--rust)]">{t.latencyFailed}</p>}
    </div>
  );
}
