// Akkoorden herkennen: het zware deel (FFT over het hele stuk, chromaParts) in een worker, het
// beslissen (Viterbi, parseChord) daarna hier; dat is licht. De worker is de tekst van chromaParts
// in een blob, net als de golfvorm-worker in comp.ts: geen apart bestand dat een build kan missen.
import { chromaParts, decode, type ChromaPart, type DetectOptions, type DetectSegment } from "./chordDetect";

const SOURCE = `const chromaParts = ${chromaParts.toString()};
onmessage = (e) => {
  try { postMessage({ parts: chromaParts(e.data.samples, e.data.sr, e.data.segs) }); }
  catch (err) { postMessage({ error: String(err && err.message || err) }); }
};`;

export function detectChordsInWorker(samples: Float32Array, sr: number, segs: DetectSegment[], opts?: DetectOptions): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([SOURCE], { type: "text/javascript" }));
    const w = new Worker(url);
    const end = () => {
      w.terminate();
      URL.revokeObjectURL(url);
    };
    w.onmessage = (e: MessageEvent<{ parts?: ChromaPart[]; error?: string }>) => {
      end();
      if (e.data.parts) resolve(decode(e.data.parts, segs.map((s) => s.key), opts));
      else reject(new Error(e.data.error ?? "worker"));
    };
    w.onerror = (e) => {
      end();
      reject(new Error(e.message || "worker"));
    };
    // Het geluid wordt overgedragen, niet gekopieerd.
    w.postMessage({ samples, sr, segs: segs.map(({ from, to }) => ({ from, to })) }, [samples.buffer]);
  });
}
