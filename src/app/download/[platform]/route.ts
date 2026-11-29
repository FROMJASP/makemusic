import { NextResponse } from "next/server";
import { isPlatform, latestRelease, RELEASES_PAGE } from "@/lib/releases";

/**
 * /download/windows, /download/mac-arm, enzovoort: stuurt door naar het
 * installatiebestand van de nieuwste versie op GitHub. Konden we GitHub even
 * niet vragen, dan naar de releasepagina daar, waar alle bestanden staan.
 */
export async function GET(req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const { platform } = await ctx.params;
  const back = new URL("/?download=soon#download", req.url);
  if (!isPlatform(platform)) return NextResponse.redirect(back);
  const release = await latestRelease();
  if (!release) return NextResponse.redirect(RELEASES_PAGE);
  const asset = release.assets.find((a) => a.platform === platform);
  return NextResponse.redirect(asset ? asset.url : back);
}
