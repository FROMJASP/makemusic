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
  title: "OhMyDAW: the DAW the way you want it",
  description:
    "A DAW you set up completely your way, that follows you to any computer. Free, open source, no license. For Windows, Mac and Linux.",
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

  // De systemen met hun bestanden; je eigen systeem staat groot, de rest klein eronder.
  const groups = {
    windows: { title: s.windows, items: [{ p: "windows" as Platform, label: s.winInstaller, req: s.windowsReq }], note: undefined as string | undefined },
    mac: {
      title: s.mac,
      items: [
        { p: "mac-arm" as Platform, label: s.macArm, req: s.macArmReq },
        { p: "mac-intel" as Platform, label: s.macIntel, req: s.macIntelReq },
      ],
      note: s.macWhich as string | undefined,
    },
    linux: {
      title: s.linux,
      items: [
        { p: "linux-appimage" as Platform, label: s.appImage, req: s.linuxReq },
        { p: "linux-deb" as Platform, label: s.deb },
        { p: "linux-rpm" as Platform, label: s.rpm },
      ],
      note: undefined as string | undefined,
    },
  };
  const own = os;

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
        <span className="stage">{s.stageNote}</span>
        <h1>{s.title}</h1>
        <p className="lead">{s.lead}</p>
        <div className="ctas">
          <a href={primary?.href ?? "#download"} className="btn primary">{primary?.label ?? s.downloadAll}</a>
        </div>
        <p className="small">{s.free}</p>
      </section>

      <div className="shot">
        {/* Hoe je de studio naar je hand zet; maken met scripts/devlog-media.mjs layout. */}
        <video src="/devlog/layout.mp4" poster="/devlog/layout.jpg" aria-label={s.yoursTitle} autoPlay muted loop playsInline preload="metadata" />
      </div>

      <section id="features" className="wrap">
        <h2>{s.yoursTitle}</h2>
        <p className="intro">{s.yoursIntro}</p>
        <ul className="rows">
          {s.yours.map((f) => (
            <li key={f.t}>
              <h3>{f.t}</h3>
              <p>{f.d}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="wrap truth">
        <div>
          <h2>{s.freeTitle}</h2>
          <p>{s.freeBody}</p>
        </div>
        <ul>
          {s.freeChecks.map((c) => (
            <li key={c}>
              <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden>
                <path d="M2.5 7.5l3 3 6-7" fill="none" stroke="#4fd36a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {c}
            </li>
          ))}
        </ul>
      </section>

      <p className="wrap devnote">
        {s.devNote} <Link href="/devlog">devlog</Link>.
      </p>

      <section id="download" className={`band ${own ? "dlcenter" : ""}`}>
        <div className="wrap">
          <h2>{s.downloadTitle}</h2>
          <p className="intro">{s.downloadIntro}</p>
          {soon && release && <p className="note">{s.downloadSoon}</p>}
          {own ? (
            <>
              <div className="dlbox">
                {(() => {
                  const [main, ...rest] = groups[own].items;
                  const asset = release?.assets.find((a) => a.platform === main.p);
                  const restOk = rest.filter((it) => !release || release.assets.some((a) => a.platform === it.p));
                  return (
                    <>
                      <a className="dlbig" href={release ? `/download/${main.p}` : RELEASES_PAGE}>
                        <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden><path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        {s.downloadFor(groups[own].title)}
                      </a>
                      <p className="meta num">
                        {[release && `v${release.version} pre-alpha`, own === "mac" ? main.label : null, main.req, asset ? mb(asset.size) : null].filter(Boolean).join(" · ")}
                      </p>
                      {restOk.length > 0 && (
                        <p className="alt">
                          {restOk.map((it, k) => (
                            <span key={it.p}>
                              {k > 0 && " · "}
                              <a href={release ? `/download/${it.p}` : RELEASES_PAGE}>{it.label}</a>
                            </span>
                          ))}
                        </p>
                      )}
                      {groups[own].note && <p className="which">{groups[own].note}</p>}
                    </>
                  );
                })()}
                <details className="firsthelp">
                  <summary>{own === "mac" ? s.macFixTitle : s.unsignedTitle}</summary>
                  {own === "mac" ? (
                    <MacFirstOpen title={s.macFixTitle} why={s.macFixWhy} steps={s.macFixSteps} copy={s.macFixCopy} copied={s.macFixCopied} />
                  ) : (
                    <p>{own === "windows" ? s.winFirstOpen : s.linuxFirstOpen}</p>
                  )}
                </details>
              </div>
              <div className="dlother">
                <span className="lbl">{s.otherSystems}</span>
                {(Object.keys(groups) as (keyof typeof groups)[]).filter((k) => k !== own).map((k) => (
                  <span key={k} className="grp">
                    <b>{groups[k].title}</b>
                    {groups[k].items.map((it) => (
                      <a key={it.p} href={release ? `/download/${it.p}` : RELEASES_PAGE}>{it.label}</a>
                    ))}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <>
              {release && <p className="small">{s.version(release.version, release.prerelease)}</p>}
              <div className="dl">
                {(Object.keys(groups) as (keyof typeof groups)[]).map((k) => (
                  <DownloadCard key={k} title={groups[k].title} highlight={false} items={groups[k].items} note={groups[k].note} release={release} notYet={s.notYet} />
                ))}
              </div>
              <div className="unsigned">
                <p>{s.winFirstOpen}</p>
                <MacFirstOpen title={s.macFixTitle} why={s.macFixWhy} steps={s.macFixSteps} copy={s.macFixCopy} copied={s.macFixCopied} />
              </div>
            </>
          )}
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
