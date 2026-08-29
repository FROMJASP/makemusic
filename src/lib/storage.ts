// Waar opnames op schijf staan. Lokaal is dat een map in het project; op een
// server zet je MAKEMUSIC_DATA op een volume, anders is je opname weg bij de
// volgende uitrol.

import { mkdir } from "node:fs/promises";
import path from "node:path";

export function dataDir(): string {
  return process.env.MAKEMUSIC_DATA ?? path.join(process.cwd(), ".data");
}

export function takesDir(): string {
  return path.join(dataDir(), "takes");
}

export async function ensureTakesDir(): Promise<string> {
  const dir = takesDir();
  await mkdir(dir, { recursive: true });
  return dir;
}
