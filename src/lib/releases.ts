// De nieuwste desktop-versie, uit de GitHub-releases van de (openbare) repo.
// Een token is niet nodig; als MAKEMUSIC_RELEASES_TOKEN er toch staat, telt
// GitHub de aanvragen op dat token in plaats van op het IP van de server.

import "server-only";

const REPO = "FROMJASP/ohmydaw";

export type Platform = "windows" | "mac-arm" | "mac-intel" | "linux-appimage" | "linux-deb" | "linux-rpm";

/** Welk bestand bij welk systeem hoort, op de namen die Tauri geeft. */
const PATTERNS: Record<Platform, RegExp> = {
  windows: /_x64-setup\.exe$/,
  "mac-arm": /_aarch64\.dmg$/,
  "mac-intel": /_x64\.dmg$/,
  "linux-appimage": /\.AppImage$/,
  "linux-deb": /_amd64\.deb$/,
  "linux-rpm": /\.x86_64\.rpm$/,
};

export const PLATFORMS = Object.keys(PATTERNS) as Platform[];

export function isPlatform(v: string): v is Platform {
  return v in PATTERNS;
}

export interface ReleaseAsset {
  platform: Platform;
  name: string;
  size: number;
  url: string;
}

export interface Release {
  tag: string;
  version: string;
  prerelease: boolean;
  publishedAt: string;
  assets: ReleaseAsset[];
}

interface GhRelease {
  tag_name: string;
  prerelease: boolean;
  draft: boolean;
  published_at: string;
  assets: { name: string; size: number; browser_download_url: string }[];
}

/** Waar een release-bestand bij hoort, of null als het geen installer is. */
export function platformOf(name: string): Platform | null {
  return PLATFORMS.find((p) => PATTERNS[p].test(name)) ?? null;
}

/**
 * De laatst gelukte opvraag. Lukt een opvraag bij GitHub even niet (limiet,
 * storing, net tijdens een uitrol), dan tonen we deze in plaats van "nog niet
 * beschikbaar".
 */
let lastGood: Release | null = null;

/** Versies vergelijken als getallen: 0.139.0 is nieuwer dan 0.99.0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => Number(x) || 0);
  const pb = b.split(/[.-]/).map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

export async function latestRelease(): Promise<Release | null> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  const token = process.env.MAKEMUSIC_RELEASES_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    // De release die GitHub "Latest" noemt (de desktop-workflow zorgt dat dat de hoogste versie is).
    // Niet de eerste uit de lijst: die sorteert op tagnaam als tekst, dus 0.99.0 kwam vóór 0.139.0
    // (bugjacht 4-12-2026: /download/mac-arm gaf 0.99.0).
    let r: GhRelease | null = null;
    // Vijf minuten bewaren: GitHub staat zonder token 60 aanvragen per uur toe.
    const latest = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers, next: { revalidate: 300 } });
    if (latest.ok) {
      const x = (await latest.json()) as GhRelease;
      if (!x.draft && x.tag_name.startsWith("desktop-")) r = x;
    }
    if (!r) {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, { headers, next: { revalidate: 300 } });
      if (!res.ok) return lastGood;
      const list = ((await res.json()) as GhRelease[]).filter((x) => !x.draft && !x.prerelease && x.tag_name.startsWith("desktop-"));
      list.sort((a, b) => compareVersions(b.tag_name.replace(/^desktop-/, ""), a.tag_name.replace(/^desktop-/, "")));
      r = list[0] ?? null;
    }
    if (!r) return lastGood;
    lastGood = {
      tag: r.tag_name,
      version: r.tag_name.replace(/^desktop-/, ""),
      prerelease: r.prerelease,
      publishedAt: r.published_at,
      assets: r.assets.flatMap((a) => {
        const platform = platformOf(a.name);
        return platform ? [{ platform, name: a.name, size: a.size, url: a.browser_download_url }] : [];
      }),
    };
    return lastGood;
  } catch {
    return lastGood;
  }
}

/** Waar de downloads staan als we GitHub even niet konden vragen. */
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
