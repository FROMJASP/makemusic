// Tempo uit audio (docs/tempodetect.md): tempo, tellen, eerste maatstreep, de tempokaart en de warp-markers, tegen
// waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-tempodetect.ts
import { TimeMap } from "../src/lib/tempoMap";
import { adaptTempos, detectBeats, followMarkers } from "../src/lib/tempoDetect";

let failures = 0;
function check(name: string, ok: boolean, detail: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FOUT"} ${name}: ${JSON.stringify(detail)}`);
}
const near = (a: number, b: number, eps: number) => Math.abs(a - b) <= eps;

// 1. 100 tellen per minuut (0,6 s): 32 tellen vanaf 0,25 s. Tel 1 van de maat is de tweede aanslag (index 1, hardst),
// de rest half zo hard, achtsten ertussen zacht, en tel 10 ontbreekt.
{
  const t: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < 32; i++) {
    if (i !== 10) {
      t.push(0.25 + 0.6 * i);
      s.push(i % 4 === 1 ? 1 : 0.5);
    }
    if (i < 31) {
      t.push(0.25 + 0.6 * i + 0.3);
      s.push(0.25);
    }
  }
  const b = detectBeats({ t, s }, 0, 18.9)!;
  check("100: tempo", !!b && near(b.bpm, 100, 0.05), b?.bpm);
  check("100: 32 tellen", b?.beats.length === 32, b?.beats.length);
  // Elke tel precies op zijn aanslag (0,25 + 0,6 i); tel 10 zonder aanslag precies ertussen (6,25).
  const worst = Math.max(...(b?.beats ?? []).map((x, i) => Math.abs(x - (0.25 + 0.6 * i))));
  check("100: tellen binnen 0,1 ms, ook de ontbrekende", worst < 1e-4, worst);
  check("100: tel 1 is de tweede tel", b?.downbeat === 1, b?.downbeat);
  // Zes seconden stilte erachter: geen tellen in de stilte.
  const c = detectBeats({ t, s }, 0, 25)!;
  check("100: stilte erachter telt niet", c?.beats.length === 32 && near(c.beats[31], 18.85, 1e-9), c?.beats.length);
}

// 2. Versnellen: de afstand loopt in 40 tellen gelijkmatig van 0,65 naar 0,55 s. Tel 1 is de eerste.
{
  const t: number[] = [];
  const s: number[] = [];
  let x = 0.1;
  for (let i = 0; i < 40; i++) {
    t.push(x);
    s.push(i % 4 === 0 ? 1 : 0.6);
    x += 0.65 - (0.1 * i) / 39;
  }
  const b = detectBeats({ t, s }, 0, t[39] + 0.05)!;
  const worst = Math.max(...(b?.beats ?? []).map((y, i) => Math.abs(y - t[i])));
  check("versnellen: 40 tellen op hun aanslag", b?.beats.length === 40 && worst < 1e-9, { n: b?.beats.length, worst });
  // Gemiddeld tempo: 39 afstanden in (t39 - t0) seconden.
  check("versnellen: gemiddeld tempo", !!b && near(b.bpm, (60 * 39) / (t[39] - t[0]), 1e-6), b?.bpm);
  check("versnellen: tel 1 is de eerste", b?.downbeat === 0, b?.downbeat);
}

check("te weinig aanslagen", detectBeats({ t: [0, 0.5, 1], s: [1, 1, 1] }, 0, 2) === null, null);

// 3. De tempokaart. 120 in 4/4: een maat is 2 s. Maatstrepen op 3,1, 5,3 en 7,3 s. De eerste ligt op maat 1,55, dus
// maat 2; maat 1 (vanaf 2 s) moet op 3,1 s eindigen: 240 / 1,1 = 218,18. Maat 2: 240 / 2,2 = 109,09; maat 3: 240 / 2 =
// 120; vanaf maat 4 weer 120.
{
  const map = new TimeMap({ bpm: 120 });
  const a = adaptTempos(map, [3.1, 5.3, 7.3])!;
  check("kaart: eerste maatstreep op maat 2", a.first === 2, a.first);
  check("kaart: tempo op maat 0 blijft", a.bpm === 120, a.bpm);
  const want = [[1, 240 / 1.1], [2, 240 / 2.2], [3, 120], [4, 120]];
  check("kaart: wisselingen", a.tempos.length === 4 && a.tempos.every((p, i) => p.bar === want[i][0] && near(p.bpm, want[i][1], 1e-9)), a.tempos);
  const m = new TimeMap({ bpm: a.bpm, tempos: a.tempos });
  check("kaart: maat 2, 3 en 4 op de maatstrepen", near(m.sec(2), 3.1, 1e-9) && near(m.sec(3), 5.3, 1e-9) && near(m.sec(4), 7.3, 1e-9), [m.sec(2), m.sec(3), m.sec(4)]);
  check("kaart: maat 1 blijft op 2 s", near(m.sec(1), 2, 1e-9), m.sec(1));
}

// 4. Bestaande wisselingen: een punt binnen het stuk gaat weg, een punt erna (maat 10, 90) blijft. Maatstreep precies
// op maat 2 (4 s): maat 1 blijft zoals hij is.
{
  const map = new TimeMap({ bpm: 120, tempos: [{ bar: 2.5, bpm: 60 }, { bar: 10, bpm: 90 }] });
  // Maat 2 begint op 4 s; met 60 vanaf maat 2,5 is maat 2: 1 s + 2 s = 3 s lang. Maatstrepen 4 en 6.
  const a = adaptTempos(map, [4, 6])!;
  check("bestaand: alleen maat 2 op 120, dan het oude tempo op maat 3, maat 10 blijft", JSON.stringify(a.tempos) === JSON.stringify([{ bar: 2, bpm: 120 }, { bar: 3, bpm: 60 }, { bar: 10, bpm: 90 }]), a.tempos);
}

// 4b. Eerste maatstreep op maat 0 (0 s): het tempo van het project wordt 240 / 2,4 = 100, vanaf maat 2 weer 120.
{
  const a = adaptTempos(new TimeMap({ bpm: 120 }), [0, 2.4, 4.8])!;
  check("maat 0: tempo van het project", a.first === 0 && near(a.bpm, 100, 1e-9), [a.first, a.bpm]);
  check("maat 0: wisselingen", JSON.stringify(a.tempos) === JSON.stringify([{ bar: 1, bpm: 100 }, { bar: 2, bpm: 120 }]), a.tempos);
}

// 5. Warp-markers: tellen 1, 1,62 en 2,2 bij 100 tellen per minuut klinken op 1, 1,6 en 2,2.
{
  const m = followMarkers({ bpm: 100, beats: [1, 1.62, 2.2], downbeat: 0 });
  check("markers: gelijke afstand vanaf de eerste tel", m.length === 3 && m.every(([f, at], i) => f === [1, 1.62, 2.2][i] && near(at, [1, 1.6, 2.2][i], 1e-12)), m);
}

console.log(failures ? `${failures} FOUT` : "Tempo uit audio: alle controles kloppen.");
process.exit(failures ? 1 : 0);
