import Link from "next/link";
import type { Metadata } from "next";
import { Brand } from "@/components/Brand";
import { DEVLOG } from "@/content/devlog";
import { DISCORD_URL, SOURCE_URL } from "@/lib/links";

export const metadata: Metadata = {
  title: "Devlog · OhMyDAW",
  description: "What is new in OhMyDAW, the free and open-source DAW.",
};

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** Wat er nieuw is in OhMyDAW. De inhoud staat in src/content/devlog.ts. */
export default function Devlog() {
  return (
    <div className="site">
      <header className="top solid">
        <Link href="/" className="brand"><Brand className="brand-in" /></Link>
        <nav>
          <Link href="/#features" className="hide-sm">What it does</Link>
          <a href={DISCORD_URL} className="hide-sm">Discord</a>
          <Link href="/#download" className="btn">Download</Link>
        </nav>
      </header>
      <main className="wrap devlog">
        <h1>Devlog</h1>
        <p className="lead">What is new in OhMyDAW. The app updates itself, so you get all of this automatically. OhMyDAW is in pre-alpha: it changes every day and things can break.</p>
        <ol className="entries">
          {DEVLOG.map((e) => (
            <li key={`${e.date}-${e.version ?? e.title}`}>
              <div className="meta num">
                {e.version && <span className="ver">{e.version}</span>}
                <time dateTime={e.date}>{fmt(e.date)}</time>
              </div>
              <div>
                <h2>{e.title}</h2>
                <ul>
                  {e.items.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                {e.media && (
                  <div className="media">
                    {e.media.map((m) => (
                      <figure key={m.src}>
                        {/\.(mp4|webm)$/.test(m.src) ? (
                          <video src={m.src} aria-label={m.alt} autoPlay muted loop playsInline preload="metadata" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.src} alt={m.alt} loading="lazy" />
                        )}
                        {m.caption && <figcaption>{m.caption}</figcaption>}
                      </figure>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
        <p className="small">
          Want to help or follow along? <a href={DISCORD_URL}>Discord</a> · <a href={SOURCE_URL}>Source code</a>
        </p>
      </main>
    </div>
  );
}
