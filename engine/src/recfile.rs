//! Opnemen per kanaal (docs/zware-sessies.md, stap 1). Elke ingang krijgt een
//! eigen mono-bestand, zoals in Pro Tools: zo houdt een opname met 128 mics niet
//! op bij 4 GB (dat haalde één gezamenlijke wav in 2,9 minuten), en leest het
//! knippen in takes alleen de kanalen die een spoor gebruikt.
//!
//! Het bestand is een gewone wav (32-bit float, mono) met vooraan een JUNK-blok
//! van 28 bytes. Blijft het onder 4 GB, dan blijft het een gewone wav; wordt het
//! groter, dan wordt het bij het afsluiten RF64 (EBU Tech 3306): het JUNK-blok
//! wordt `ds64` met de echte lengtes. Elke paar seconden worden de lengtes in de
//! kop bijgewerkt, zodat een crash hooguit dat laatste stukje kost; de lezer hier
//! neemt bij een kop zonder lengte gewoon de rest van het bestand.
//!
//! Naast elk bestand een peakbestand (`.peaks`): per 256 monsters het laagste en
//! hoogste monster als i16. Daaruit tekent het scherm later de golfvorm (stap 4),
//! zonder het hele bestand uit te pakken.

use std::fs::File;
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

/// Monsters per peak.
pub const PEAK_HOP: usize = 256;
/// De kop: RIFF(12) + JUNK(8+28) + fmt(8+16) + data(8).
const HEADER: u64 = 12 + 36 + 24 + 8;
/// Zoveel monsters tussen twee keer de lengtes in de kop zetten (ongeveer 5 s op 48 kHz).
const SYNC_EVERY: u64 = 240_000;

/// Eén kanaal van een opname naar schijf.
pub struct MonoWriter {
    out: BufWriter<File>,
    peaks: BufWriter<File>,
    frames: u64,
    synced: u64,
    lo: f32,
    hi: f32,
    fill: usize,
}

impl MonoWriter {
    pub fn create(path: &Path, sample_rate: u32) -> std::io::Result<MonoWriter> {
        let mut out = BufWriter::with_capacity(1 << 20, File::create(path)?);
        write_header(&mut out, sample_rate, 0, false)?;
        let mut peaks = BufWriter::with_capacity(1 << 16, File::create(path.with_extension("peaks"))?);
        peaks.write_all(b"OMDPEAK1")?;
        peaks.write_all(&(PEAK_HOP as u32).to_le_bytes())?;
        peaks.write_all(&sample_rate.to_le_bytes())?;
        Ok(MonoWriter { out, peaks, frames: 0, synced: 0, lo: 0.0, hi: 0.0, fill: 0 })
    }

    pub fn push(&mut self, v: f32) -> std::io::Result<()> {
        self.out.write_all(&v.to_le_bytes())?;
        self.frames += 1;
        if self.fill == 0 {
            (self.lo, self.hi) = (v, v);
        } else {
            self.lo = self.lo.min(v);
            self.hi = self.hi.max(v);
        }
        self.fill += 1;
        if self.fill == PEAK_HOP {
            self.flush_peak()?;
        }
        Ok(())
    }

    /// De lengtes in de kop bijwerken als er genoeg bij is gekomen.
    pub fn maybe_sync(&mut self, sample_rate: u32) -> std::io::Result<()> {
        if self.frames - self.synced < SYNC_EVERY || self.synced == u64::MAX {
            return Ok(());
        }
        // Voorbij 4 GB past de lengte niet meer in de kop: dan "onbekend" (de rest van het
        // bestand), tot het afsluiten er RF64 van maakt.
        let past = self.frames * 4 + HEADER - 8 > u32::MAX as u64;
        self.synced = if past { u64::MAX } else { self.frames };
        self.out.flush()?;
        let f = self.out.get_mut();
        let end = f.stream_position()?;
        f.seek(SeekFrom::Start(0))?;
        write_header(f, sample_rate, if past { UNKNOWN } else { self.frames }, false)?;
        f.seek(SeekFrom::Start(end))?;
        Ok(())
    }

    fn flush_peak(&mut self) -> std::io::Result<()> {
        let q = |v: f32| (v.clamp(-1.0, 1.0) * 32767.0).round() as i16;
        self.peaks.write_all(&q(self.lo).to_le_bytes())?;
        self.peaks.write_all(&q(self.hi).to_le_bytes())?;
        self.fill = 0;
        Ok(())
    }

    pub fn frames(&self) -> u64 {
        self.frames
    }

    /// Afsluiten: de echte lengtes in de kop, RF64 als het boven 4 GB kwam.
    pub fn finish(mut self, sample_rate: u32) -> std::io::Result<u64> {
        if self.fill > 0 {
            self.flush_peak()?;
        }
        self.peaks.flush()?;
        self.out.flush()?;
        let big = self.frames * 4 + HEADER - 8 > u32::MAX as u64;
        let f = self.out.get_mut();
        f.seek(SeekFrom::Start(0))?;
        write_header(f, sample_rate, self.frames, big)?;
        f.flush()?;
        Ok(self.frames)
    }
}

