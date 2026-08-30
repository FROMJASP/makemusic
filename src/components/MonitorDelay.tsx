"use client";

import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import { outputDelayMs } from "@/lib/audio";

/**
 * Hoeveel tijd er zit tussen je aanslag en wat je hoort. Meeluisteren via de
 * browser heeft een bodem; is het te veel om op te spelen, dan is meeluisteren
 * op je geluidskaart zelf de weg. Dit zegt hoeveel het is in plaats van je te
 * laten raden.
 */
export function MonitorDelay() {
  const { t } = useT();
  const [ms, setMs] = useState<number | null>(null);

  useEffect(() => {
    const id = setInterval(() => setMs(outputDelayMs()), 1000);
    const first = setTimeout(() => setMs(outputDelayMs()), 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, []);

  if (ms === null) return null;
  // Boven een milliseconde of tien gaat samenspelen al wringen, en dit is
  // alleen de uitgang; wat je kaart aan de ingang doet komt er nog bij.
  const rough = ms > 10;

  return (
    <p
      className="text-[10px] font-bold leading-none"
      style={{ color: rough ? "var(--rust)" : "var(--ink-3)" }}
      title={t.delayHint}
    >
      {t.delayLabel(ms)}
    </p>
  );
}
