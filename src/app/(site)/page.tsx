import Link from "next/link";
import { Brand } from "@/components/Brand";
import { OmdMeter } from "@/components/site/OmdMeter";
import { MacFirstOpen } from "@/components/site/MacFirstOpen";
import { CONTRIBUTING_URL, DISCORD_URL, SOURCE_URL } from "@/lib/links";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { getDict } from "@/i18n/server";
import { SITE } from "@/i18n/site";
import { latestRelease, Platform, Release, RELEASES_PAGE } from "@/lib/releases";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "OhMyDAW: a complete, free DAW",
  description:
    "Record, edit, mix and export, with its own audio engine for Windows, Mac and Linux. Free and open source.",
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

  return (
    <div className="site">
      <header className="top">
        <Link href="/" className="brand"><Brand className="brand-in" /></Link>
        <nav>
          <a href="#features" className="hide-sm">{s.navFeatures}</a>
          <Link href="/devlog" className="hide-sm">Devlog</Link>
          <a href={DISCORD_URL} className="hide-sm">Discord</a>
          <a href={primary?.href ?? "#download"} className="btn">{s.downloadAll}</a>
        </nav>
      </header>

      <section className="hero">
        <div className="meter">
          <OmdMeter className="omd" />
        </div>
        <h1>{s.title}</h1>
        <p className="lead">{s.lead}</p>
        <div className="ctas">
          <a href={primary?.href ?? "#download"} className="btn primary">{primary?.label ?? s.downloadAll}</a>
        </div>
        <p className="small">{s.free}</p>
      </section>

      <div className="shot">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/studio-edit.jpg" alt="" width={2880} height={1520} />
      </div>

      <section id="features" className="wrap">
        <h2>{s.featuresTitle}</h2>
        <ul className="rows">
          {s.features.map((f) => (
            <li key={f.t}>
              <h3>{f.t}</h3>
              <p>{f.d}</p>
              <span className={`state ${f.s}`}>{statusLabel[f.s]}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="band">
        <div className="wrap">
          <div className="head">
            <h2>{s.journeyTitle}</h2>
          </div>
          <p className="intro">{s.journeyIntro}</p>
          <ol className="steps">
            {s.journey.map((j, i) => (
              <li key={i}>
                <span className="n">{String(i + 1).padStart(2, "0")}</span>
                <h3>{j.t}</h3>
                <p>{j.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="wrap truth">
        <div>
          <h2>{s.truthTitle}</h2>
          <p>{s.truthBody}</p>
        </div>
        <ul>
          {s.truthChecks.map((c) => (
            <li key={c}>
              <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden>
                <path d="M2.5 7.5l3 3 6-7" fill="none" stroke="#4fd36a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {c}
            </li>
          ))}
        </ul>
      </section>

      <div className="shot small-shot">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/studio-mix.jpg" alt="" width={2880} height={1520} loading="lazy" />
      </div>

      <section id="download" className="band">
        <div className="wrap">
          <h2>{s.downloadTitle}</h2>
          <p className="intro">{s.downloadIntro}</p>
          {release ? <p className="small">{s.version(release.version, release.prerelease)}</p> : null}
          {soon && release && <p className="note">{s.downloadSoon}</p>}
          <div className="dl">
            <DownloadCard title={s.windows} highlight={os === "windows"} items={[{ p: "windows", label: s.windows, req: s.windowsReq }]} release={release} notYet={s.notYet} />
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
          <div className="unsigned">
            <b>{s.unsignedTitle}</b>
            <p>{s.unsignedBody}</p>
            {/* Tijdelijk, tot de Mac-build genotariseerd is (zie MacFirstOpen). */}
            <MacFirstOpen title={s.macFixTitle} why={s.macFixWhy} steps={s.macFixSteps} copy={s.macFixCopy} copied={s.macFixCopied} />
          </div>
        </div>
      </section>

      <footer className="wrap foot">
        <span>{s.footer}</span>
        <span>
          <Link href="/devlog">Devlog</Link> · <a href={DISCORD_URL}>Discord</a> · <a href={CONTRIBUTING_URL}>{s.contribute}</a> · <Link href="/privacy">Privacy</Link> · <a href={SOURCE_URL}>{s.source}</a>
        </span>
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
    <div className={`card dlcard ${highlight ? "hl" : ""}`}>
      <h3>{title}</h3>
      {items.map((it) => {
        const asset = release?.assets.find((a) => a.platform === it.p);
        // Konden we GitHub even niet vragen, dan gaat de link naar de releasepagina daar.
        if (!release) {
          return (
            <a key={it.p} href={RELEASES_PAGE} className="file">
              <b>{it.label}</b>
              <span>{it.req ? `${it.req} · ` : ""}GitHub</span>
            </a>
          );
        }
        return asset ? (
          <a key={it.p} href={`/download/${it.p}`} className="file">
            <b>{it.label}</b>
            <span>{it.req ? `${it.req} · ` : ""}{mb(asset.size)}</span>
          </a>
        ) : (
          <div key={it.p} className="file off">
            <b>{it.label}</b>
            <span>{it.req ? `${it.req} · ` : ""}{notYet}</span>
          </div>
        );
      })}
      {note && <p className="small">{note}</p>}
    </div>
  );
}
