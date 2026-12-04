//! Afspelen van schijf (docs/zware-sessies.md, stap 3). Een take blijft een
//! bestand; in het geheugen staan alleen de blokken die de komende seconden nodig
//! zijn. Een leesthread (`Engine`) laadt ze vooruit en gooit weg wat voorbij is,
//! de audiothread leest alleen wat er al staat (lukt dat niet, dan is het stil en
//! telt hij een misser). Zo hangt het geheugen niet meer af van hoe lang je
//! opnames zijn: een paar MB per spoor, ook bij 128 mics van twee uur.
//!
//! Wat hier binnenkomt is een wav (of RF64) op de samplerate van de motor: PCM
//! 16, 24 of 32 bit of 32-bit float, mono of meer kanalen (de eerste twee tellen,
//! zoals overal).

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};

use std::collections::{BTreeSet, HashMap};
use std::time::{Duration, Instant};

use arc_swap::ArcSwapOption;

use crate::arrange::Arrangement;

/// Monsters per blok (ongeveer 0,7 s op 48 kHz).
pub const BLOCK: usize = 1 << 15;

pub struct Block {
    pub ch: Vec<Vec<f32>>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Fmt {
    F32,
    I16,
    I24,
    I32,
}

pub struct DiskSource {
    path: PathBuf,
    offset: u64,
    fmt: Fmt,
    /// Kanalen in het bestand, en hoeveel we ervan gebruiken (hoogstens twee).
    file_channels: usize,
    channels: usize,
    frames: usize,
    blocks: Vec<ArcSwapOption<Block>>,
    /// Hoe vaak de audiothread een blok nodig had dat er nog niet was.
    pub misses: AtomicU64,
    /// De golfvorm: per `PEAK_HOP` monsters de grootste uitslag per kanaal, één keer uitgerekend.
    peaks: OnceLock<Arc<Peaks>>,
}

/// Monsters per peak in de tabel van een bestand.
pub const PEAK_HOP: usize = 256;

pub struct Peaks {
    pub ch: Vec<Vec<f32>>,
}

impl DiskSource {
    /// Een bestand openen zonder het te lezen. Alleen op de samplerate van de motor.
    pub fn open(path: &Path, sample_rate: u32) -> Result<DiskSource, String> {
        let mut f = File::open(path).map_err(|e| e.to_string())?;
        let h = header(&mut f)?;
        if h.sample_rate != sample_rate {
            return Err(format!("andere samplerate ({} in plaats van {sample_rate})", h.sample_rate));
        }
        let nblocks = h.frames.div_ceil(BLOCK);
        Ok(DiskSource {
            path: path.to_path_buf(),
            offset: h.offset,
            fmt: h.fmt,
            file_channels: h.channels,
            channels: h.channels.min(2),
            frames: h.frames,
            blocks: (0..nblocks).map(|_| ArcSwapOption::empty()).collect(),
            misses: AtomicU64::new(0),
            peaks: OnceLock::new(),
        })
    }

