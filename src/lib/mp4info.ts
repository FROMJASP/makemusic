// Wat een mp4 of mov over zijn beeld zegt, zonder het te decoderen: framerate,
// maat, lengte en de timecode van het eerste beeld (een tmcd-spoor, zoals camera's
// en montageprogramma's die schrijven). Beide formaten zijn dozen in dozen
// (ISO BMFF / QuickTime); alleen `moov` wordt gelezen, ook als die achteraan staat.
// Pure functies op bytes, zodat verify:theory ze kan narekenen.

export interface Mp4Info {
  /** Beelden per seconde, zoals het videospoor ze heeft (29.97 is 30000/1001). */
  fps: number | null;
  width: number | null;
  height: number | null;
  /** Seconden, uit het videospoor (anders de film). */
  duration: number | null;
  /** Timecode van het eerste beeld: aantal beelden op `tcFps` (null zonder tmcd). */
  tcFrames: number | null;
  /** De nominale framerate van de timecode (24, 25, 30...). */
  tcFps: number | null;
  /** Drop-frame-timecode (29.97 DF). */
  tcDrop: boolean;
}

type Box = { type: string; start: number; end: number; body: number };

const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf"]);

function u32(b: Uint8Array, o: number) {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}
function u64(b: Uint8Array, o: number) {
  return u32(b, o) * 2 ** 32 + u32(b, o + 4);
}
function str(b: Uint8Array, o: number) {
  return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
}

/** De dozen tussen `from` en `to`. */
export function boxes(b: Uint8Array, from = 0, to = b.length): Box[] {
  const out: Box[] = [];
  let o = from;
  while (o + 8 <= to) {
    let size = u32(b, o);
    const type = str(b, o + 4);
    let body = o + 8;
    if (size === 1) {
      if (o + 16 > to) break;
      size = u64(b, o + 8);
      body = o + 16;
    } else if (size === 0) size = to - o;
    if (size < 8) break;
    const end = Math.min(to, o + size);
    out.push({ type, start: o, end, body });
    o += size;
  }
  return out;
}

function child(b: Uint8Array, box: Box, type: string): Box | undefined {
  return boxes(b, box.body, box.end).find((x) => x.type === type);
}
function path(b: Uint8Array, box: Box | undefined, ...types: string[]): Box | undefined {
  let cur = box;
  for (const t of types) {
    if (!cur) return undefined;
    cur = CONTAINERS.has(cur.type) ? child(b, cur, t) : undefined;
  }
  return cur;
}

/**
 * Lees de informatie uit een `moov`-doos (de bytes van alleen die doos). `media`
 * geeft voor tmcd de bytes op een plek in het bestand (de eerste sample); zonder
 * die functie blijft de timecode onbekend.
 */
