// Een WAV-bestand schrijven: PCM, 16 of 24 bit, zonder browser, zodat het na te
// rekenen is. Bij 16 bit komt er standaard een beetje ruis bij (TPDF-dither),
// zoals elke DAW doet, anders hoor je in stille stukken de afronding.

export interface PcmSource {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(ch: number): Float32Array;
}

export function encodeWav(src: PcmSource, bits: 16 | 24, dither = bits === 16, random: () => number = Math.random): Uint8Array {
  const ch = src.numberOfChannels;
  const bytes = bits / 8;
  const dataLen = src.length * ch * bytes;
  const out = new Uint8Array(44 + dataLen);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + dataLen, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, ch, true);
  v.setUint32(24, src.sampleRate, true);
  v.setUint32(28, src.sampleRate * ch * bytes, true);
  v.setUint16(32, ch * bytes, true);
  v.setUint16(34, bits, true);
  text(36, "data");
  v.setUint32(40, dataLen, true);

  const chans = Array.from({ length: ch }, (_, c) => src.getChannelData(c));
  const max = bits === 16 ? 32767 : 8388607;
  const min = -max - 1;
  let at = 44;
  for (let i = 0; i < src.length; i++) {
    for (let c = 0; c < ch; c++) {
      let x = chans[c][i] * (chans[c][i] < 0 ? max + 1 : max);
      if (dither) x += random() - random();
      const n = Math.max(min, Math.min(max, Math.round(x)));
      if (bits === 16) v.setInt16(at, n, true);
      else {
        v.setUint8(at, n & 0xff);
        v.setUint8(at + 1, (n >> 8) & 0xff);
        v.setUint8(at + 2, (n >> 16) & 0xff);
      }
      at += bytes;
    }
  }
  return out;
}