/// Lengte onbekend: de lezer neemt de rest van het bestand.
const UNKNOWN: u64 = u64::MAX;

fn write_header(w: &mut impl Write, sample_rate: u32, frames: u64, big: bool) -> std::io::Result<()> {
    let unknown = frames == UNKNOWN;
    let data = if unknown { 0 } else { frames * 4 };
    let riff = HEADER - 8 + data;
    if big || unknown {
        w.write_all(if big { b"RF64" } else { b"RIFF" })?;
        w.write_all(&u32::MAX.to_le_bytes())?;
    } else {
        w.write_all(b"RIFF")?;
        w.write_all(&(riff as u32).to_le_bytes())?;
    }
    w.write_all(b"WAVE")?;
    // ds64 (of JUNK zolang het niet nodig is): RIFF-lengte, data-lengte, aantal monsters, tabel 0.
    w.write_all(if big { b"ds64" } else { b"JUNK" })?;
    w.write_all(&28u32.to_le_bytes())?;
    if big {
        w.write_all(&riff.to_le_bytes())?;
        w.write_all(&data.to_le_bytes())?;
        w.write_all(&frames.to_le_bytes())?;
        w.write_all(&0u32.to_le_bytes())?;
    } else {
        w.write_all(&[0u8; 28])?;
    }
    w.write_all(b"fmt ")?;
    w.write_all(&16u32.to_le_bytes())?;
    w.write_all(&3u16.to_le_bytes())?; // IEEE float
    w.write_all(&1u16.to_le_bytes())?;
    w.write_all(&sample_rate.to_le_bytes())?;
    w.write_all(&(sample_rate * 4).to_le_bytes())?;
    w.write_all(&4u16.to_le_bytes())?;
    w.write_all(&32u16.to_le_bytes())?;
    w.write_all(b"data")?;
    w.write_all(&(if big || unknown { u32::MAX } else { data as u32 }).to_le_bytes())?;
    Ok(())
}

/// Waar de monsters staan en hoeveel het er zijn.
struct Layout {
    offset: u64,
    frames: u64,
}

fn layout(f: &mut File) -> Result<Layout, String> {
    let err = |e: std::io::Error| e.to_string();
    let len = f.metadata().map_err(err)?.len();
    let mut head = [0u8; 12];
    f.read_exact(&mut head).map_err(err)?;
    if (&head[0..4] != b"RIFF" && &head[0..4] != b"RF64") || &head[8..12] != b"WAVE" {
        return Err("geen wav".into());
    }
    let mut big_data: Option<u64> = None;
    let mut float_mono = false;
    let mut pos = 12u64;
    while pos + 8 <= len {
        f.seek(SeekFrom::Start(pos)).map_err(err)?;
        let mut ch = [0u8; 8];
        f.read_exact(&mut ch).map_err(err)?;
        let size = u32::from_le_bytes([ch[4], ch[5], ch[6], ch[7]]) as u64;
        match &ch[0..4] {
            b"ds64" => {
                let mut b = [0u8; 16];
                f.read_exact(&mut b).map_err(err)?;
                big_data = Some(u64::from_le_bytes(b[8..16].try_into().unwrap()));
            }
            b"fmt " => {
                let mut b = [0u8; 16];
                f.read_exact(&mut b).map_err(err)?;
                let format = u16::from_le_bytes([b[0], b[1]]);
                let channels = u16::from_le_bytes([b[2], b[3]]);
                let bits = u16::from_le_bytes([b[14], b[15]]);
                float_mono = format == 3 && channels == 1 && bits == 32;
            }
            b"data" => {
                if !float_mono {
                    return Err("verwacht een mono-opname in 32-bit float".into());
                }
                let start = pos + 8;
                let rest = len.saturating_sub(start);
                // Geen lengte (crash tijdens opnemen) of RF64: de rest van het bestand of de ds64.
                let bytes = match (size, big_data) {
                    (0xFFFF_FFFF, Some(d)) => d.min(rest),
                    (0, _) | (0xFFFF_FFFF, None) => rest,
                    (s, _) => s.min(rest),
                };
                return Ok(Layout { offset: start, frames: bytes / 4 });
            }
            _ => {}
        }
        pos += 8 + size + (size & 1);
    }
    Err("geen data in de wav".into())
}

/// Hoeveel monsters een opgenomen kanaal heeft.
pub fn frames(path: &Path) -> Result<u64, String> {
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    Ok(layout(&mut f)?.frames)
}

