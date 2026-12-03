// Luidheid (src/lib/loudness.ts) nagerekend met wat vaststaat: de coëfficiënten van de
// K-weging op 48 kHz uit ITU-R BS.1770 (met de hand overgetypt uit de norm) en de
// testsignalen van EBU Tech 3341 (zelf uitgeschreven: sinus van 1 kHz, stereo, met de
// verwachte uitkomst uit de tabel). De motor heeft dezelfde tests in engine/src/loudness.rs.
//
// tsx scripts/verify-loudness.ts

import { kWeighting, measureLoudness, normalizeGain } from "../src/lib/loudness";

let failures = 0;
function near(name: string, got: number | null, want: number, tol: number) {
  if (got == null || !(Math.abs(got - want) <= tol)) {
    failures++;
    console.log(`FOUT  ${name}\n      verwacht: ${want} ± ${tol}\n      gekregen: ${got}`);
  }
}

const SR = 48000;

// --- K-weging op 48 kHz (BS.1770-4, tabel 1 en 2) --------------------------
{
  const [s, h] = kWeighting(SR);
  near("K-weging hoogschap b0", s.b0, 1.53512485958697, 1e-9);
  near("K-weging hoogschap b1", s.b1, -2.69169618940638, 1e-9);
  near("K-weging hoogschap b2", s.b2, 1.19839281085285, 1e-9);
  near("K-weging hoogschap a1", s.a1, -1.69065929318241, 1e-9);
  near("K-weging hoogschap a2", s.a2, 0.73248077421585, 1e-9);
  near("K-weging hoogdoorlaat a1", h.a1, -1.99004745483398, 1e-9);
  near("K-weging hoogdoorlaat a2", h.a2, 0.99007225036621, 1e-9);
}

/** Stukken sinus (1 kHz, stereo gelijk): [topwaarde in dBFS, seconden]. */
function tone(parts: [number, number][], f = 1000, phase = 0, glide = false): Float32Array[] {
  const n = parts.reduce((a, [, s]) => a + Math.round(s * SR), 0);
  const x = new Float32Array(n);
  let at = 0;
  for (const [db, s] of parts) {
    const a = Math.pow(10, db / 20);
    const m = Math.round(s * SR);
    for (let i = 0; i < m; i++, at++) {
      const fade = glide ? Math.min(1, at / (0.02 * SR)) : 1;
      x[at] = a * fade * Math.sin((2 * Math.PI * f * at) / SR + phase);
    }
  }
  return [x, x];
}

// --- EBU Tech 3341, tabel 1 ---------------------------------------------------
near("Tech 3341 test 1 (-23 dBFS, 20 s)", measureLoudness(tone([[-23, 20]]), SR).integrated, -23, 0.1);
near("Tech 3341 test 2 (-33 dBFS, 20 s)", measureLoudness(tone([[-33, 20]]), SR).integrated, -33, 0.1);
near("Tech 3341 test 3 (-36/-23/-36)", measureLoudness(tone([[-36, 10], [-23, 60], [-36, 10]]), SR).integrated, -23, 0.1);
near("Tech 3341 test 4 (-72/-36/-23/-36/-72)", measureLoudness(tone([[-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10]]), SR).integrated, -23, 0.1);
near("Tech 3341 test 5 (-26/-20/-26)", measureLoudness(tone([[-26, 20], [-20, 20.1], [-26, 20]]), SR).integrated, -23, 0.1);
// Test 9: 1,34 s op -20 en 1,66 s op -30, vijf keer: elk venster van 3 s is -23.
{
  const parts: [number, number][] = [];
  for (let i = 0; i < 5; i++) parts.push([-20, 1.34], [-30, 1.66]);
  near("Tech 3341 test 9 (short-term)", measureLoudness(tone(parts), SR).shortMax, -23, 0.1);
}
// Momentary: een stoot van 0,4 s op -23 tussen stilte.
near("momentary van een stoot", measureLoudness(tone([[-200, 1], [-23, 0.4], [-200, 1]]), SR).momentaryMax, -23, 0.1);

// --- True peak (zoals Tech 3341 test 15 tot 18) -------------------------------
// Een sinus van -6 dBFS waarvan de monsters de top missen: true peak -6 dBTP (+0,2 / -0,4).
for (const [f, ph] of [[SR / 4, Math.PI / 4], [SR / 6, Math.PI / 3], [SR / 8, (3 * Math.PI) / 8], [SR / 4, 0]]) {
  const tp = measureLoudness(tone([[-6, 1]], f, ph, true), SR).truePeak;
  near(`true peak ${f} Hz`, tp, -6.1, 0.3);
}

// --- Normaliseren ------------------------------------------------------------
{
  const g = normalizeGain({ integrated: -20, shortMax: null, momentaryMax: null, truePeak: -3 }, { lufs: -16, ceiling: -1 });
  // +4 dB zou de piek op +1 zetten: hooguit +2.
  near("normaliseren: begrensd door het plafond", g?.db ?? null, 2, 1e-9);
  if (!g?.limited) {
    failures++;
    console.log("FOUT  normaliseren: begrensd moet gemeld worden");
  }
  near("normaliseren: gewoon", normalizeGain({ integrated: -20, shortMax: null, momentaryMax: null, truePeak: -10 }, { lufs: -23, ceiling: -1 })?.db ?? null, -3, 1e-9);
}

if (failures > 0) {
  console.log(`\n${failures} luidheidscontrole(s) mislukt.`);
  process.exit(1);
}
console.log("Alle luidheidscontroles kloppen.");
