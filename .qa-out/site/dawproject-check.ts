// Leest een .dawproject (uit de studio) en vergelijkt met de rondgang uit verify-dawproject.ts.
import { readFileSync } from "node:fs";
import { readDawproject } from "../../src/lib/dawproject";
const r = readDawproject(new Uint8Array(readFileSync(process.argv[2])));
const d = r.data;
const t = (n: string) => d.tracks!.find((x) => x.name === n)!;
const got = {
  tracks: r.report.tracks,
  group: [t("Gitaar").group === t("Band").id, t("Zang").group === t("Band").id],
  regions: Object.values(d.regions ?? {}).reduce((n, l) => n + l.length, 0),
  notes: Object.values(d.midiClips ?? {}).flatMap((l) => l.flatMap((c) => c.notes.map((x) => [x.pitch, x.start, x.length, x.vel]))),
  auto: Object.keys(t("Gitaar").automation ?? {}).length,
  takes: r.takes.map((x) => x.take.name).sort(),
  missing: r.report.missing,
  tempos: d.tempos,
};
const want = {
  tracks: ["Band", "Gitaar", "Zang", "Galm", "Keys"],
  group: [true, true],
  regions: 3,
  notes: [[60, 2, 1, 100], [64, 3.5, 0.5, 64]],
  auto: 4,
  takes: ["Gitaar 1", "Loop", "Zang 1"],
  missing: [],
  tempos: [{ bar: 4, bpm: 140, ramp: true }, { bar: 6, bpm: 100 }],
};
const a = JSON.stringify(got), e = JSON.stringify(want);
console.log(a === e ? "CHECK OK" : `CHECK FOUT\n verwacht ${e}\n gekregen ${a}`);