    pub fn frames(&self) -> usize {
        self.frames
    }
    pub fn channels(&self) -> usize {
        self.channels
    }
    /// Het bestand (transients.rs bewaart de aanslagen ernaast).
    /// Kanalen in het bestand zelf (soms meer dan we gebruiken).
    pub fn file_channels(&self) -> usize {
        self.file_channels
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
    pub fn block_count(&self) -> usize {
        self.blocks.len()
    }
    pub fn loaded(&self, b: usize) -> bool {
        self.blocks.get(b).is_some_and(|s| s.load().is_some())
    }

    /// Een blok van schijf lezen en klaarzetten voor de audiothread (niet óp de audiothread).
    pub fn load_block(&self, b: usize) -> Result<(), String> {
        let Some(slot) = self.blocks.get(b) else { return Ok(()) };
        if slot.load().is_some() {
            return Ok(());
        }
        slot.store(Some(Arc::new(self.read_block(b)?)));
        Ok(())
    }

    /// Een blok van schijf lezen, zonder het klaar te zetten (de export houdt het zelf vast).
    pub fn read_block(&self, b: usize) -> Result<Block, String> {
        if b >= self.blocks.len() {
            return Err("past the end".into());
        }
        let first = b * BLOCK;
        let n = BLOCK.min(self.frames - first);
        let bps = match self.fmt {
            Fmt::I16 => 2,
            Fmt::I24 => 3,
            Fmt::F32 | Fmt::I32 => 4,
        };
        let frame_bytes = bps * self.file_channels;
        let mut bytes = vec![0u8; n * frame_bytes];
        let mut f = File::open(&self.path).map_err(|e| e.to_string())?;
        f.seek(SeekFrom::Start(self.offset + (first * frame_bytes) as u64)).map_err(|e| e.to_string())?;
        // Een bestand dat korter is dan de kop zegt (een crash tijdens het opnemen): de rest is stil.
        let mut got = 0;
        while got < bytes.len() {
            match f.read(&mut bytes[got..]) {
                Ok(0) => break,
                Ok(k) => got += k,
                Err(e) => return Err(e.to_string()),
            }
        }
        let mut ch = vec![vec![0f32; n]; self.channels];
        for (i, frame) in bytes[..got - got % frame_bytes].chunks_exact(frame_bytes).enumerate() {
            for (c, out) in ch.iter_mut().enumerate() {
                let s = &frame[c * bps..(c + 1) * bps];
                out[i] = match self.fmt {
                    Fmt::F32 => f32::from_le_bytes([s[0], s[1], s[2], s[3]]),
                    // Gedeeld door 2^(bits-1), zoals een browser een wav uitpakt (read_wav doet hetzelfde).
                    Fmt::I16 => i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0,
                    Fmt::I24 => (i32::from_le_bytes([0, s[0], s[1], s[2]]) >> 8) as f32 / 8_388_608.0,
                    Fmt::I32 => (i32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f64 / 2_147_483_648.0) as f32,
                };
            }
        }
        Ok(Block { ch })
    }

    /// Een blok uit het geheugen; geeft het terug zodat de leesthread het pas later
    /// echt loslaat (de audiothread kan er nog net naar kijken).
    pub fn evict(&self, b: usize) -> Option<Arc<Block>> {
        self.blocks.get(b)?.swap(None)
    }

    /// De peaktabel van het hele bestand: de eerste keer één keer doorlezen (een paar
    /// honderd MB per seconde), daarna uit het geheugen (een paar MB per uur).
    pub fn peaks(&self) -> Arc<Peaks> {
        self.peaks
            .get_or_init(|| {
                let hops = self.frames.div_ceil(PEAK_HOP);
                let mut ch = vec![vec![0f32; hops]; self.channels];
                for b in 0..self.blocks.len() {
                    let Ok(bl) = self.read_block(b) else { continue };
                    for (c, data) in bl.ch.iter().enumerate() {
                        for (k, hop) in data.chunks(PEAK_HOP).enumerate() {
                            let m = hop.iter().fold(0f32, |m, v| m.max(v.abs()));
                            ch[c][(b * BLOCK) / PEAK_HOP + k] = m;
                        }
                    }
                }
                Arc::new(Peaks { ch })
            })
            .clone()
    }

    /// Een peaktabel die er al is (bij een verse opname uit het geheugen gerekend).
    pub fn set_peaks(&self, ch: Vec<Vec<f32>>) {
        let _ = self.peaks.set(Arc::new(Peaks { ch }));
    }

    /// Hoeveel geheugen een blok inneemt.
    pub fn block_bytes(&self, b: usize) -> u64 {
        (BLOCK.min(self.frames.saturating_sub(b * BLOCK)) * self.channels * 4) as u64
    }

    /// Welke blokken nu geladen zijn.
    pub fn loaded_blocks(&self) -> Vec<usize> {
        (0..self.blocks.len()).filter(|&b| self.loaded(b)).collect()
    }
}

struct Header {
    offset: u64,
    frames: usize,
    channels: usize,
    sample_rate: u32,
    fmt: Fmt,
}

fn header(f: &mut File) -> Result<Header, String> {
    let err = |e: std::io::Error| e.to_string();
    let len = f.metadata().map_err(err)?.len();
    let mut head = [0u8; 12];
    f.read_exact(&mut head).map_err(err)?;
    if (&head[0..4] != b"RIFF" && &head[0..4] != b"RF64") || &head[8..12] != b"WAVE" {
        return Err("not a wav".into());
    }
    let mut big_data: Option<u64> = None;
    let mut fmt: Option<(Fmt, usize, u32, usize)> = None;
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
                let mut b = vec![0u8; size.min(40) as usize];
                f.read_exact(&mut b).map_err(err)?;
                if b.len() < 16 {
                    return Err("kapotte fmt".into());
                }
                let mut tag = u16::from_le_bytes([b[0], b[1]]);
                // WAVE_FORMAT_EXTENSIBLE: het echte formaat staat in de subformat-GUID.
                if tag == 0xFFFE && b.len() >= 26 {
                    tag = u16::from_le_bytes([b[24], b[25]]);
                }
                let channels = u16::from_le_bytes([b[2], b[3]]) as usize;
                let rate = u32::from_le_bytes([b[4], b[5], b[6], b[7]]);
                let bits = u16::from_le_bytes([b[14], b[15]]);
                let kind = match (tag, bits) {
                    (3, 32) => Fmt::F32,
                    (1, 16) => Fmt::I16,
                    (1, 24) => Fmt::I24,
                    (1, 32) => Fmt::I32,
                    _ => return Err(format!("this wav format can't be read from disk ({tag}, {bits} bit)")),
                };
                if channels == 0 {
                    return Err("no channels".into());
                }
                let bps = (bits / 8) as usize;
                fmt = Some((kind, channels, rate, bps * channels));
            }
            b"data" => {
                let (kind, channels, rate, frame_bytes) = fmt.ok_or("data voor fmt")?;
                let start = pos + 8;
                let rest = len.saturating_sub(start);
                let bytes = match (size, big_data) {
                    (0xFFFF_FFFF, Some(d)) => d.min(rest),
                    (0, _) | (0xFFFF_FFFF, None) => rest,
                    (s, _) => s.min(rest),
                };
                return Ok(Header { offset: start, frames: (bytes / frame_bytes as u64) as usize, channels, sample_rate: rate, fmt: kind });
            }
            _ => {}
        }
        pos += 8 + size + (size & 1);
    }
    Err("no data in the wav".into())
}

