"use client";

import { useState } from "react";
import { KEY_SPIRITS, KeySpirit } from "@/content/keys";
import { KeySpirit3D } from "@/components/KeySpirit3D";
import { keyPalette } from "@/lib/constraints";
import { keyLabel } from "@/lib/theory";
import { useT } from "@/i18n/client";

export function KeyLobby() {
  const { lang, t } = useT();
  const [pickedId, setPickedId] = useState(KEY_SPIRITS[0].id);
  const picked = KEY_SPIRITS.find((s) => s.id === pickedId) ?? KEY_SPIRITS[0];

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-4 pb-4 sm:px-7">
      <div className="flex min-h-0 flex-1 gap-3">
        <SpiritSheet spirit={picked} lang={lang} t={t} />

        {/* Het toneel: alleen het gekozen figuur staat in 3D. */}
        <section className="panel relative min-w-0 flex-1 overflow-hidden">
          <span
            className="display pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 select-none text-[28vh] leading-none opacity-[0.07]"
            aria-hidden
          >
            {picked.key.tonic}
          </span>

          <KeySpirit3D spec={picked.spec} className="absolute inset-0" />

          <div className="pointer-events-none absolute bottom-4 left-5">
            <p className="display text-[30px] leading-none">{picked.name[lang]}</p>
            <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-[var(--ink-2)]">
              {picked.epithet[lang]}
            </p>
          </div>
          <span className="pointer-events-none absolute bottom-4 right-5 text-[11px] text-[var(--ink-3)]">
            {t.dragToTurn}
          </span>
        </section>

        <GearRail spirit={picked} t={t} />
      </div>

      {/* De rij met alle vierentwintig toonsoorten, zoals een skin-balk. */}
      <div className="panel shrink-0 overflow-x-auto px-3 py-2.5">
        <ol className="stagger flex gap-2">
          {KEY_SPIRITS.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => setPickedId(s.id)}
                className={`slot ${
                  s.id === pickedId ? "slot-active" : ""
                } flex w-[74px] flex-col items-center gap-1 px-1 py-1.5`}
                title={s.name[lang]}
              >
                <Emblem spirit={s} />
                <span className="display text-[12px] leading-none">
                  {s.key.tonic}
                  {s.key.mode === "minor" ? "m" : ""}
                </span>
                <span className="w-full truncate text-center text-[9.5px] leading-none text-[var(--ink-3)]">
                  {s.name[lang]}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function Emblem({ spirit }: { spirit: KeySpirit }) {
  const [base, accent, glow] = spirit.spec.colors;
  return (
    <span
      className="grid h-9 w-9 place-items-center rounded-[9px_7px_10px_8px/8px_10px_7px_9px] border-[1.5px] border-[var(--ink-2)]"
      style={{ background: `radial-gradient(circle at 35% 30%, ${glow}, ${base} 55%, ${accent})` }}
    >
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: accent, opacity: 0.85 }} />
    </span>
  );
}

function SpiritSheet({
  spirit,
  lang,
  t,
}: {
  spirit: KeySpirit;
  lang: "nl" | "en";
  t: ReturnType<typeof useT>["t"];
}) {
  const stats = spirit.spec.stats;
  const rows = [
    { label: t.statLight, value: stats.light },
    { label: t.statTension, value: stats.tension },
    { label: t.statWarmth, value: stats.warmth },
    { label: t.statWeight, value: stats.weight },
  ];
  const palette = keyPalette(spirit.key);

  return (
    <aside className="panel flex w-[19rem] shrink-0 flex-col gap-4 overflow-y-auto p-5">
      <div>
        <p className="label">{keyLabel(spirit.key, t)}</p>
        <h1 className="display mt-0.5 text-[27px] leading-none">{spirit.name[lang]}</h1>
        <p className="mt-1 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--ink-3)]">
          {spirit.epithet[lang]}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
        {rows.map((r) => (
          <div key={r.label}>
            <p className="text-[11px] font-bold text-[var(--ink-2)]">{r.label}</p>
            <div className="mt-1 flex gap-[3px]">
              {[1, 2, 3, 4, 5].map((i) => (
                <span
                  key={i}
                  className="h-[7px] flex-1 rounded-[2px] border border-[var(--ink-2)]"
                  style={{
                    background: i <= r.value ? spirit.spec.colors[1] : "transparent",
                    opacity: i <= r.value ? 1 : 0.35,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      <hr className="dotted" />

      <p className="text-[13px] leading-relaxed text-[var(--ink-2)]">{spirit.blurb[lang]}</p>

      <hr className="dotted" />

      <div>
        <p className="label mb-1.5">{t.chordsInKey}</p>
        <ol className="flex flex-wrap gap-1.5">
          {palette.map((p) => (
            <li
              key={p.numeral}
              className="slot flex min-w-[44px] flex-col items-center px-1.5 py-1"
            >
              <span className="display text-[13px] leading-none">{p.symbol}</span>
              <span className="mt-0.5 text-[9.5px] font-bold leading-none text-[var(--ink-3)]">
                {p.numeral}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}

function GearRail({ spirit, t }: { spirit: KeySpirit; t: ReturnType<typeof useT>["t"] }) {
  const slots = [
    { label: t.slotHat, has: spirit.spec.head !== "none" },
    { label: t.slotEyewear, has: false },
    { label: t.slotItem, has: spirit.spec.item !== "none" },
  ];

  return (
    <aside className="panel hidden w-[9.5rem] shrink-0 flex-col gap-2.5 p-4 lg:flex">
      <p className="label">{t.cosmetics}</p>
      {slots.map((s) => (
        <div key={s.label} className="slot flex flex-col items-center gap-1 px-2 py-2.5">
          <span
            className="tile"
            style={{
              width: 38,
              height: 38,
              opacity: s.has ? 1 : 0.45,
              background: s.has ? "var(--parch-lit)" : "var(--parch-deep)",
            }}
          >
            {s.has ? (
              <span className="h-3.5 w-3.5 rounded-full bg-[var(--sage-deep)]" />
            ) : (
              <Padlock />
            )}
          </span>
          <span className="text-[10.5px] font-bold text-[var(--ink-2)]">{s.label}</span>
          {!s.has && <span className="text-[9.5px] text-[var(--ink-3)]">{t.locked}</span>}
        </div>
      ))}
      <p className="mt-1 text-[10.5px] leading-snug text-[var(--ink-3)]">{t.cosmeticsHint}</p>
    </aside>
  );
}

function Padlock() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
      <g fill="none" stroke="var(--ink-3)" strokeWidth="1.4" strokeLinecap="round">
        <path d="M5 7V5a3 3 0 0 1 6 0v2" />
        <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" fill="var(--parch-lit)" />
      </g>
    </svg>
  );
}
