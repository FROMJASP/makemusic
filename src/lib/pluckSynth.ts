// Een aangeslagen snaar, uitgerekend in JavaScript in plaats van met een
// DelayNode-lus. Die lus kan in Web Audio nooit korter zijn dan 128 monsters,
// dus alles boven ongeveer 375 Hz klonk te laag. Hier rekenen we de lus zelf,
// met een allpass-filter voor het stukje vertraging tussen twee monsters in, en
// dan klopt de toonhoogte tot op een fractie van een cent.
//
// Karplus-Strong: een ruisstoot in een vertraging die zichzelf middelt. De
// lusvertraging is precies één periode: N monsters in de ring, een half monster
// door het middelen en de rest door het allpass-filter.

const cache = new Map<string, Float32Array>();

export function renderPluck(freq: number, sampleRate: number, seconds?: number): Float32Array {
  const ring = freq > 0 ? sampleRate / freq : 0;
  const decay = seconds ?? Math.max(1.2, Math.min(4, 4 - freq / 200));
  const keyName = `${sampleRate}:${freq.toFixed(4)}:${decay}`;
  const hit = cache.get(keyName);
  if (hit) return hit;

  const p = ring - 0.5;
  let n = Math.floor(p);
  let frac = p - n;
  // Een allpass met een heel kleine fractie is bijna instabiel; schuif een monster op.
  if (frac < 0.1) {
    n -= 1;
    frac += 1;
  }
  const c = allpassFor(frac, (2 * Math.PI * freq) / sampleRate);

  // Verlies per rondgang zodat de snaar na `decay` seconden 60 dB zachter is.
  const g = Math.pow(0.001, 1 / (freq * decay));

  const len = Math.floor(sampleRate * decay);
  const out = new Float32Array(len);
  const line = new Float32Array(n);
  // Ruisstoot, iets gladgestreken zodat hij minder schel begint. Vaste ruis
  // (zelfde zaadje), zodat dezelfde noot altijd hetzelfde klinkt en gemeten wordt.
  let prev = 0;
  let seed = 22222;
  for (let i = 0; i < n; i++) {
    seed = (seed * 16807) % 2147483647;
    const r = (seed / 2147483647) * 2 - 1;
    prev = 0.6 * r + 0.4 * prev;
    line[i] = prev;
  }

  let idx = 0;
  let last = 0;
  let apIn = 0;
  let apOut = 0;
  for (let i = 0; i < len; i++) {
    const y = line[idx];
    out[i] = y;
    const avg = 0.5 * (y + last) * g;
    last = y;
    const ap = c * avg + apIn - c * apOut;
    apIn = avg;
    apOut = ap;
    line[idx] = ap;
    idx = idx + 1 === n ? 0 : idx + 1;
  }

  // Op dezelfde sterkte brengen, wat de toon ook is.
  let peak = 0;
  for (let i = 0; i < Math.min(len, sampleRate * 0.2); i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < len; i++) out[i] /= peak;

  cache.set(keyName, out);
  return out;
}

/**
 * De coëfficiënt van het allpass-filter zodat het bij de grondtoon precies
 * `delay` monsters vertraagt. De gangbare formule (1 - d) / (1 + d) klopt alleen
 * voor lage tonen; hoog op de hals zat de toon er dan ruim een cent naast.
 * Hier zoeken we hem op: de fasevertraging daalt netjes als c stijgt.
 */
function allpassFor(delay: number, omega: number): number {
  const phaseDelay = (c: number) => {
    const num = Math.atan2(-Math.sin(omega), c + Math.cos(omega));
    const den = Math.atan2(-c * Math.sin(omega), 1 + c * Math.cos(omega));
    return -(num - den) / omega;
  };
  let lo = -0.999;
  let hi = 0.999;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (phaseDelay(mid) > delay) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