/// Monsters lezen uit een take, uit het geheugen of van schijf. Onthoudt het
/// laatste blok, zodat een region die doorloopt niet elk monster opnieuw zoekt.
pub struct Tap<'a> {
    mem: &'a [Vec<f32>],
    disk: Option<&'a DiskSource>,
    /// Offline (export): een blok dat er niet is meteen lezen.
    sync: bool,
    at: usize,
    cur: Option<Arc<Block>>,
}

impl<'a> Tap<'a> {
    pub fn new(mem: &'a [Vec<f32>], disk: Option<&'a DiskSource>, sync: bool) -> Tap<'a> {
        Tap { mem, disk, sync, at: usize::MAX, cur: None }
    }

    pub fn frames(&self) -> usize {
        match self.disk {
            Some(d) => d.frames,
            None => self.mem.first().map(|c| c.len()).unwrap_or(0),
        }
    }

    pub fn channels(&self) -> usize {
        match self.disk {
            Some(d) => d.channels,
            None => self.mem.len(),
        }
    }

    /// Monster `i` van kanaal `c`; buiten het bestand of nog niet geladen: stil.
    #[inline]
    pub fn get(&mut self, c: usize, i: usize) -> f32 {
        let Some(d) = self.disk else {
            return self.mem.get(c).and_then(|ch| ch.get(i)).copied().unwrap_or(0.0);
        };
        let b = i / BLOCK;
        if b != self.at {
            self.at = b;
            // `load_full` geeft een eigen Arc: geen slot, geen allocatie. De leesthread
            // laat een weggegooid blok pas later los, dus het vrijgeven gebeurt daar.
            self.cur = d.blocks.get(b).and_then(|s| s.load_full());
            // Offline: zelf lezen, in een eigen blok (niet in de gedeelde cache, anders blijft
            // na een export van twee uur alles in het geheugen staan).
            if self.cur.is_none() && self.sync {
                self.cur = d.read_block(b).ok().map(Arc::new);
            }
            if self.cur.is_none() && b < d.blocks.len() {
                d.misses.fetch_add(1, Ordering::Relaxed);
                MISSES.fetch_add(1, Ordering::Relaxed);
            }
        }
        match &self.cur {
            Some(bl) => bl.ch.get(c).and_then(|ch| ch.get(i - b * BLOCK)).copied().unwrap_or(0.0),
            None => 0.0,
        }
    }
}