/// Monster `from` tot `to` uit een opgenomen kanaal; buiten het bestand stil.
pub fn read_range(path: &Path, from: i64, to: i64) -> Result<Vec<f32>, String> {
    let len = (to - from).max(0) as usize;
    let mut out = vec![0f32; len];
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    let l = layout(&mut f)?;
    let a = from.max(0) as u64;
    let b = (to.max(0) as u64).min(l.frames);
    if a < b {
        f.seek(SeekFrom::Start(l.offset + a * 4)).map_err(|e| e.to_string())?;
        let mut bytes = vec![0u8; ((b - a) * 4) as usize];
        f.read_exact(&mut bytes).map_err(|e| e.to_string())?;
        let at = (a as i64 - from) as usize;
        for (k, c) in bytes.chunks_exact(4).enumerate() {
            out[at + k] = f32::from_le_bytes([c[0], c[1], c[2], c[3]]);
        }
    }
    Ok(out)
}

/// Een opname is een map met per ingang een bestand en `order` (de ingangen in de
/// volgorde die het scherm kent, gescheiden door komma's).
pub fn channel_files(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let order = std::fs::read_to_string(dir.join("order")).map_err(|e| e.to_string())?;
    order
        .trim()
        .split(',')
        .map(|c| c.trim().parse::<u16>().map(|c| dir.join(channel_name(c))).map_err(|e| e.to_string()))
        .collect()
}

pub fn channel_name(input: u16) -> String {
    format!("in{:03}.wav", input as u32 + 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ohmydaw-recfile-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn schrijven_en_lezen() {
        let d = tmp("rw");
        let p = d.join("in001.wav");
        let mut w = MonoWriter::create(&p, 48000).unwrap();
        for i in 0..1000 {
            w.push(i as f32 / 1000.0).unwrap();
        }
        assert_eq!(w.finish(48000).unwrap(), 1000);
        assert_eq!(frames(&p).unwrap(), 1000);
        let r = read_range(&p, -2, 3).unwrap();
        assert_eq!(r, vec![0.0, 0.0, 0.0, 0.001, 0.002]);
        let r = read_range(&p, 998, 1002).unwrap();
        assert_eq!(r, vec![0.998, 0.999, 0.0, 0.0]);
        // hound leest hem als gewone wav (de JUNK wordt overgeslagen).
        let h = hound::WavReader::open(&p).unwrap();
        assert_eq!(h.spec().channels, 1);
        assert_eq!(h.duration(), 1000);
        // Peaks: vier blokken (256, 256, 256, 232), het laatste loopt tot 0,999.
        let peaks = std::fs::read(p.with_extension("peaks")).unwrap();
        assert_eq!(&peaks[..8], b"OMDPEAK1");
        assert_eq!(peaks.len(), 16 + 4 * 4);
        let last_hi = i16::from_le_bytes([peaks[16 + 12 + 2], peaks[16 + 12 + 3]]);
        assert_eq!(last_hi, (0.999f32 * 32767.0).round() as i16);
    }

    #[test]
    fn na_een_crash_leesbaar() {
        // De kop zegt nog 0 monsters (nooit afgesloten): de lezer neemt de rest van het bestand.
        let d = tmp("crash");
        let p = d.join("in001.wav");
        let mut w = MonoWriter::create(&p, 48000).unwrap();
        for _ in 0..500 {
            w.push(0.25).unwrap();
        }
        w.out.flush().unwrap();
        drop(w);
        assert_eq!(frames(&p).unwrap(), 500);
        assert_eq!(read_range(&p, 499, 500).unwrap(), vec![0.25]);
    }

    #[test]
    fn rf64_kop() {
        // De kop van een bestand boven 4 GB, zonder 4 GB te schrijven.
        let mut h = vec![];
        let frames = 1_500_000_000u64; // 6 GB
        write_header(&mut h, 48000, frames, true).unwrap();
        assert_eq!(h.len() as u64, HEADER);
        assert_eq!(&h[0..4], b"RF64");
        assert_eq!(&h[12..16], b"ds64");
        let d = tmp("rf64");
        let p = d.join("in001.wav");
        let mut f = File::create(&p).unwrap();
        f.write_all(&h).unwrap();
        f.write_all(&0.5f32.to_le_bytes()).unwrap();
        drop(f);
        // De ds64 zegt 6 GB, het bestand is korter: de lezer houdt het bestand aan.
        let mut f = File::open(&p).unwrap();
        let l = layout(&mut f).unwrap();
        assert_eq!(l.offset, HEADER);
        assert_eq!(l.frames, 1);
        let mut b = [0u8; 8];
        f.seek(SeekFrom::Start(28)).unwrap();
        f.read_exact(&mut b).unwrap();
        assert_eq!(u64::from_le_bytes(b), frames * 4);
        // Onbekende lengte (voorbij 4 GB, nog niet afgesloten): ook de rest van het bestand.
        let mut u = vec![];
        write_header(&mut u, 48000, UNKNOWN, false).unwrap();
        assert_eq!(&u[0..4], b"RIFF");
        assert_eq!(&u[HEADER as usize - 4..], &u32::MAX.to_le_bytes());
        assert_eq!(read_range(&p, 0, 1).unwrap(), vec![0.5]);
    }
}
