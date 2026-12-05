// Export-presets (docs/export.md): de instellingen van één doel (formaat, samplerate, bitdiepte, naam, luidheid) plus
// waar het heen gaat, om snel terug te zetten. Ingebouwd en eigen; eigen staan bij de effectpresets (presets.ts, in
// `PresetSync.exports`), per computer en met een account in `users.prefs.presets`. Zonder React of localStorage: de
// server gebruikt dezelfde regels (presetClean.ts). Nagerekend in scripts/verify-export.ts.

import { cleanExport, defaultTarget, TARGETS, type ExportSettings, type ExportTarget, type TargetSettings } from "./exportPlan";

export const MAX_EXPORT_PRESETS = 100;

export interface ExportPreset {
  id: string;
  name: string;
  target: ExportTarget;
  settings: TargetSettings;
  /** Waarheen; zonder blijft de map zoals hij staat. */
  folder?: "bounces" | "folder" | "download";
  folderPath?: string | null;
  stamp?: boolean;
  builtIn?: boolean;
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** Een doel met alleen de waarden die afwijken van zijn standaard. */
const built = (id: string, name: string, target: ExportTarget, patch: Partial<TargetSettings>): ExportPreset => ({
  id,
  name,
  target,
  settings: { ...defaultTarget(target), ...patch },
  builtIn: true,
});

export const BUILT_IN_EXPORT_PRESETS: ExportPreset[] = [
  built("x-streaming", "Streaming (-14 LUFS)", "master", { format: "wav", bits: 24, rate: 44100, loudness: { lufs: -14, ceiling: -1 } }),
  built("x-podcast", "Podcast (-16 LUFS mono)", "master", { format: "wav", bits: 16, rate: 44100, mono: true, loudness: { lufs: -16, ceiling: -1 } }),
  built("x-premaster", "Mastering premaster", "premaster", { format: "wav", bits: 32, rate: 0, headroom: -6, bypassLimiter: true }),
  built("x-stems", "Stems for mixer", "stems", { format: "wav", bits: 24, rate: 0, dry: true, withMix: true, zip: false, stemsBy: "tracks" }),
  built("x-demo", "Demo MP3", "mix", { format: "mp3", kbps: 320, rate: 44100, normalize: { kind: "lufs", lufs: -14, ceiling: -1 } }),
];

/** De instellingen van een doel, schoongemaakt met dezelfde regels als het project (cleanExport). */
function cleanSettings(target: ExportTarget, x: unknown): TargetSettings {
  return cleanExport({ per: { [target]: obj(x) ? x : {} } as unknown as ExportSettings["per"] }).per[target];
}

export function cleanExportPresets(x: unknown): ExportPreset[] {
  if (!Array.isArray(x)) return [];
  const out: ExportPreset[] = [];
  for (const p of x.slice(0, MAX_EXPORT_PRESETS)) {
    if (!obj(p) || typeof p.id !== "string" || typeof p.name !== "string") continue;
    const target = p.target as ExportTarget;
    if (!TARGETS.includes(target)) continue;
    const name = p.name.trim().slice(0, 60);
    if (!name) continue;
    out.push({
      id: p.id.slice(0, 40),
      name,
      target,
      settings: cleanSettings(target, p.settings),
      ...(p.folder === "bounces" || p.folder === "folder" || p.folder === "download" ? { folder: p.folder } : {}),
      ...(p.folder === "folder" && typeof p.folderPath === "string" ? { folderPath: p.folderPath.slice(0, 1000) } : {}),
      ...(typeof p.stamp === "boolean" ? { stamp: p.stamp } : {}),
    });
  }
  return out;
}

/** Wat er nu staat als preset (het gekozen doel). */
export function presetFrom(s: ExportSettings, id: string, name: string): ExportPreset {
  return {
    id,
    name: name.trim().slice(0, 60),
    target: s.target,
    settings: structuredClone(s.per[s.target]),
    folder: s.folder,
    ...(s.folder === "folder" ? { folderPath: s.folderPath } : {}),
    stamp: s.stamp,
  };
}

/** Een preset terugzetten: kiest zijn doel en zet diens instellingen; map en tijdstempel als de preset ze heeft. */
export function applyExportPreset(s: ExportSettings, p: ExportPreset): ExportSettings {
  const next: ExportSettings = { ...s, target: p.target, per: { ...s.per, [p.target]: structuredClone(p.settings) } };
  if (p.folder) {
    next.folder = p.folder;
    if (p.folder === "folder" && p.folderPath) next.folderPath = p.folderPath;
  }
  if (typeof p.stamp === "boolean") next.stamp = p.stamp;
  return next;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** De eerste preset die precies het gekozen doel nu is (de map telt alleen als de preset hem zet), of null. */
export function matchExportPreset(s: ExportSettings, list: ExportPreset[]): ExportPreset | null {
  return (
    list.find(
      (p) =>
        p.target === s.target &&
        sameJson(cleanSettings(p.target, p.settings), cleanSettings(s.target, s.per[s.target])) &&
        (!p.folder || p.folder === s.folder) &&
        (typeof p.stamp !== "boolean" || p.stamp === s.stamp),
    ) ?? null
  );
}
