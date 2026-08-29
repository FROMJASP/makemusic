"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { KEY_SPIRITS } from "@/content/keys";
import { keyLabel } from "@/lib/theory";
import { SpiritPortrait } from "./SpiritPortrait";
import { useT } from "@/i18n/client";

/** Kies je metgezel voor deze quest. Slot 0 is de eerste, slot 1 de tweede. */
export function SpiritPicker({
  slot,
  taken,
  title,
  hint,
}: {
  slot: 0 | 1;
  taken?: string;
  title: string;
  hint: string;
}) {
  const { lang, t } = useT();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();

  function choose(id: string) {
    const next = new URLSearchParams(params.toString());
    next.set(slot === 0 ? "a" : "b", id);
    router.push(`${path}?${next.toString()}`);
  }

  return (
    <section>
      <h2 className="display text-[19px] leading-tight">{title}</h2>
      <p className="mt-0.5 mb-3 text-[13px] text-[var(--ink-2)]">{hint}</p>

      <ul className="stagger grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {KEY_SPIRITS.filter((s) => s.id !== taken).map((s) => (
          <li key={s.id}>
            <button
              onClick={() => choose(s.id)}
              className="slot flex w-full flex-col items-center gap-1 px-2 py-2.5"
            >
              <SpiritPortrait spec={s.spec} size={54} />
              <span className="display text-[13px] leading-none">{s.name[lang]}</span>
              <span className="text-[10px] font-bold leading-none text-[var(--ink-3)]">
                {keyLabel(s.key, t)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
