//! Altijd meeopnemen ("capture"): de ingangen die je sporen gebruiken lopen
//! doorlopend mee naar schijf, zodat je achteraf een stuk kunt pakken dat je
//! speelde zonder op opnemen te drukken. Zoals een REAPER-script of Logic's
//! Capture Recording.
//!
//! Kosten: de audiothread kopieert alleen naar een ringbuffer (zoals bij
//! opnemen). Deze kant schrijft wav-segmenten van een minuut en houdt de
//! laatste `keep` monsters; oudere segmenten gaan weg. Voor de golfvorm houdt
//! hij één piek per 10 ms in het geheugen (een byte, een uur is 360 kB).
//!
//! De tijd is een eigen teller: het aantal monsters dat sinds het aanzetten
//! binnenkwam. Het scherm rekent daarmee terug ("2:13 geleden").

use std::collections::VecDeque;
use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

/// Hoeveel monsters één piek beslaat: 10 ms.
fn hop_of(sample_rate: u32) -> u32 {
    (sample_rate / 100).max(1)
}

struct Seg {
    start: u64,
    frames: u64,
    channels: Vec<u16>,
    path: PathBuf,
    writer: Option<hound::WavWriter<BufWriter<File>>>,
}

struct Inner {
    dir: Option<PathBuf>,
    want: Vec<u16>,
    keep: u64,
    segs: VecDeque<Seg>,
    total: u64,
    carry: Vec<f32>,
    peaks: VecDeque<u8>,
    peaks_first: u64,
    acc: f32,
    acc_n: u32,
    /// Telt mee in de bestandsnaam, zodat een nieuwe reeks nooit een oud bestand raakt.
    run: u64,
}