/// De golfvorm van monster `from` tot `to` in `buckets` stapjes: per stapje en per
/// kanaal de grootste uitslag. Bij ver inzoomen (minder dan twee peaks per stapje)
/// uit de monsters zelf, anders uit de peaktabel.
pub fn peak_range(tap: &mut Tap, peaks: Option<&Peaks>, from: i64, to: i64, buckets: usize) -> Vec<Vec<f32>> {
    let chans = tap.channels().max(1);
    let mut out = vec![vec![0f32; buckets]; chans];
    if buckets == 0 || to <= from {
        return out;
    }
    let frames = tap.frames() as i64;
    let per = (to - from) as f64 / buckets as f64;
    for k in 0..buckets {
        let a = (from as f64 + k as f64 * per).floor() as i64;
        let b = ((from as f64 + (k + 1) as f64 * per).ceil() as i64).max(a + 1);
        let (a, b) = (a.max(0), b.min(frames));
        if a >= b {
            continue;
        }
        match peaks {
            Some(p) if per >= (2 * PEAK_HOP) as f64 => {
                let (ha, hb) = (a as usize / PEAK_HOP, (b as usize).div_ceil(PEAK_HOP));
                for (c, o) in out.iter_mut().enumerate() {
                    let row = &p.ch[c.min(p.ch.len() - 1)];
                    o[k] = row[ha.min(row.len())..hb.min(row.len())].iter().fold(0f32, |m, v| m.max(*v));
                }
            }
            _ => {
                for (c, o) in out.iter_mut().enumerate() {
                    let mut m = 0f32;
                    for i in a..b {
                        m = m.max(tap.get(c, i as usize).abs());
                    }
                    o[k] = m;
                }
            }
        }
    }
    out
}

/// Alle missers samen (voor de status), en hoeveel bytes er nu van schijf in het geheugen staan.
pub static MISSES: AtomicU64 = AtomicU64::new(0);
pub static LOADED_BYTES: AtomicU64 = AtomicU64::new(0);

/// Seconden die de leesthread vooruit laadt.
pub const AHEAD_SECONDS: f64 = 4.0;

/// Houdt bij wat er van schijf geladen is, laadt wat nodig is en gooit de rest weg.
/// Weggegooide blokken blijven nog even bestaan (`grave`), zodat de audiothread
/// nooit degene is die ze vrijgeeft.
#[derive(Default)]
pub struct Prefetcher {
    loaded: HashMap<usize, (Arc<DiskSource>, BTreeSet<usize>)>,
    grave: Vec<(Instant, Arc<Block>)>,
}

