"use client";

import Link from "next/link";
import { Key, keyLabel } from "@/lib/theory";
import { spiritFor } from "@/content/keys";
import { keyFacts } from "@/lib/keyfacts";
import { KeySpirit3D } from "./KeySpirit3D";
import { Motion } from "@/content/challenges";
import { useT } from "@/i18n/client";

/**
 * Het figuur van de toonsoort waarin je werkt. Verandert je toonsoort, dan
 * verandert je metgezel: dat maakt van "D majeur" iets met een gezicht.
 */
export function SpiritBadge({
  songKey,
  motion,
  size = "md",
  withBlurb = true,
}: {
  songKey: Key;
  motion?: Motion;
  size?: "sm" | "md";
  withBlurb?: boolean;
}) {
  const { lang, t } = useT();
  const spirit = spiritFor(songKey);
  const facts = keyFacts(songKey);
  const h = size === "sm" ? 118 : 176;

  return (
    <div className="panel-soft flex items-center gap-3 p-3">
      <KeySpirit3D spec={spirit.spec} motion={motion} className="shrink-0" style={{ width: h, height: h }} />
      <div className="min-w-0">
        <p className="label">{keyLabel(spirit.key, t)}</p>
        <Link
          href="/toonsoorten"
          className="display block text-[17px] leading-tight hover:text-[var(--sage-deep)]"
        >
          {spirit.name[lang]}
        </Link>
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--ink-3)]">
          {spirit.epithet[lang]}
        </p>
        {withBlurb && (
          <p className="mt-1.5 text-[12px] leading-snug text-[var(--ink-2)]">
            {facts.signature.type === "none"
              ? t.noneWord
              : `${facts.signature.count} ${
                  facts.signature.type === "sharps" ? t.sharpsWord : t.flatsWord
                }`}{" "}
            · {t.openChordsOf(facts.openChords)} {t.openChordsLabel.toLowerCase()}
          </p>
        )}
      </div>
    </div>
  );
}