pub struct Capture {
    sample_rate: u32,
    seg_len: u64,
    inner: Mutex<Inner>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturePeaks {
    pub sample_rate: u32,
    /// Monsters per piek.
    pub hop: u32,
    /// Monsters sinds het aanzetten; "nu".
    pub total: u64,
    /// Het oudste monster dat nog bewaard is.
    pub oldest: u64,
    /// Nummer van de eerste piek hieronder (piek i beslaat monsters i*hop tot (i+1)*hop).
    pub first: u64,
    /// Wortel van de piek, 0 tot 255 (stille stukken blijven zo zichtbaar).
    pub peaks: Vec<u8>,
    pub channels: Vec<u16>,
    pub keep_seconds: u32,
    /// Waar het terugluisteren nu is (monster van de capture-teller), of niets.
    pub audition: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureExport {
    pub path: String,
    /// Waar het bestand echt begint en hoe lang het is (kan korter zijn dan gevraagd).
    pub from: u64,
    pub frames: u64,
}

impl Capture {
    pub fn new(sample_rate: u32) -> Capture {
        Capture::with_segment(sample_rate, sample_rate as u64 * 60)
    }

    fn with_segment(sample_rate: u32, seg_len: u64) -> Capture {
        Capture {
            sample_rate,
            seg_len: seg_len.max(1),
            inner: Mutex::new(Inner {
                dir: None,
                want: vec![],
                keep: 0,
                segs: VecDeque::new(),
                total: 0,
                carry: vec![],
                peaks: VecDeque::new(),
                peaks_first: 0,
                acc: 0.0,
                acc_n: 0,
                run: 0,
            }),
        }
    }

    /// Aan met deze ingangskanalen en zoveel seconden geheugen, of uit met
    /// `seconds == 0` of geen kanalen (dan gaat alles weg). Een andere map dan
    /// eerst: die wordt leeggemaakt (resten van een vorige keer).
    pub fn set(&self, dir: &Path, channels: Vec<u16>, seconds: u32) -> Result<bool, String> {
        let mut g = self.inner.lock().unwrap();
        if g.dir.as_deref() != Some(dir) {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            if let Ok(list) = std::fs::read_dir(dir) {
                for e in list.flatten() {
                    if e.path().extension().is_some_and(|x| x == "wav") {
                        let _ = std::fs::remove_file(e.path());
                    }
                }
            }
            g.dir = Some(dir.to_path_buf());
        }
        let mut channels = channels;
        channels.sort_unstable();
        channels.dedup();
        let on = seconds > 0 && !channels.is_empty();
        if !on {
            clear(&mut g);
            g.want.clear();
            g.keep = 0;
            return Ok(false);
        }
        g.want = channels;
        g.keep = seconds as u64 * self.sample_rate as u64;
        prune(&mut g, self.sample_rate);
        Ok(true)
    }

    /// Interleaved monsters van alle `in_ch` ingangskanalen; houdt alleen de gekozen.
    pub fn write(&self, data: &[f32], in_ch: usize) {
        if in_ch == 0 {
            return;
        }
        let mut guard = self.inner.lock().unwrap();
        let g = &mut *guard;
        if g.want.is_empty() || g.keep == 0 || g.dir.is_none() {
            g.carry.clear();
            return;
        }
        g.carry.extend_from_slice(data);
        let whole = g.carry.len() / in_ch * in_ch;
        let hop = hop_of(self.sample_rate);
        let carry = std::mem::take(&mut g.carry);
        for frame in carry[..whole].chunks_exact(in_ch) {
            let need_new = match g.segs.back() {
                Some(s) => s.writer.is_none() || s.frames >= self.seg_len || s.channels != g.want,
                None => true,
            };
            if need_new && !open_segment(g, self.sample_rate) {
                // Schijf vol of map weg: niets meer schrijven, de rest blijft staan.
                g.want.clear();
                break;
            }
            let mut peak = 0f32;
            let seg = g.segs.back_mut().unwrap();
            for &c in &seg.channels {
                let v = frame.get(c as usize).copied().unwrap_or(0.0);
                peak = peak.max(v.abs());
                if let Some(w) = seg.writer.as_mut() {
                    let _ = w.write_sample(v);
                }
            }
            seg.frames += 1;
            g.total += 1;
            g.acc = g.acc.max(peak);
            g.acc_n += 1;
            if g.acc_n >= hop {
                let q = (g.acc.min(1.0).sqrt() * 255.0).round() as u8;
                g.peaks.push_back(q);
                g.acc = 0.0;
                g.acc_n = 0;
            }
        }
        g.carry = carry;
        g.carry.drain(..whole);
        prune(g, self.sample_rate);
    }

    /// De pieken vanaf piek `since` (of de oudste die er nog is).
    pub fn peaks(&self, since: u64) -> CapturePeaks {
        let g = self.inner.lock().unwrap();
        let first = since.max(g.peaks_first);
        let skip = (first - g.peaks_first) as usize;
        CapturePeaks {
            sample_rate: self.sample_rate,
            hop: hop_of(self.sample_rate),
            total: g.total,
            oldest: g.segs.front().map(|s| s.start).unwrap_or(g.total),
            first,
            peaks: g.peaks.iter().skip(skip).copied().collect(),
            channels: g.want.clone(),
            keep_seconds: (g.keep / self.sample_rate.max(1) as u64) as u32,
            audition: None,
        }
    }

    /// Monsters `from` tot `to` van de gevraagde ingangskanalen, per kanaal, met
    /// waar het echt begint. Wat niet meer bewaard is valt eraf; een kanaal dat in
    /// een stuk niet meeliep is daar stil. Leest buiten het slot, zodat meeopnemen
    /// gewoon doorgaat.
    pub fn read(&self, from: u64, to: u64, channels: &[u16]) -> Result<(u64, Vec<Vec<f32>>), String> {
        if channels.is_empty() {
            return Err("geen kanalen".into());
        }
        let segs: Vec<(u64, u64, Vec<u16>, PathBuf)> = {
            let mut g = self.inner.lock().unwrap();
            if let Some(w) = g.segs.back_mut().and_then(|s| s.writer.as_mut()) {
                w.flush().map_err(|e| e.to_string())?;
            }
            g.segs.iter().map(|s| (s.start, s.frames, s.channels.clone(), s.path.clone())).collect()
        };
        let oldest = segs.first().map(|s| s.0).unwrap_or(0);
        let end = segs.last().map(|s| s.0 + s.1).unwrap_or(0);
        let a = from.max(oldest);
        let b = to.min(end);
        if b <= a {
            return Err("dat stuk is niet meer bewaard".into());
        }
        let len = (b - a) as usize;
        let mut out = vec![vec![0f32; len]; channels.len()];
        for (start, frames, chans, p) in &segs {
            let s0 = a.max(*start);
            let s1 = b.min(start + frames);
            if s1 <= s0 {
                continue;
            }
            // Welke van de gevraagde kanalen in dit stuk staan, en waar.
            let have: Vec<(usize, usize)> = channels
                .iter()
                .enumerate()
                .filter_map(|(k, c)| chans.iter().position(|x| x == c).map(|i| (k, i)))
                .collect();
            if have.is_empty() {
                continue;
            }
            let idx: Vec<usize> = have.iter().map(|&(_, i)| i).collect();
            let data = crate::engine::extract(p, &idx, (s0 - start) as i64, (s1 - start) as i64)?;
            for (j, &(k, _)) in have.iter().enumerate() {
                let at = (s0 - a) as usize;
                out[k][at..at + data[j].len()].copy_from_slice(&data[j]);
            }
        }
        Ok((a, out))
    }

    /// Hetzelfde stuk als wav (32 bit float) op `path`.
    pub fn export(&self, from: u64, to: u64, channels: &[u16], path: &Path) -> Result<CaptureExport, String> {
        let (a, out) = self.read(from, to, channels)?;
        let len = out.first().map(|c| c.len()).unwrap_or(0);
        let spec = hound::WavSpec { channels: channels.len() as u16, sample_rate: self.sample_rate, bits_per_sample: 32, sample_format: hound::SampleFormat::Float };
        let mut w = hound::WavWriter::create(path, spec).map_err(|e| e.to_string())?;
        for i in 0..len {
            for c in &out {
                w.write_sample(c[i]).map_err(|e| e.to_string())?;
            }
        }
        w.finalize().map_err(|e| e.to_string())?;
        Ok(CaptureExport { path: path.to_string_lossy().into_owned(), from: a, frames: len as u64 })
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        if let Ok(mut g) = self.inner.lock() {
            clear(&mut g);
        }
    }
}

fn open_segment(g: &mut Inner, sample_rate: u32) -> bool {
    if let Some(s) = g.segs.back_mut() {
        if let Some(w) = s.writer.take() {
            let _ = w.finalize();
        }
    }
    let Some(dir) = g.dir.clone() else { return false };
    let path = dir.join(format!("capture-{}-{}.wav", g.run, g.total));
    let spec = hound::WavSpec { channels: g.want.len() as u16, sample_rate, bits_per_sample: 32, sample_format: hound::SampleFormat::Float };
    match hound::WavWriter::create(&path, spec) {
        Ok(w) => {
            g.segs.push_back(Seg { start: g.total, frames: 0, channels: g.want.clone(), path, writer: Some(w) });
            true
        }
        Err(_) => false,
    }
}

/// Segmenten die helemaal ouder zijn dan `keep` weg, en hun pieken.
fn prune(g: &mut Inner, sample_rate: u32) {
    let limit = g.total.saturating_sub(g.keep);
    while g.segs.len() > 1 && g.segs.front().is_some_and(|s| s.start + s.frames <= limit) {
        let s = g.segs.pop_front().unwrap();
        drop(s.writer);
        let _ = std::fs::remove_file(&s.path);
    }
    let hop = hop_of(sample_rate) as u64;
    let oldest = g.segs.front().map(|s| s.start).unwrap_or(g.total);
    let keep_from = oldest / hop;
    while g.peaks_first < keep_from && !g.peaks.is_empty() {
        g.peaks.pop_front();
        g.peaks_first += 1;
    }
}

/// Alles weg; de volgende reeks begint opnieuw bij nul.
fn clear(g: &mut Inner) {
    for s in g.segs.drain(..) {
        drop(s.writer);
        let _ = std::fs::remove_file(&s.path);
    }
    g.total = 0;
    g.carry.clear();
    g.peaks.clear();
    g.peaks_first = 0;
    g.acc = 0.0;
    g.acc_n = 0;
    g.run += 1;
}

/// Een stuk uit de capture om terug te luisteren, al als stereo. Staat los van
/// het project: het klinkt bovenop alles, zonder fader of effecten.
pub struct Audition {
    /// Monster van de capture-teller waar het stuk begint.
    pub from: u64,
    pub l: Vec<f32>,
    pub r: Vec<f32>,
}

/// Korte in- en uitfade tegen een tik: 4 ms.
pub fn audition_fade(sample_rate: u32) -> u64 {
    (sample_rate as u64 / 250).max(1)
}

impl Audition {
    pub fn empty() -> Audition {
        Audition { from: 0, l: vec![], r: vec![], }
    }

    /// Van ingangskanalen naar stereo: één kanaal in het midden, twee als links
    /// en rechts, meer kanalen samen in het midden.
    pub fn from_channels(from: u64, mut ch: Vec<Vec<f32>>) -> Audition {
        match ch.len() {
            0 => Audition { from, l: vec![], r: vec![] },
            1 => {
                let l = ch.pop().unwrap();
                Audition { from, r: l.clone(), l }
            }
            2 => {
                let r = ch.pop().unwrap();
                let l = ch.pop().unwrap();
                Audition { from, l, r }
            }
            n => {
                let len = ch[0].len();
                let g = 1.0 / (n as f32).sqrt();
                let mut l = vec![0f32; len];
                for c in &ch {
                    for (o, v) in l.iter_mut().zip(c) {
                        *o += v * g;
                    }
                }
                Audition { from, r: l.clone(), l }
            }
        }
    }

    /// Telt vanaf `pos` bij `l` en `r` op. `stopping`: uitfaden binnen deze buffer.
    /// Geeft de nieuwe plek, of None als het stuk klaar is. Geen allocatie: dit
    /// draait in de audiothread.
    pub fn render(&self, pos: u64, stopping: bool, fade: u64, l: &mut [f32], r: &mut [f32]) -> Option<u64> {
        let len = self.l.len() as u64;
        let fade = fade.max(1);
        for i in 0..l.len() {
            let idx = pos + i as u64;
            if idx >= len || (stopping && i as u64 >= fade) {
                return None;
            }
            let mut g = 1f32.min(idx as f32 / fade as f32).min((len - idx) as f32 / fade as f32);
            if stopping {
                g *= 1.0 - i as f32 / fade as f32;
            }
            l[i] += self.l[idx as usize] * g;
            r[i] += self.r[idx as usize] * g;
        }
        let next = pos + l.len() as u64;
        if next >= len { None } else { Some(next) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("ohmydaw-capture-{name}-{}", std::process::id()))
    }

    /// Drie ingangen; kanaal 1 telt op (frame-nummer / 1e6), zodat je ziet welk monster waar staat.
    fn feed(c: &Capture, from: u64, n: u64) {
        let mut data = vec![];
        for f in from..from + n {
            data.extend_from_slice(&[0.5, f as f32 / 1e6, -0.25]);
        }
        c.write(&data, 3);
    }

    #[test]
    fn segmenten_rollen_en_oude_gaan_weg() {
        let d = dir("roll");
        // Segmenten van 100 monsters, 250 bewaren (samplerate 100 voor kleine getallen).
        let c = Capture::with_segment(100, 100);
        c.set(&d, vec![1], 3).unwrap();
        {
            let mut g = c.inner.lock().unwrap();
            g.keep = 250;
        }
        feed(&c, 0, 1000);
        let g = c.inner.lock().unwrap();
        assert_eq!(g.total, 1000);
        // Het jongste segment loopt nog; samen bewaren ze minstens 250 monsters.
        let oldest = g.segs.front().unwrap().start;
        assert!(oldest <= 750 && oldest >= 600, "oudste {oldest}");
        let files = std::fs::read_dir(&d).unwrap().count();
        assert_eq!(files, g.segs.len());
        drop(g);
        drop(c);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn stuk_over_een_segmentgrens_zonder_gat() {
        let d = dir("export");
        let c = Capture::with_segment(1000, 100);
        c.set(&d, vec![1], 60).unwrap();
        // In onregelmatige brokken, ook met een halve frame aan het eind.
        let mut data = vec![];
        for f in 0..350u64 {
            data.extend_from_slice(&[0.5, f as f32 / 1e6, -0.25]);
        }
        c.write(&data[..200], 3);
        c.write(&data[200..701], 3);
        c.write(&data[701..], 3);
        let out = d.join("uit.wav");
        let e = c.export(80, 230, &[1], &out).unwrap();
        assert_eq!((e.from, e.frames), (80, 150));
        let got = crate::engine::extract(&out, &[0], 0, 150).unwrap();
        for (i, v) in got[0].iter().enumerate() {
            assert!((v - (80 + i) as f32 / 1e6).abs() < 1e-9, "monster {i}: {v}");
        }
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn kanaal_dat_niet_meeliep_is_stil_en_pieken_per_hop() {
        let d = dir("chan");
        let c = Capture::with_segment(1000, 100);
        c.set(&d, vec![0], 60).unwrap();
        feed(&c, 0, 50);
        c.set(&d, vec![0, 2], 60).unwrap();
        feed(&c, 50, 50);
        let out = d.join("uit.wav");
        c.export(0, 100, &[0, 2], &out).unwrap();
        let got = crate::engine::extract(&out, &[0, 1], 0, 100).unwrap();
        assert!(got[0].iter().all(|v| (*v - 0.5).abs() < 1e-9));
        assert!(got[1][..50].iter().all(|v| *v == 0.0));
        assert!(got[1][50..].iter().all(|v| (*v + 0.25).abs() < 1e-9));
        // 1000 Hz: een piek per 10 monsters; 0.5 wordt sqrt(0.5)*255.
        let p = c.peaks(0);
        assert_eq!(p.peaks.len(), 10);
        assert_eq!(p.peaks[0], (0.5f32.sqrt() * 255.0).round() as u8);
        assert_eq!(c.peaks(7).peaks.len(), 3);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn uitzetten_gooit_alles_weg() {
        let d = dir("off");
        let c = Capture::with_segment(1000, 100);
        c.set(&d, vec![1], 60).unwrap();
        feed(&c, 0, 300);
        assert!(std::fs::read_dir(&d).unwrap().count() >= 3);
        assert!(!c.set(&d, vec![1], 0).unwrap());
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 0);
        assert_eq!(c.peaks(0).total, 0);
        let _ = std::fs::remove_dir_all(&d);
    }
    #[test]
    fn audition_plays_with_fades_and_stops() {
        let a = Audition::from_channels(100, vec![vec![1.0; 1000]]);
        assert_eq!(a.from, 100);
        let fade = 10;
        let mut l = vec![0f32; 256];
        let mut r = vec![0f32; 256];
        let p = a.render(0, false, fade, &mut l, &mut r).unwrap();
        assert_eq!(p, 256);
        assert_eq!(l[0], 0.0); // inzetten zonder tik
        assert!((l[5] - 0.5).abs() < 1e-6);
        assert_eq!(l[100], 1.0);
        assert_eq!(l, r); // mono in het midden
        // Doorspelen tot het eind: klaar, en het laatste monster is uitgefaded.
        let mut pos = Some(p);
        let mut last = vec![];
        while let Some(at) = pos {
            l.fill(0.0);
            r.fill(0.0);
            pos = a.render(at, false, fade, &mut l, &mut r);
            last = l.clone();
        }
        // 1000 = 3*256 + 232: de laatste buffer heeft 232 monsters, de rest stil.
        assert!(last[231] > 0.0 && last[231] < 0.2);
        assert_eq!(last[232], 0.0);
        // Stoppen fadet binnen deze buffer uit en is dan klaar.
        l.fill(0.0);
        r.fill(0.0);
        assert_eq!(a.render(300, true, fade, &mut l, &mut r), None);
        assert_eq!(l[0], 1.0);
        assert!(l[9] > 0.0 && l[9] < 0.2);
        assert_eq!(l[10], 0.0);
    }

    #[test]
    fn audition_stereo_and_many_channels() {
        let a = Audition::from_channels(0, vec![vec![0.5; 4], vec![-0.5; 4]]);
        assert_eq!(a.l, vec![0.5; 4]);
        assert_eq!(a.r, vec![-0.5; 4]);
        let b = Audition::from_channels(0, vec![vec![1.0; 4], vec![1.0; 4], vec![1.0; 4], vec![1.0; 4]]);
        assert!((b.l[0] - 2.0).abs() < 1e-6);
        assert_eq!(b.l, b.r);
    }
}
