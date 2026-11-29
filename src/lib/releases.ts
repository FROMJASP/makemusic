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

export async function latestRelease(): Promise<Release | null> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  const token = process.env.MAKEMUSIC_RELEASES_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers,
      // Vijf minuten bewaren: GitHub staat zonder token 60 aanvragen per uur toe.
      next: { revalidate: 300 },
    });
    if (!res.ok) return lastGood;
    const list = (await res.json()) as GhRelease[];
    const r = list.find((x) => !x.draft && x.tag_name.startsWith("desktop-"));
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
