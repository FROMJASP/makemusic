import { NextResponse } from "next/server";
import { isPlatform, latestRelease } from "@/lib/releases";

/**
 * /download/windows, /download/mac-arm, enzovoort: stuurt door naar het
 * installatiebestand van de nieuwste versie op GitHub. Is die er niet, dan
 * terug naar het downloadblok op de landingspagina.
 */
export async function GET(req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const { platform } = await ctx.params;
  const back = new URL("/?download=soon#download", req.url);
  if (!isPlatform(platform)) return NextResponse.redirect(back);
  const asset = (await latestRelease())?.assets.find((a) => a.platform === platform);
  return NextResponse.redirect(asset ? asset.url : back);
}
