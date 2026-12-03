// Het protocol tussen de app en telefoon of tablet (docs/remote.md). De app is de
// baas: hij stuurt de stand (`state`, `tx`, `cmds`) en 25 keer per seconde een binair
// meterframe; het apparaat stuurt handelingen terug (`action`, `locate`).

import type { MixAction, RemoteItem, RemoteStrip } from "./mixLink";

export type { MixAction, RemoteStrip };

export interface RemoteMarker {
  name: string;
  bar: number;
  color?: string;
}

/** Van de app naar het apparaat. */
export type HostMsg =
  | { t: "ok"; id: string; name: string }
  | { t: "state"; v: 1; song: string; title: string; strips: RemoteStrip[]; markers: RemoteMarker[]; tempo: number; sig: [number, number] }
  | { t: "tx"; playing: boolean; recording: boolean; loop: boolean; click: boolean; countIn: boolean; rec?: { from: number; tracks: string[] } }
  | { t: "cmds"; list: { id: string; label: string; group: string }[] }
  | { t: "none" }
  | { t: "menu"; req: number; items: RemoteItem[] };

/** Van het apparaat naar de app. */
export type DeviceMsg =
  | { t: "auth"; token: string }
  | { t: "ping" }
  | { t: "hello" }
  | { t: "action"; a: MixAction }
  | { t: "locate"; bar: number };

export interface Meters {
  playing: boolean;
  recording: boolean;
  /** Plek in maten en in seconden. */
  bar: number;
  sec: number;
  /** Per strook (volgorde van `state.strips`) links en rechts, als byte (0 stil, 1..255 = -60..+6 dB). */
  levels: Uint8Array;
}

const HEAD = 12;

/** Een lineaire uitslag als meterbyte. */
export function meterByte(peak: number): number {
  if (!(peak > 0)) return 0;
  const db = 20 * Math.log10(peak);
  if (db < -60) return 0;
  return Math.max(1, Math.min(255, Math.round(((db + 60) / 66) * 254) + 1));
}

/** Terug naar dB (stil: -Infinity). */
export function byteDb(b: number): number {
  return b === 0 ? -Infinity : ((b - 1) / 254) * 66 - 60;
}

export function packMeters(m: { playing: boolean; recording: boolean; bar: number; sec: number }, strips: number[][]): Uint8Array {
  const out = new Uint8Array(HEAD + strips.length * 2);
  const dv = new DataView(out.buffer);
  out[0] = 1;
  out[1] = (m.playing ? 1 : 0) | (m.recording ? 2 : 0);
  dv.setUint16(2, strips.length, true);
  dv.setFloat32(4, m.bar, true);
  dv.setFloat32(8, m.sec, true);
  strips.forEach((ch, i) => {
    const l = meterByte(ch[0] ?? 0);
    out[HEAD + i * 2] = l;
    out[HEAD + i * 2 + 1] = ch.length > 1 ? meterByte(ch[1]) : l;
  });
  return out;
}

export function readMeters(buf: ArrayBuffer): Meters | null {
  if (buf.byteLength < HEAD) return null;
  const dv = new DataView(buf);
  if (dv.getUint8(0) !== 1) return null;
  const n = dv.getUint16(2, true);
  if (buf.byteLength < HEAD + n * 2) return null;
  const f = dv.getUint8(1);
  return { playing: !!(f & 1), recording: !!(f & 2), bar: dv.getFloat32(4, true), sec: dv.getFloat32(8, true), levels: new Uint8Array(buf, HEAD, n * 2) };
}
