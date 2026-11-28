import Link from "next/link";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { getDict } from "@/i18n/server";
import { SITE } from "@/i18n/site";
import { LANGS } from "@/i18n/dict";
import { setLanguage } from "@/app/settings-actions";
import { Character, CornerVine, Flourish } from "@/components/Character";
import { HeroNeck, Progression } from "@/components/site/HeroNeck";
import { latestRelease, Platform, Release } from "@/lib/releases";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "makemusic: leer muziek door het te maken",
  description:
    "Haal liedjes uit elkaar, schrijf je eigen en neem ze op. Studio, notatie en leraar in één, voor Windows, Mac en Linux.",
};

type Os = "windows" | "mac" | "linux" | null;

function detectOs(ua: string): Os {
  if (/Android|iPhone|iPad/i.test(ua)) return null;
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  if (/Linux|X11/i.test(ua)) return "linux";
  return null;
}

const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

export default async function Landing({ searchParams }: { searchParams: Promise<{ download?: string }> }) {
  const { lang } = await getDict();
  const s = SITE[lang];
  const os = detectOs((await headers()).get("user-agent") ?? "");
  const release = await latestRelease();
  const soon = (await searchParams).download === "soon";

  const has = (p: Platform) => release?.assets.find((a) => a.platform === p);
  // De hoofdknop: het eigen systeem als we dat weten en er een bestand voor is.
  const primary: { href: string; label: string } | null =
    os === "windows" && has("windows")
      ? { href: "/download/windows", label: s.downloadFor(s.windows) }
      : os === "mac" && (has("mac-arm") || has("mac-intel"))
        ? { href: "#download", label: s.downloadFor(s.mac) }
        : os === "linux" && has("linux-appimage")
          ? { href: "#download", label: s.downloadFor(s.linux) }
          : null;

  const statusLabel = { works: s.statusWorks, desktop: s.statusDesktop, soon: s.statusSoon };
  const statusClass = {
    works: "bg-[color-mix(in_srgb,var(--sage)_55%,var(--parch-lit))] border-[var(--sage-deep)]",
    desktop: "bg-[color-mix(in_srgb,var(--sky)_55%,var(--parch-lit))] border-[var(--ink-2)]",
    soon: "bg-[var(--parch-deep)] border-[var(--ink-3)] text-[var(--ink-2)]",
  };

  return (
    <div className="min-h-dvh">
      {/* Kop */}
      <header className="mx-auto flex max-w-6xl items-center gap-4 px-5 pt-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2">
          <Character name="quill" size={26} />
          <span className="display text-[20px] leading-none">makemusic</span>
        </Link>
        <nav className="ml-auto flex items-center gap-4 text-[14px] font-bold">
          <a href="#features" className="hidden hover:underline sm:inline">
            {s.navFeatures}
          </a>
          <a href="#download" className="hidden hover:underline sm:inline">
            {s.navDownload}
          </a>
          <form action={setLanguage} className="flex gap-1">
            {LANGS.map((l) => (
              <button
                key={l.code}
                name="lang"
                value={l.code}
                className={`rounded px-1.5 py-0.5 text-[12px] uppercase ${lang === l.code ? "bg-[var(--ink)] text-[var(--parch-lit)]" : "text-[var(--ink-2)]"}`}
              >
                {l.code}
              </button>
            ))}
          </form>
          <Link href="/quests" className="slot px-3 py-1.5 text-[13.5px]">
            {s.openApp}
          </Link>
        </nav>
      </header>

      {/* Held */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-14 pt-12 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
        <div className="rise">
          <p className="label mb-3">{s.kicker}</p>
          <h1 className="display text-[44px] leading-[1.02] sm:text-[60px]">{s.title}</h1>
          <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-[var(--ink-2)]">{s.lead}</p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <a
              href={primary?.href ?? "#download"}
              className="slot slot-active px-5 py-3 text-[16px] font-extrabold"
            >
              {primary?.label ?? s.downloadAll}
            </a>
            <Link href="/quests" className="slot px-5 py-3 text-[16px] font-bold">
              {s.tryBrowser}
            </Link>
          </div>
          <p className="mt-3 text-[13px] text-[var(--ink-3)]">{s.free}</p>
        </div>

        <div className="panel rise relative p-5">
          <CornerVine corner="tr" />
          <HeroNeck />
          <p className="mt-2 text-[12.5px] text-[var(--ink-2)]">{s.heroCaption}</p>
          <hr className="dotted my-4" />
          <p className="label mb-2">{s.heroProgression}</p>
          <Progression symbols={["C", "G", "Am", "F"]} keyTonic="C" />
        </div>
      </section>

      {/* De speurtocht */}
      <section className="border-y-2 border-[var(--ink)] bg-[var(--parch-deep)]">
        <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
          <div className="mb-8 flex flex-wrap items-center gap-3">
            <Flourish />
            <h2 className="display text-[32px] leading-none">{s.journeyTitle}</h2>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11.5px] font-extrabold ${statusClass.soon}`}>
              {s.statusSoon}
            </span>
          </div>
          <p className="mb-8 max-w-2xl text-[15.5px] text-[var(--ink-2)]">{s.journeyIntro}</p>
          <ol className="grid gap-4 md:grid-cols-4">
            {s.journey.map((j, i) => (
              <li key={i} className="panel-soft relative p-4">
                <span className="display absolute -top-4 left-4 grid h-8 w-8 place-items-center rounded-full border-2 border-[var(--ink)] bg-[var(--gold)] text-[15px]">
                  {i + 1}
                </span>
                <h3 className="display mt-2 text-[18px]">{j.t}</h3>
                <p className="mt-1 text-[14px] leading-snug text-[var(--ink-2)]">{j.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Wat er in zit */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-6 px-5 py-16 sm:px-8">
        <h2 className="display mb-8 text-[32px] leading-none">{s.featuresTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {s.features.map((f) => (
            <article key={f.t} className="panel-soft flex flex-col p-5">
              <span className={`mb-3 self-start rounded-full border px-2.5 py-0.5 text-[11.5px] font-extrabold ${statusClass[f.s]}`}>
                {statusLabel[f.s]}
              </span>
              <h3 className="display text-[20px] leading-tight">{f.t}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--ink-2)]">{f.d}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Klopt */}
      <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
        <div className="panel relative grid gap-6 p-7 md:grid-cols-[1.3fr_1fr]">
          <CornerVine corner="bl" />
          <div>
            <h2 className="display text-[28px] leading-tight">{s.truthTitle}</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[var(--ink-2)]">{s.truthBody}</p>
          </div>
          <ul className="grid content-center gap-2">
            {s.truthChecks.map((c) => (
              <li key={c} className="flex items-center gap-2.5 text-[15px] font-bold">
                <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden>
                  <path d="M2.5 7.5l3 3 6-7" fill="none" stroke="var(--sage-deep)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {c}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Download */}
      <section id="download" className="scroll-mt-6 border-t-2 border-[var(--ink)] bg-[var(--parch-deep)]">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
          <h2 className="display text-[32px] leading-none">{s.downloadTitle}</h2>
          <p className="mt-3 max-w-2xl text-[15.5px] text-[var(--ink-2)]">{s.downloadIntro}</p>
          {release ? (
            <p className="mt-1 text-[13px] text-[var(--ink-3)]">{s.version(release.version, release.prerelease)}</p>
          ) : null}
          {(soon || !release) && (
            <p className="panel-soft mt-5 max-w-2xl p-3 text-[14px] font-bold">{s.downloadSoon}</p>
          )}

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <DownloadCard
              title={s.windows}
              highlight={os === "windows"}
              items={[{ p: "windows", label: s.windows, req: s.windowsReq }]}
              release={release}
              notYet={s.notYet}
            />
            <DownloadCard
              title={s.mac}
              highlight={os === "mac"}
              items={[
                { p: "mac-arm", label: s.macArm, req: s.macArmReq },
                { p: "mac-intel", label: s.macIntel, req: s.macIntelReq },
              ]}
              note={s.macWhich}
              release={release}
              notYet={s.notYet}
            />
            <DownloadCard
              title={s.linux}
              highlight={os === "linux"}
              items={[
                { p: "linux-appimage", label: s.appImage, req: s.linuxReq },
                { p: "linux-deb", label: s.deb },
                { p: "linux-rpm", label: s.rpm },
              ]}
              release={release}
              notYet={s.notYet}
            />
          </div>

          <div className="mt-6 max-w-2xl text-[13.5px] text-[var(--ink-2)]">
            <p className="font-extrabold">{s.unsignedTitle}</p>
            <p>{s.unsignedBody}</p>
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-8 text-[13px] text-[var(--ink-3)] sm:px-8">
        <Character name="quill" size={18} />
        <span>{s.footer}</span>
        <a href="https://github.com/FROMJASP/makemusic" className="ml-auto underline hover:text-[var(--ink)]">
          {s.source}
        </a>
      </footer>
    </div>
  );
}

function DownloadCard({
  title,
  items,
  note,
  release,
  highlight,
  notYet,
}: {
  title: string;
  items: { p: Platform; label: string; req?: string }[];
  note?: string;
  release: Release | null;
  highlight: boolean;
  notYet: string;
}) {
  return (
    <div className={`panel-soft flex flex-col gap-2.5 p-5 ${highlight ? "ring-2 ring-[var(--sage-deep)]" : ""}`}>
      <h3 className="display text-[22px]">{title}</h3>
      {items.map((it) => {
        const asset = release?.assets.find((a) => a.platform === it.p);
        return asset ? (
          <a key={it.p} href={`/download/${it.p}`} className="slot flex flex-col px-3.5 py-2.5">
            <span className="text-[14.5px] font-extrabold">{it.label}</span>
            <span className="text-[12px] text-[var(--ink-2)]">
              {it.req ? `${it.req} · ` : ""}
              {mb(asset.size)}
            </span>
          </a>
        ) : (
          <div key={it.p} className="flex flex-col rounded-lg border border-dashed border-[var(--ink-3)] px-3.5 py-2.5 opacity-70">
            <span className="text-[14.5px] font-bold">{it.label}</span>
            <span className="text-[12px] text-[var(--ink-2)]">{it.req ? `${it.req} · ` : ""}{notYet}</span>
          </div>
        );
      })}
      {note && <p className="text-[12px] leading-snug text-[var(--ink-3)]">{note}</p>}
    </div>
  );
}
