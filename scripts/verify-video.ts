// Het rekenwerk van het videospoor (docs/video.md): timecode (ook drop-frame), welk
// beeld op een plek staat, de mp4/mov-lezer en de piepjes. De verwachte waarden zijn
// met de hand uitgeschreven, niet overgenomen van wat de code geeft.

import { beepPcm, exactFps, frameAt, timecode, timecodeAt, type VideoRef } from "../src/lib/video";
import { parseMoov, roundFps } from "../src/lib/mp4info";

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(c ? "OK  " : "FOUT", m);
};
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} (verwacht ${JSON.stringify(b)})`);

// ---- timecode
eq(timecode(0, 25), "00:00:00:00", "begin");
eq(timecode(25 * 3600 + 25 * 61 + 7, 25), "01:01:01:07", "1 uur, 1 minuut, 1 seconde, 7 beelden op 25");
eq(timecode(-1, 25), "-00:00:00:01", "een beeld voor het begin");
eq(timecode(23, 24), "00:00:00:23", "laatste beeld van de eerste seconde op 24");
// 29.97 drop-frame: elke minuut vallen ;00 en ;01 weg, behalve elke tiende minuut.
eq(timecode(1799, 30, true), "00:00:59;29", "DF: laatste beeld van minuut 0");
eq(timecode(1800, 30, true), "00:01:00;02", "DF: eerste beeld van minuut 1 heet ;02");
eq(timecode(17982, 30, true), "00:10:00;00", "DF: minuut 10 begint weer op ;00");
eq(timecode(107892, 30, true), "01:00:00;00", "DF: precies een uur (107892 beelden)");

// ---- welk beeld
eq(frameAt({ start: 2, fps: 25 }, 2.04), 1, "0,04 s na het begin is beeld 1 op 25");
eq(frameAt({ start: 2, fps: 25 }, 2.0399), 0, "net daarvoor nog beeld 0");
eq(frameAt({ start: 2, fps: 25 }, 1.99), -1, "voor het begin: negatief");
const v: VideoRef = { id: "v", name: "v", mime: "video/quicktime", duration: 6, fps: exactFps(29.97), width: 320, height: 180, start: 0, tcFrames: 108300, tcFps: 30 };
eq(timecodeAt(v, 1.001), "01:00:11:00", "tmcd 01:00:10:00 plus 30 beelden (1,001 s op 29.97)");
// Een seconde voor het eerste beeld: floor(-29,97) = -30 beelden, 108300 - 30 = 108270 = 1 u 0 m 9 s.
eq(timecodeAt({ ...v, start: 1 }, 0), "01:00:09:00", "tmcd, een seconde voor het eerste beeld");
ok(exactFps(23.976) === 24000 / 1001 && exactFps(25) === 25, "23.976 wordt 24000/1001, 25 blijft 25");
ok(roundFps(29.97002997) === 30000 / 1001 && roundFps(25.0004) === 25 && roundFps(59.94006) === 60000 / 1001, "framerates uit een bestand afronden");

// ---- mp4/mov: een moov met de hand opgebouwd
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const tag = (t: string) => [...t].map((c) => c.charCodeAt(0));
const box = (t: string, ...body: number[][]) => {
  const b = body.flat();
  return [...u32(8 + b.length), ...tag(t), ...b];
};
const zeros = (n: number) => new Array(n).fill(0);
const mdhd = (ts: number, dur: number) => box("mdhd", zeros(4), zeros(8), u32(ts), u32(dur), zeros(4));
const hdlr = (h: string) => box("hdlr", zeros(4), zeros(4), tag(h), zeros(12), [0]);
// Beeld: 30000 per seconde, 250 beelden van 1001: 29.97 en 8,3417 s.
const vide = box(
  "trak",
  box("tkhd", zeros(76), u32(1920 * 65536), u32(1080 * 65536)),
  box("mdia", mdhd(30000, 250 * 1001), hdlr("vide"), box("minf", box("stbl", box("stts", zeros(4), u32(1), u32(250), u32(1001))))),
);
// Timecode: drop-frame (vlag 1), 30000/1001, 30 nominaal; de eerste sample staat op 5000.
const tmcdEntry = [...u32(34), ...tag("tmcd"), ...zeros(6), 0, 1, ...zeros(4), ...u32(1), ...u32(30000), ...u32(1001), 30, 0];
const tmcd = box(
  "trak",
  box("tkhd", zeros(84)),
  box("mdia", mdhd(30000, 1001), hdlr("tmcd"), box("minf", box("stbl", box("stsd", zeros(4), u32(1), tmcdEntry), box("stco", zeros(4), u32(1), u32(5000))))),
);
const moov = new Uint8Array(box("moov", box("mvhd", zeros(4), zeros(8), u32(1000), u32(8342)), vide, tmcd));
const info = parseMoov(moov, (at) => (at === 5000 ? 107892 : null));
ok(info.fps === 30000 / 1001, `fps uit stts: ${info.fps}`);
eq([info.width, info.height], [1920, 1080], "maat uit tkhd");
ok(Math.abs((info.duration ?? 0) - (250 * 1001) / 30000) < 1e-9, `lengte uit het beeldspoor: ${info.duration}`);
eq([info.tcFrames, info.tcFps, info.tcDrop], [107892, 30, true], "tmcd: eerste beeld, nominaal, drop-frame");

// ---- piepjes: drie tonen op 0, 1 en 2 s, daartussen stil
const sr = 48000;
const pcm = beepPcm(sr);
ok(pcm.length === 3 * sr, "drie seconden");
const peak = (a: number, b: number) => pcm.subarray(Math.round(a * sr), Math.round(b * sr)).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
ok(peak(0, 0.08) > 0.3 && peak(1, 1.08) > 0.3 && peak(2, 2.08) > 0.3, "een toon op 0, 1 en 2 s");
ok(peak(0.1, 0.99) === 0 && peak(1.1, 1.99) === 0 && peak(2.1, 3) === 0, "stil tussen de tonen en na de laatste");

if (fails) {
  console.log(`\n${fails} fout(en)`);
  process.exit(1);
}
console.log("\nvideo: alles klopt");
