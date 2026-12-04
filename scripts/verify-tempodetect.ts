// Tempo uit audio (docs/tempodetect.md): tempo, tellen, eerste maatstreep, de tempokaart en de warp-markers, tegen
// waarden die met de hand zijn uitgeschreven. npx tsx scripts/verify-tempodetect.ts
import { TimeMap } from "../src/lib/tempoMap";
import { adaptTempos, detectBeats, downbeatsFor, followMarkers, guessMeter, meterSpan } from "../src/lib/tempoDetect";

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

// 6. Maatsoort raden uit de accenten (sterkte per tel), alles met de hand.
{
  const acc = (n: number, every: number, at: number, hard = 1, soft = 0.5) => Array.from({ length: n }, (_, i) => (i % every === at ? hard : soft));
  // Om de drie hard vanaf tel 1 (index 1): verschil 1 - 0,5 = 0,5 bij 3; bij 4 heeft elke fase een derde accenten (0).
  check("raden: 3 uit 24 tellen", JSON.stringify(guessMeter(acc(24, 3, 1), 4)) === JSON.stringify({ perBar: 3, phase: 1 }), guessMeter(acc(24, 3, 1), 4));
  // Om de vier hard vanaf 0: bij 4 verschil 0,5, bij 2 (1 + 0,5) / 2 - 0,5 = 0,25, bij 6 0,75 - 0,6 = 0,15.
  check("raden: 4 terwijl het project 3 zegt", JSON.stringify(guessMeter(acc(24, 4, 0), 3)) === JSON.stringify({ perBar: 4, phase: 0 }), guessMeter(acc(24, 4, 0), 3));
  // Om de twee hard: 2 (verschil 0,5) wint van 4 (fase 0 alleen accenten: 1 - (6 + 12 * 0,5) / 18 = 0,33).
  check("raden: 2", guessMeter(acc(24, 2, 0), 4).perBar === 2, guessMeter(acc(24, 2, 0), 4));
  // Alles even hard: geen accent, dus de maatsoort van het project, fase 0.
  check("raden: geen accent, project", JSON.stringify(guessMeter(acc(24, 3, 0, 0.5), 4)) === JSON.stringify({ perBar: 4, phase: 0 }), guessMeter(acc(24, 3, 0, 0.5), 4));
  // Een klein accent (0,52 tegen 0,5: verschil 0,02, onder 5% van de gemiddelde sterkte 0,507): het project.
  check("raden: te zwak, project", guessMeter(acc(24, 3, 1, 0.52), 4).perBar === 4, guessMeter(acc(24, 3, 1, 0.52), 4));
  // Om de drie, maar het project zegt 6: 3 haalt 0,5, 6 haalt 1 - (4 * 1 + 16 * 0,5) / 20 = 0,4. 3 is meer dan 15%
  // beter dan 6, dus 3.
  check("raden: 3 boven 6 van het project", guessMeter(acc(24, 3, 1), 6).perBar === 3, guessMeter(acc(24, 3, 1), 6));
  // Te weinig tellen voor twee maten van 7 (13): 7 doet niet mee.
  check("raden: twee hele maten nodig", guessMeter(acc(13, 7, 0), 4).perBar !== 7, guessMeter(acc(13, 7, 0), 4));
}

// 7. Maatstrepen met een wisselende maatsoort: tellen 0 tot 11, tel 1 op index 1, eerst 4 tellen, dan 3.
check("maatstrepen: 4 dan 3", JSON.stringify(downbeatsFor([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 1, (k) => (k === 0 ? 4 : 3))) === JSON.stringify([1, 5, 8, 11]), downbeatsFor([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 1, (k) => (k === 0 ? 4 : 3)));

// 8. Uit de tempokaart: 120, 4/4 en vanaf maat 2 3/4. Tellen om de 0,5 s vanaf 0; maatstrepen op tel 0, 4, 8, 11, 14
// (0, 2, 4, 5,5 en 7 s): elke maat 120.
{
  const map = new TimeMap({ bpm: 120, meters: [{ bar: 2, num: 3, den: 4 }] });
  const beats = Array.from({ length: 16 }, (_, i) => i * 0.5);
  const downs = downbeatsFor(beats, 0, (k) => Math.round(map.quartersIn(k)));
  check("kaart: maatstrepen", JSON.stringify(downs) === JSON.stringify([0, 2, 4, 5.5, 7]), downs);
  const a = adaptTempos(map, downs)!;
  check("kaart: alles blijft 120", a.first === 0 && near(a.bpm, 120, 1e-9) && a.tempos.every((p) => near(p.bpm, 120, 1e-9)), a);
}

// 9. Een geraden maatsoort in de kaart: van maat 2 tot 5 3/4, daarna weer wat er stond.
{
  const sp = (meters: { bar: number; num: number; den: number }[], from: number, to: number, num: number, den: number) => meterSpan(new TimeMap({ bpm: 120, meters }), from, to, num, den);
  check("span: in 4/4", JSON.stringify(sp([], 2, 5, 3, 4)) === JSON.stringify([{ bar: 2, num: 3, den: 4 }, { bar: 5, num: 4, den: 4 }]), sp([], 2, 5, 3, 4));
  // Een 6/8 vanaf maat 3 zit erin: die gaat weg, na maat 5 geldt weer 6/8.
  check("span: over een wissel", JSON.stringify(sp([{ bar: 3, num: 6, den: 8 }], 2, 5, 3, 4)) === JSON.stringify([{ bar: 2, num: 3, den: 4 }, { bar: 5, num: 6, den: 8 }]), sp([{ bar: 3, num: 6, den: 8 }], 2, 5, 3, 4));
  // Vanaf maat 0, en een punt op maat 7 blijft staan.
  check("span: vanaf 0", JSON.stringify(sp([{ bar: 7, num: 5, den: 4 }], 0, 5, 3, 4)) === JSON.stringify([{ bar: 0, num: 3, den: 4 }, { bar: 5, num: 4, den: 4 }, { bar: 7, num: 5, den: 4 }]), sp([{ bar: 7, num: 5, den: 4 }], 0, 5, 3, 4));
  // Al 4/4: niets erbij.
  check("span: gelijk, geen punten", JSON.stringify(sp([], 2, 5, 4, 4)) === "[]", sp([], 2, 5, 4, 4));
  // Er staat al een punt op het eind: dat blijft.
  check("span: punt op het eind blijft", JSON.stringify(sp([{ bar: 5, num: 2, den: 4 }], 2, 5, 3, 4)) === JSON.stringify([{ bar: 2, num: 3, den: 4 }, { bar: 5, num: 2, den: 4 }]), sp([{ bar: 5, num: 2, den: 4 }], 2, 5, 3, 4));
}

console.log(failures ? `${failures} FOUT` : "Tempo uit audio: alle controles kloppen.");
process.exit(failures ? 1 : 0);
