// Welke versie van makemusic deze server draait. Een geopend venster vraagt
// dit af en toe op; is het anders dan waarmee het venster begon, dan staat er
// een nieuwe versie klaar (src/components/NewVersion.tsx).

import { readFileSync } from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

let cached: string | null = null;
function buildId(): string {
  if (cached) return cached;
  try {
    cached = readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    // De dev-server heeft geen vaste build; daar verandert de versie nooit.
    cached = "dev";
  }
  return cached;
}

export function GET() {
  return Response.json({ version: buildId() }, { headers: { "Cache-Control": "no-store" } });
}
