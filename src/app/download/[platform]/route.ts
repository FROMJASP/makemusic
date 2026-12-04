import { NextResponse } from "next/server";
import { isPlatform, latestRelease, RELEASES_PAGE } from "@/lib/releases";

/**
 * /download/windows, /download/mac-arm, enzovoort: stuurt door naar het
 * installatiebestand van de nieuwste versie op GitHub. Konden we GitHub even
 * niet vragen, dan naar de releasepagina daar, waar alle bestanden staan.
 */
/** Korte namen: een Mac zegt in de user-agent niet of hij Apple Silicon of Intel heeft, dus mac is arm. */
const ALIASES: Record<string, string> = { mac: "mac-arm", macos: "mac-arm", win: "windows", linux: "linux-appimage" };

/**
 * Terug naar de downloadsectie. Relatief: in de container is req.url het interne adres
 * (https://0.0.0.0:3000), dus een absolute URL daaruit stuurde bezoekers daarheen.
 */
const back = () => new Response(null, { status: 307, headers: { Location: "/?download=soon#download" } });

export async function GET(_req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const asked = (await ctx.params).platform.toLowerCase();
  const platform = ALIASES[asked] ?? asked;
  if (!isPlatform(platform)) return back();
  const release = await latestRelease();
  if (!release) return NextResponse.redirect(RELEASES_PAGE);
  const asset = release.assets.find((a) => a.platform === platform);
  return asset ? NextResponse.redirect(asset.url) : back();
}