export function parseMoov(moov: Uint8Array, media?: (offset: number) => number | null): Mp4Info {
  const info: Mp4Info = { fps: null, width: null, height: null, duration: null, tcFrames: null, tcFps: null, tcDrop: false };
  const root = boxes(moov)[0];
  if (!root || root.type !== "moov") return info;
  const mvhd = child(moov, root, "mvhd");
  if (mvhd) {
    const v = moov[mvhd.body];
    const ts = v === 1 ? u32(moov, mvhd.body + 20) : u32(moov, mvhd.body + 12);
    const dur = v === 1 ? u64(moov, mvhd.body + 24) : u32(moov, mvhd.body + 16);
    if (ts) info.duration = dur / ts;
  }
  for (const trak of boxes(moov, root.body, root.end).filter((x) => x.type === "trak")) {
    const hdlr = path(moov, trak, "mdia", "hdlr");
    const handler = hdlr ? str(moov, hdlr.body + 8) : "";
    const mdhd = path(moov, trak, "mdia", "mdhd");
    if (!mdhd) continue;
    const v = moov[mdhd.body];
    const ts = v === 1 ? u32(moov, mdhd.body + 20) : u32(moov, mdhd.body + 12);
    const dur = v === 1 ? u64(moov, mdhd.body + 24) : u32(moov, mdhd.body + 16);
    const stbl = path(moov, trak, "mdia", "minf", "stbl");
    if (handler === "vide" && info.fps === null) {
      const stts = stbl && child(moov, stbl, "stts");
      if (stts && ts) {
        const n = u32(moov, stts.body + 4);
        let count = 0;
        let total = 0;
        for (let i = 0; i < n; i++) {
          const o = stts.body + 8 + i * 8;
          if (o + 8 > stts.end) break;
          count += u32(moov, o);
          total += u32(moov, o) * u32(moov, o + 4);
        }
        if (count && total) info.fps = roundFps((ts * count) / total);
        if (total) info.duration = total / ts;
      } else if (ts && dur) info.duration = dur / ts;
      const tkhd = child(moov, trak, "tkhd");
      if (tkhd) {
        // Breedte en hoogte staan als 16.16 in de laatste acht bytes.
        info.width = Math.round(u32(moov, tkhd.end - 8) / 65536) || null;
        info.height = Math.round(u32(moov, tkhd.end - 4) / 65536) || null;
      }
    }
    if (handler === "tmcd" && stbl && info.tcFrames === null) {
      const stsd = child(moov, stbl, "stsd");
      // stsd: versie/vlaggen (4), aantal (4), dan de eerste ingang: maat (4), "tmcd" (4),
      // 6 gereserveerd, dataref (2), gereserveerd (4), vlaggen (4), tijdschaal (4),
      // beeldduur (4), beelden per seconde (1).
      if (stsd && str(moov, stsd.body + 12) === "tmcd") {
        const e = stsd.body + 8;
        const flags = u32(moov, e + 20);
        const tScale = u32(moov, e + 24);
        const fDur = u32(moov, e + 28);
        const nominal = moov[e + 32] || (fDur ? Math.round(tScale / fDur) : 0);
        info.tcFps = nominal || null;
        info.tcDrop = (flags & 1) === 1;
        const stco = child(moov, stbl, "stco");
        const co64 = child(moov, stbl, "co64");
        const at = stco && u32(moov, stco.body + 4) ? u32(moov, stco.body + 8) : co64 && u32(moov, co64.body + 4) ? u64(moov, co64.body + 8) : null;
        if (at !== null && media) info.tcFrames = media(at);
      }
    }
  }
  return info;
}

/** 29.97002997 wordt 30000/1001 precies; hele getallen blijven heel. */
export function roundFps(f: number): number {
  for (const n of [24, 30, 60, 120]) if (Math.abs(f - (n * 1000) / 1001) < 0.005) return (n * 1000) / 1001;
  const r = Math.round(f * 1000) / 1000;
  return Math.abs(r - Math.round(r)) < 0.002 ? Math.round(r) : r;
}

/** Een mp4 of mov als Blob: zoek `moov` (ook achteraan) en lees hem. */
export async function readMp4Info(file: Blob): Promise<Mp4Info | null> {
  const read = async (a: number, b: number) => new Uint8Array(await file.slice(a, b).arrayBuffer());
  let o = 0;
  for (let guard = 0; guard < 64 && o + 8 <= file.size; guard++) {
    const h = await read(o, o + 16);
    let size = u32(h, 0);
    const type = str(h, 4);
    if (size === 1) size = u64(h, 8);
    else if (size === 0) size = file.size - o;
    if (size < 8) return null;
    if (type === "moov") {
      if (size > 256 * 1024 * 1024) return null;
      const moov = await read(o, o + size);
      // De eerste sample van een tmcd-spoor: vier bytes, het beeldnummer.
      const tcAt = (() => {
        let found: number | null = null;
        parseMoov(moov, (at) => ((found = at), null));
        return found as number | null;
      })();
      let tc: number | null = null;
      if (tcAt !== null && tcAt + 4 <= file.size) tc = u32(await read(tcAt, tcAt + 4), 0);
      return parseMoov(moov, () => tc);
    }
    o += size;
  }
  return null;
}
