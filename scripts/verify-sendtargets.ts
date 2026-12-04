// canSend en isAux snel (bugjacht 4-12-2026): ze rekenen nu één keer per vorm van de graaf in plaats
// van een volledige routing per vraag. Hier tegen de oude manier (een send achteraan de lijst proberen,
// routedSends), op willekeurige grafen met groepen, sidechains, sends, kringen en verdwenen doelen.
import { canSend, isAux, routedSends, sendTargetSet } from "../src/lib/sends";
import type { SongData, TrackSpec } from "../src/lib/song";

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)];

function oldCanSend(tracks: TrackSpec[], from: string, to: string): boolean {
  if (from === to || !tracks.some((t) => t.id === to) || !tracks.some((t) => t.id === from)) return false;
  const probe = tracks.map((t) => (t.id === from ? { ...t, sends: [...(t.sends ?? []), { id: "__probe", to }] } : t));
  return !!routedSends(probe).get(from)?.some((s) => s.id === "__probe");
}
function oldReceives(tracks: TrackSpec[], id: string): boolean {
  for (const list of routedSends(tracks).values()) if (list.some((s) => s.to === id)) return true;
  return false;
}

let fails = 0, checks = 0;
for (let round = 0; round < 300; round++) {
  const n = 2 + Math.floor(rnd() * 9);
  const ids = Array.from({ length: n }, (_, i) => `t${i}`);
  const tracks: TrackSpec[] = ids.map((id) => ({ id, name: id, channel: 0, ...(rnd() < 0.2 ? { kind: "group" as const } : {}) }) as TrackSpec);
  const groups = tracks.filter((t) => t.kind === "group").map((t) => t.id);
  for (const t of tracks) {
    if (t.kind !== "group" && groups.length && rnd() < 0.4) t.group = pick(groups);
    if (rnd() < 0.15) t.group = "weg";
    const ns = Math.floor(rnd() * 3);
    t.sends = Array.from({ length: ns }, (_, k) => ({ id: `${t.id}s${k}`, to: rnd() < 0.1 ? "weg" : pick(ids), ...(rnd() < 0.2 ? { off: true } : {}) }));
    if (rnd() < 0.25) t.inserts = [{ id: `${t.id}c`, type: "comp", params: {}, sidechain: { from: pick(ids) }, ...(rnd() < 0.2 ? { bypass: true } : {}) } as never];
  }
  const song = { tracks, regions: rnd() < 0.5 ? { [pick(ids)]: [{}] } : {} } as unknown as SongData;
  for (const a of [...ids, "weg"]) {
    for (const b of [...ids, "weg"]) {
      checks++;
      if (canSend(song, a, b) !== oldCanSend(tracks, a, b) || sendTargetSet(song, a).has(b) !== oldCanSend(tracks, a, b)) {
        fails++;
        if (fails < 5) console.log("FOUT canSend", round, a, b, JSON.stringify(tracks.map((t) => [t.id, t.kind, t.group, t.sends?.map((s) => s.to)])));
      }
    }
  }
  for (const t of tracks) {
    checks++;
    const own = t.kind && t.kind !== "audio" ? false : !((song.regions as Record<string, unknown[]>)[t.id]?.length);
    const expect = (t.kind ?? "audio") === "audio" && own && oldReceives(tracks, t.id);
    if (isAux(song, t) !== expect) {
      fails++;
      if (fails < 5) console.log("FOUT isAux", round, t.id);
    }
  }
  // Ter plekke veranderen (zelfde objecten): de uitkomst volgt.
  const t0 = tracks[0];
  t0.sends = [...(t0.sends ?? []), { id: "extra", to: ids[n - 1] }];
  checks++;
  if (canSend(song, ids[n - 1], ids[0]) !== oldCanSend(tracks, ids[n - 1], ids[0])) fails++;
}

// Snel: 150 sporen, elk spoor vraagt naar elk ander spoor (wat het scherm per render doet).
const big = Array.from({ length: 150 }, (_, i) => ({ id: `b${i}`, name: `b${i}`, channel: i, sends: i % 10 === 0 ? [{ id: `s${i}`, to: `b${(i + 7) % 150}` }] : [] }) as unknown as TrackSpec);
const bigSong = { tracks: big } as unknown as SongData;
const t = performance.now();
// Zoals het scherm: per strook één keer de doelen, en een paar keer isAux per spoor.
for (let r = 0; r < 3; r++) {
  for (const a of big) { const ok = sendTargetSet(bigSong, a.id); big.filter((b) => ok.has(b.id)); }
  for (let k = 0; k < 7; k++) for (const a of big) isAux(bigSong, a);
}
const ms = (performance.now() - t) / 3;
const fast = ms < 40;
console.log(fast ? "OK  " : "FOUT", `150 sporen, doelen per strook en isAux: ${ms.toFixed(1)} ms per render`);
if (!fast) fails++;

console.log(fails ? `\n${fails} van ${checks} FOUT` : `verify-sendtargets: ${checks} vergelijkingen gelijk aan de oude routing`);
process.exit(fails ? 1 : 0);
