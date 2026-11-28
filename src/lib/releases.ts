// De nieuwste desktop-versie, uit de GitHub-releases. De repo is privé, dus
// dit kan alleen met een token op de server (MAKEMUSIC_RELEASES_TOKEN, alleen
// leesrechten op deze repo). Zonder token zegt de site eerlijk dat de download
// er nog niet is.

import "server-only";

const REPO = "FROMJASP/makemusic";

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
  id: number;
  name: string;
  size: number;
}

export interface Release {
  tag: string;
  version: string;
  prerelease: boolean;
  publishedAt: string;
  assets: ReleaseAsset[];
}

function token(): string | null {
  return process.env.MAKEMUSIC_RELEASES_TOKEN || null;
}

interface GhAsset {
  id: number;
  name: string;
  size: number;
}
interface GhRelease {
  tag_name: string;
  prerelease: boolean;
  draft: boolean;
  published_at: string;
  assets: GhAsset[];
}

/** Waar een release-bestand bij hoort, of null als het geen installer is. */
export function platformOf(name: string): Platform | null {
  return PLATFORMS.find((p) => PATTERNS[p].test(name)) ?? null;
}

export async function latestRelease(): Promise<Release | null> {
  const t = token();
  if (!t) return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers: { Authorization: `Bearer ${t}`, Accept: "application/vnd.github+json" },
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const list = (await res.json()) as GhRelease[];
    const r = list.find((x) => !x.draft && x.tag_name.startsWith("desktop-"));
    if (!r) return null;
    return {
      tag: r.tag_name,
      version: r.tag_name.replace(/^desktop-/, ""),
      prerelease: r.prerelease,
      publishedAt: r.published_at,
      assets: r.assets.flatMap((a) => {
        const platform = platformOf(a.name);
        return platform ? [{ platform, id: a.id, name: a.name, size: a.size }] : [];
      }),
    };
  } catch {
    return null;
  }
}

/**
 * Een tijdelijke, openbare link naar het bestand. GitHub stuurt bij een privé
 * repo door naar een ondertekende link die een paar minuten geldig is; die
 * geven we door, zodat het bestand niet door onze server hoeft.
 */
export async function assetUrl(id: number): Promise<string | null> {
  const t = token();
  if (!t) return null;
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/assets/${id}`, {
    headers: { Authorization: `Bearer ${t}`, Accept: "application/octet-stream" },
    redirect: "manual",
    cache: "no-store",
  });
  return res.headers.get("location");
}
