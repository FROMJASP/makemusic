"use client";

import { useState } from "react";
import { KEY_SPIRITS, KeySpirit } from "@/content/keys";
import { KeySpirit3D } from "@/components/KeySpirit3D";
import { keyPalette } from "@/lib/constraints";
import { keyFacts } from "@/lib/keyfacts";
import { scaleSpelling } from "@/lib/theory";
import { Fretboard } from "./Fretboard";
import { NeckPovPanel } from "./NeckPovPanel";
import { ChordInfoCard } from "./ChordInfoCard";
import { keyLabel } from "@/lib/theory";
import { SpiritThumb } from "./SpiritThumb";
import { HoverCard } from "./HoverCard";
import { spiritFor } from "@/content/keys";
import { useT } from "@/i18n/client";

export function KeyLobby() {
  const { lang, t } = useT();
  const [pickedId, setPickedId] = useState(KEY_SPIRITS[0].id);
  const [view, setView] = useState<"spirit" | "neck" | "pov">("spirit");
  const picked = KEY_SPIRITS.find((s) => s.id === pickedId) ?? KEY_SPIRITS[0];

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-4 pb-4 sm:px-7">
      <div className="flex min-h-0 flex-1 gap-3">
        <SpiritSheet spirit={picked} lang={lang} t={t} onPick={setPickedId} />

        {/* Het toneel: het figuur, of de hele hals met CAGED. */}
        <section className="panel relative min-w-0 flex-1 overflow-hidden">
          <div className="absolute left-3 top-3 z-20 flex gap-1.5">
            {(["spirit", "neck", "pov"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`slot ${view === v ? "slot-active" : ""} px-2.5 py-1 text-[11px] font-bold`}
              >
                {v === "spirit" ? t.viewSpirit : v === "neck" ? t.viewNeck : t.viewPov}
              </button>
            ))}
          </div>

          {view === "spirit" ? (
            <>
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
            </>
          ) : view === "neck" ? (
            <Fretboard songKey={picked.key} />
          ) : (
            <NeckPovPanel songKey={picked.key} />
          )}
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
                } flex w-[86px] flex-col items-center gap-0.5 px-1 py-1.5`}
                title={s.name[lang]}
              >
                <SpiritThumb spirit={s} size={62} />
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

function SpiritSheet({
  spirit,
  lang,
  t,
  onPick,
}: {
  spirit: KeySpirit;
  lang: "nl" | "en";
  t: ReturnType<typeof useT>["t"];
  onPick: (id: string) => void;
}) {
  const palette = keyPalette(spirit.key);
  const [hover, setHover] = useState<{ index: number; rect: DOMRect } | null>(null);
  const facts = keyFacts(spirit.key);

  const signature =
    facts.signature.type === "none"
      ? t.noneWord
      : `${facts.signature.count} ${
          facts.signature.type === "sharps" ? t.sharpsWord : t.flatsWord
        } · ${facts.signature.notes.join(" ")}`;

  const guitar =
    facts.openChords >= 4 ? t.guitarEasy : facts.openChords >= 2 ? t.guitarMedium : t.guitarHard;

  const rows: [string, string][] = [
    [t.signatureLabel, signature],
    [t.openChordsLabel, `${t.openChordsOf(facts.openChords)}${facts.openChordNames.length ? " · " + facts.openChordNames.join(" ") : ""}`],
    [t.onGuitarLabel, guitar],
  ];
  if (facts.capo.length) {
    rows.push([t.capoLabel, facts.capo.map((c) => t.capoTip(c.fret, keyLabel(c.playAs, t))).join(" · ")]);
  }

  return (
    <aside className="panel flex w-[19rem] shrink-0 flex-col gap-4 overflow-y-auto p-5">
      <div>
        <p className="label">{keyLabel(spirit.key, t)}</p>
        <h1 className="display mt-0.5 text-[27px] leading-none">{spirit.name[lang]}</h1>
        <p className="mt-1 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--ink-3)]">
          {spirit.epithet[lang]}
        </p>
      </div>

      <hr className="dotted" />

      {/* Feiten die je kunt natellen, geen sfeerbeschrijving. */}
      <dl className="space-y-2">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[6.2rem_1fr] gap-2">
            <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--ink-3)]">
              {label}
            </dt>
            <dd className="text-[12.5px] leading-snug text-[var(--ink)]">{value}</dd>
          </div>
        ))}
      </dl>

      <hr className="dotted" />

      {/* De verwante toonsoorten als karakter, niet als losse afkorting. */}
      <div className="grid grid-cols-2 gap-2">
        <RelatedSpirit
          label={t.relativeLabel}
          from={spirit.key}
          songKey={facts.relative}
          what={t.relativeWhat}
          why={t.relativeWhy}
          lang={lang}
          t={t}
          onPick={onPick}
        />
        <RelatedSpirit
          label={t.parallelLabel}
          from={spirit.key}
          songKey={facts.parallel}
          what={t.parallelWhat}
          why={t.parallelWhy}
          lang={lang}
          t={t}
          onPick={onPick}
        />
      </div>

      <hr className="dotted" />

      <div>
        <p className="label mb-1.5">{t.chordsInKey}</p>
        <ol className="flex flex-wrap gap-1.5">
          {palette.map((p, i) => (
            <li
              key={p.numeral}
              onMouseEnter={(e) => setHover({ index: i, rect: e.currentTarget.getBoundingClientRect() })}
              onMouseLeave={() => setHover(null)}
            >
              <span className="slot flex min-w-[44px] cursor-help flex-col items-center px-1.5 py-1">
                <span className="display text-[13px] leading-none">{p.symbol}</span>
                <span className="mt-0.5 text-[9.5px] font-bold leading-none text-[var(--ink-3)]">
                  {p.numeral}
                </span>
              </span>
            </li>
          ))}
        </ol>

        <HoverCard anchor={hover?.rect ?? null}>
          {hover && (
            <ChordInfoCard
              symbol={palette[hover.index].symbol}
              numeral={palette[hover.index].numeral}
              songKey={spirit.key}
            />
          )}
        </HoverCard>
      </div>
    </aside>
  );
}

/** Klein kaartje met het figuur van een verwante toonsoort, plus uitleg bij hover. */
function RelatedSpirit({
  label,
  from,
  songKey,
  what,
  why,
  lang,
  t,
  onPick,
}: {
  label: string;
  from: KeySpirit["key"];
  songKey: KeySpirit["key"];
  what: string;
  why: string;
  lang: "nl" | "en";
  t: ReturnType<typeof useT>["t"];
  onPick: (id: string) => void;
}) {
  const spirit = spiritFor(songKey);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);

  // Welke noten verschillen er echt? Bij de parallelle toonsoort geen enkele.
  const here = scaleSpelling(from);
  const there = scaleSpelling(songKey);
  const changed = there.filter((n) => !here.includes(n));

  const chordsHere = keyPalette(from).map((c) => c.symbol);
  const chordsThere = keyPalette(songKey).map((c) => c.symbol);
  const shared = chordsThere.filter((c) => chordsHere.includes(c));

  return (
    <>
      <button
        onClick={() => onPick(spirit.id)}
        onMouseEnter={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setAnchor(null)}
        className="slot flex flex-col items-center gap-0.5 px-2 pb-2 pt-1.5 text-center"
        title={keyLabel(spirit.key, t)}
      >
        <span className="label leading-none">{label}</span>
        <SpiritThumb spirit={spirit} size={92} />
        <span className="display text-[13px] leading-none">{spirit.name[lang]}</span>
        <span className="text-[10px] font-bold leading-none text-[var(--ink-3)]">
          {keyLabel(spirit.key, t)}
        </span>
      </button>

      <HoverCard anchor={anchor}>
        <div className="panel-soft p-3.5">
          <p className="label">{label}</p>
          <p className="display mt-0.5 text-[16px] leading-tight">
            {keyLabel(from, t)} → {keyLabel(spirit.key, t)}
          </p>
          <p className="mt-1 text-[12.5px] font-bold text-[var(--ink)]">{what}</p>
          <hr className="dotted my-2" />
          <p className="text-[12px] leading-snug text-[var(--ink-2)]">{why}</p>
          <hr className="dotted my-2" />
          <p className="text-[11.5px] text-[var(--ink-2)]">
            {changed.length === 0 ? t.sameNotes : t.changedNotes(changed.join(" "))}
          </p>
          {shared.length > 0 && (
            <p className="mt-0.5 text-[11.5px] text-[var(--ink-3)]">
              {t.sharedChords(shared.join(" "))}
            </p>
          )}
        </div>
      </HoverCard>
    </>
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
