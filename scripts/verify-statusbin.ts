// Controle van de binaire status (zware sessies stap 9): een buffer met de hand opgebouwd
// volgens de tabel in src-tauri/src/statusbin.rs (dezelfde waarden als de Rust-test
// `indeling_zoals_beschreven`), dan lezen met decodeStatus. Daarna een meting: hoe lang
// het lezen duurt bij 150 sporen, binair tegen JSON.
import { decodeStatus } from "../src/lib/statusBin";

let fails = 0;
const ok = (cond: boolean, name: string, extra = "") => {
  if (!cond) fails++;
  console.log(`${cond ? "OK  " : "FOUT"} ${name} ${extra}`);
};

function build(ni: number, nt: number, fill: (k: number) => number) {
  const buf = new ArrayBuffer(112 + 4 * (ni + 2 * nt + 2));
  const v = new DataView(buf);
  v.setUint8(0, 0x4f); v.setUint8(1, 0x4d); v.setUint8(2, 0x53); v.setUint8(3, 0x31); // "OMS1"
  v.setUint32(4, 1 | 4 | 16, true);
  v.setUint32(8, 128, true);
  v.setUint32(12, 12, true);
  v.setUint32(16, 3, true);
  v.setUint32(20, 384, true);
  v.setUint32(24, 6, true);
  v.setUint32(28, ni, true);
  v.setUint32(32, nt, true);
  v.setFloat64(40, 864_000_000, true);
  v.setFloat64(48, 0.25, true);
  v.setFloat64(56, 2, true);
  v.setFloat64(64, 3, true);
  v.setFloat64(72, 7, true);
  v.setFloat64(80, 134.5, true);
  v.setFloat64(88, 5.5, true);
  v.setFloat64(96, 0, true);
  v.setFloat64(104, 1, true);
  for (let k = 0; k < ni + 2 * nt + 2; k++) v.setFloat32(112 + 4 * k, fill(k), true);
  return buf;
}

const vals = [0.5, 0.25, 0.125, 1.5, 0, 0.75, 0.9, 0.8];
const st = decodeStatus(build(2, 2, (k) => vals[k]));
ok(!!st, "leesbaar");
if (st) {
  ok(st.playing && !st.recording && st.renderRt && !st.renderGroup, "vlaggen");
  ok(st.bufferFrames === 128 && st.renderBlock === 384 && st.renderWorkers === 6, "getallen");
  ok(st.position.bar === 12 && st.position.beat === 3 && st.position.fraction === 0.25, "plek");
  ok(st.frame === 864_000_000 && st.laps === 2 && st.dropouts === 3 && st.diskMisses === 7 && st.diskMb === 134.5 && st.renderLate === 1, "tellers");
  ok(st.outputLatencyMs === 5.5 && st.inputLatencyMs === null, "latentie (onbekend is null)");
  ok(JSON.stringify(st.peaks) === "[0.5,0.25]", "ingangen", JSON.stringify(st.peaks));
  ok(JSON.stringify(st.trackPeaks) === "[[0.125,1.5],[0,0.75]]", "sporen", JSON.stringify(st.trackPeaks));
  ok(Math.abs(st.masterPeaks[0] - 0.9) < 1e-6 && Math.abs(st.masterPeaks[1] - 0.8) < 1e-6, "master");
}
ok(decodeStatus(new ArrayBuffer(50)) === null, "te kort is null");
ok(decodeStatus(new ArrayBuffer(200)) === null, "zonder merkteken is null");
const short = build(2, 2, () => 0).slice(0, 130);
ok(decodeStatus(short) === null, "afgekapt is null");

// Meting: 128 ingangen en 150 sporen, zoals de meetlat.
const big = build(128, 150, (k) => (k % 97) / 97);
const asJson = JSON.stringify(decodeStatus(big));
const N = 20000;
let t = performance.now();
for (let i = 0; i < N; i++) decodeStatus(big);
const tb = ((performance.now() - t) / N) * 1000;
t = performance.now();
for (let i = 0; i < N; i++) JSON.parse(asJson);
const tj = ((performance.now() - t) / N) * 1000;
console.log(`128 ingangen, 150 sporen: binair ${big.byteLength} bytes, ${tb.toFixed(1)} µs lezen; JSON ${asJson.length} bytes, ${tj.toFixed(1)} µs parsen`);

if (fails) process.exit(1);
