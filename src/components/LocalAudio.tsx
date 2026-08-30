"use client";

import { useCallback, useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { clearTakes, usedBytes } from "@/lib/takeStore";

/**
 * Hoeveel je opnames op deze computer innemen, en hoe je ze kwijtraakt. Het
 * geluid staat hier en nergens anders, dus dit is de plek waar je dat ziet.
 */
export function LocalAudio() {
  const { t } = useT();
  const [bytes, setBytes] = useState<number | null>(null);

  const measure = useCallback(async () => {
    setBytes(await usedBytes());
  }, []);

  useEffect(() => {
    // Buiten de renderbeurt om meten; anders telt dit als een staatswijziging
    // midden in een effect en dat laat React kettingrenders draaien.
    const id = setTimeout(() => void measure(), 0);
    return () => clearTimeout(id);
  }, [measure]);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="label">{t.localAudio}</span>
        <span className="text-[12px] font-bold text-[var(--ink-2)]">
          {bytes === null ? "…" : t.localAudioUsed((bytes / 1024 / 1024).toFixed(1))}
        </span>
      </div>
      <p className="mt-1 text-[12px] leading-snug text-[var(--ink-3)]">{t.localAudioHint}</p>
      {!!bytes && (
        <button
          onClick={async () => {
            await clearTakes();
            await measure();
          }}
          className="mt-2 text-[11.5px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]"
        >
          {t.clearLocalAudio}
        </button>
      )}
    </div>
  );
}
