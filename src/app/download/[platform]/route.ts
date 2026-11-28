import { NextResponse } from "next/server";
import { assetUrl, isPlatform, latestRelease } from "@/lib/releases";

/**
 * /download/windows, /download/mac-arm, enzovoort: stuurt door naar het
 * installatiebestand van de nieuwste versie. Is die er niet, dan terug naar
 * het downloadblok op de landingspagina.
 */
export async function GET(req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const { platform } = await ctx.params;
  const back = new URL("/?download=soon#download", req.url);
  if (!isPlatform(platform)) return NextResponse.redirect(back);

  const release = await latestRelease();
  const asset = release?.assets.find((a) => a.platform === platform);
  if (!asset) return NextResponse.redirect(back);

  const url = await assetUrl(asset.id);
  return url ? NextResponse.redirect(url) : NextResponse.redirect(back);
}
