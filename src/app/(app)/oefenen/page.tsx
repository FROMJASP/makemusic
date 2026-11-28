import Link from "next/link";
import { getDict } from "@/i18n/server";
import { PRACTICE } from "@/i18n/practice";
import { Flourish } from "@/components/Character";
import { PanelPage } from "@/components/PanelPage";

export const dynamic = "force-dynamic";

export default async function PracticePage() {
  const { lang } = await getDict();
  const p = PRACTICE[lang];
  const cards = [
    { href: "/oefenen/stemmen", title: p.tunerCardTitle, brief: p.tunerCardBrief },
    { href: "/oefenen/triads", title: p.triadCardTitle, brief: p.triadCardBrief },
  ];
  return (
    <PanelPage>
      <div className="mb-4 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[27px] leading-none">{p.practiceTitle}</h1>
        <Flourish flip />
      </div>
      <p className="mx-auto mb-5 max-w-xl text-center text-[13.5px] text-[var(--ink-2)]">{p.practiceIntro}</p>
      <ul className="stagger mx-auto grid max-w-3xl gap-2 sm:grid-cols-2">
        {cards.map((c) => (
          <li key={c.href}>
            <Link href={c.href} className="slot flex h-full flex-col px-4 py-3.5">
              <span className="display text-[17px] leading-tight">{c.title}</span>
              <span className="mt-1 text-[13px] leading-snug text-[var(--ink-2)]">{c.brief}</span>
            </Link>
          </li>
        ))}
      </ul>
    </PanelPage>
  );
}
