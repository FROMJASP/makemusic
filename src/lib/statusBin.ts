// De status van de motor als vaste binaire indeling (zware sessies stap 9). De indeling
// staat in src-tauri/src/statusbin.rs; verander je daar iets, dan ook hier (en in de
// controle in scripts/verify-statusbin.ts).

import type { EngineStatus } from "./engine";

export const STATUS_MAGIC = 0x31534d4f; // "OMS1" als little-endian u32
export const STATUS_HEADER = 112;

/** Wat de binaire status meer heeft dan de oude JSON-typen kennen. */
export type BinStatus = EngineStatus & {
  renderBlock: number;
  renderRt: boolean;
  renderLate: number;
  renderWorkers: number;
  renderGroup: boolean;
};

/** Leest een binaire status; null als het geen status van deze indeling is. */
export function decodeStatus(buf: ArrayBuffer): BinStatus | null {
  if (buf.byteLength < STATUS_HEADER) return null;
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== STATUS_MAGIC) return null;
  const flags = v.getUint32(4, true);
  const ni = v.getUint32(28, true);
  const nt = v.getUint32(32, true);
  if (buf.byteLength < STATUS_HEADER + 4 * (ni + 2 * nt + 2)) return null;
  const f32 = (i: number) => v.getFloat32(STATUS_HEADER + 4 * i, true);
  const peaks = new Array<number>(ni);
  for (let i = 0; i < ni; i++) peaks[i] = f32(i);
  const trackPeaks = new Array<[number, number]>(nt);
  for (let i = 0; i < nt; i++) trackPeaks[i] = [f32(ni + 2 * i), f32(ni + 2 * i + 1)];
  const m = ni + 2 * nt;
  return {
    playing: (flags & 1) !== 0,
    recording: (flags & 2) !== 0,
    renderRt: (flags & 4) !== 0,
    renderGroup: (flags & 8) !== 0,
    bufferFrames: v.getUint32(8, true),
    position: { bar: v.getUint32(12, true), beat: v.getUint32(16, true), fraction: v.getFloat64(48, true) },
    renderBlock: v.getUint32(20, true),
    renderWorkers: v.getUint32(24, true),
    frame: v.getFloat64(40, true),
    laps: v.getFloat64(56, true),
    dropouts: v.getFloat64(64, true),
    diskMisses: v.getFloat64(72, true),
    diskMb: v.getFloat64(80, true),
    outputLatencyMs: flags & 16 ? v.getFloat64(88, true) : null,
    inputLatencyMs: flags & 32 ? v.getFloat64(96, true) : null,
    renderLate: v.getFloat64(104, true),
    peaks,
    trackPeaks,
    masterPeaks: [f32(m), f32(m + 1)],
  };
}

/** Of de app het binaire commando kent; na één weigering niet meer proberen. */
let binary: boolean | null = null;

/**
 * De status van de motor: binair als de app dat kent, anders zoals vroeger als JSON
 * (apps van voor stap 9, en de studio van de server in een oude app).
 */
export async function readStatus(json: () => Promise<EngineStatus>): Promise<EngineStatus> {
  if (binary !== false) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const raw = await invoke<unknown>("engine_status_bin");
      const st = raw instanceof ArrayBuffer ? decodeStatus(raw) : null;
      if (st) {
        binary = true;
        return st;
      }
      binary = false;
    } catch (e) {
      // Een onbekend commando: oude app. Een andere fout (motor staat uit) geldt ook voor JSON.
      if (binary === null && /not found|unknown/i.test(String(e))) binary = false;
      else throw e;
    }
  }
  return json();
}