impl Prefetcher {
    /// Laden wat nodig is om de vensters (monsters op de tijdbalk) te spelen, het
    /// eerste venster eerst en daarin het dichtstbij eerst; hoogstens `budget`
    /// blokken (daarna is de volgende ronde aan de beurt). Met `evict` gaat de rest
    /// eruit. Geeft terug of er nog iets te laden was.
    pub fn step(&mut self, arr: &Arrangement, windows: &[(i64, i64)], budget: usize, evict: bool) -> bool {
        let mut needs = vec![];
        for (k, &(a, b)) in windows.iter().enumerate() {
            let before = needs.len();
            arr.disk_needs(a, b, &mut needs);
            // Eerdere vensters gaan voor: de plek op de tijdbalk plus een grote stap per venster.
            for n in &mut needs[before..] {
                n.2 = (n.2 - a).max(0) + k as i64 * (1 << 40);
            }
        }
        needs.sort_by_key(|n| n.2);
        let mut wanted: HashMap<usize, BTreeSet<usize>> = HashMap::new();
        let mut left = budget;
        let mut more = false;
        for (src, blk, _) in &needs {
            let key = Arc::as_ptr(src) as usize;
            wanted.entry(key).or_default().insert(*blk);
            if src.loaded(*blk) {
                self.loaded.entry(key).or_insert_with(|| (src.clone(), BTreeSet::new())).1.insert(*blk);
                continue;
            }
            if left == 0 {
                more = true;
                continue;
            }
            left -= 1;
            if src.load_block(*blk).is_ok() {
                LOADED_BYTES.fetch_add(src.block_bytes(*blk), Ordering::Relaxed);
                self.loaded.entry(key).or_insert_with(|| (src.clone(), BTreeSet::new())).1.insert(*blk);
            }
        }
        if evict {
            let now = Instant::now();
            for (key, (src, set)) in &mut self.loaded {
                let keep = wanted.get(key);
                set.retain(|blk| {
                    if keep.is_some_and(|k| k.contains(blk)) {
                        return true;
                    }
                    if let Some(old) = src.evict(*blk) {
                        LOADED_BYTES.fetch_sub(src.block_bytes(*blk), Ordering::Relaxed);
                        self.grave.push((now, old));
                    }
                    false
                });
            }
            self.loaded.retain(|_, (_, set)| !set.is_empty());
            self.grave.retain(|(at, _)| now.duration_since(*at) < Duration::from_secs(2));
        }
        more
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ohmydaw-disk-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn leest_24_bit_stereo_per_blok() {
        let d = tmp("i24");
        let p = d.join("t.wav");
        let n = BLOCK + 1000;
        let spec = hound::WavSpec { channels: 2, sample_rate: 48000, bits_per_sample: 24, sample_format: hound::SampleFormat::Int };
        let mut w = hound::WavWriter::create(&p, spec).unwrap();
        for i in 0..n {
            w.write_sample((i as i32 % 1000) * 100).unwrap();
            w.write_sample(-((i as i32 % 1000) * 100)).unwrap();
        }
        w.finalize().unwrap();
        let s = DiskSource::open(&p, 48000).unwrap();
        assert_eq!(s.frames(), n);
        assert_eq!(s.channels(), 2);
        assert_eq!(s.block_count(), 2);
        assert!(DiskSource::open(&p, 44100).is_err());
        // Niets geladen: stil, en een misser.
        let mut t = Tap::new(&[], Some(&s), false);
        assert_eq!(t.get(0, 5), 0.0);
        assert_eq!(s.misses.load(Ordering::Relaxed), 1);
        s.load_block(1).unwrap();
        let mut t = Tap::new(&[], Some(&s), false);
        let i = BLOCK + 7;
        assert_eq!(t.get(0, i), ((i as i32 % 1000) * 100) as f32 / 8_388_608.0);
        assert_eq!(t.get(1, i), -((i as i32 % 1000) * 100) as f32 / 8_388_608.0);
        // Gelijk aan wat read_wav (alles in het geheugen) geeft.
        let all = crate::engine::read_wav(&p, 48000).unwrap();
        let mut t = Tap::new(&[], Some(&s), true);
        for i in [0, 1, BLOCK - 1, BLOCK, n - 1] {
            assert_eq!(t.get(0, i), all[0][i]);
            assert_eq!(t.get(1, i), all[1][i]);
        }
        assert_eq!(t.get(0, n + 5), 0.0);
        // Offline lezen zet niets in de gedeelde cache; blok 1 (door load_block) wel.
        assert!(!s.loaded(0));
        assert!(s.evict(1).is_some());
        assert!(!s.loaded(1));
    }

    #[test]
    fn golfvorm_uit_de_tabel_en_uit_de_monsters() {
        let d = tmp("peaks");
        let p = d.join("in001.wav");
        let mut w = crate::recfile::MonoWriter::create(&p, 48000).unwrap();
        // Stil, met één uitschieter van 0,8 op monster 10000 en -0,5 op 70000.
        for i in 0..100_000 {
            w.push(if i == 10_000 { 0.8 } else if i == 70_000 { -0.5 } else { 0.0 }).unwrap();
        }
        w.finish(48000).unwrap();
        let s = DiskSource::open(&p, 48000).unwrap();
        let pk = s.peaks();
        assert_eq!(pk.ch[0].len(), 100_000usize.div_ceil(PEAK_HOP));
        // Ver uitgezoomd (uit de tabel): twee stapjes van 50000.
        let mut t = Tap::new(&[], Some(&s), true);
        let r = peak_range(&mut t, Some(&pk), 0, 100_000, 2);
        assert_eq!(r[0], vec![0.8, 0.5]);
        // Ver ingezoomd (uit de monsters): 20 monsters rond de uitschieter.
        let r = peak_range(&mut t, Some(&pk), 9_990, 10_010, 20);
        assert_eq!(r[0][10], 0.8);
        assert_eq!(r[0][9], 0.0);
        // Buiten het bestand: stil.
        assert_eq!(peak_range(&mut t, Some(&pk), 200_000, 300_000, 4)[0], vec![0.0; 4]);
    }

    #[test]
    fn leest_een_eigen_opname() {
        let d = tmp("rec");
        let p = d.join("in001.wav");
        let mut w = crate::recfile::MonoWriter::create(&p, 48000).unwrap();
        for i in 0..100 {
            w.push(i as f32).unwrap();
        }
        w.finish(48000).unwrap();
        let s = DiskSource::open(&p, 48000).unwrap();
        let mut t = Tap::new(&[], Some(&s), true);
        assert_eq!(t.get(0, 42), 42.0);
        assert_eq!(s.channels(), 1);
    }
}
