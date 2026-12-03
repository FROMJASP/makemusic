//! Transiënten (aanslagen) van een take, voor audio kwantiseren (docs/quantize.md).
//!
//! Zoals Elastic Audio (Pro Tools), Flex (Logic) en Warp (Ableton): eerst per take zoeken waar
//! de aanslagen zitten, daarna zet het scherm warp-markers en de motor rekent per stuk met de
//! stretcher (stretch.rs). Dit gebeurt één keer per take, buiten de audiothread, en wordt naast
//! het bestand bewaard (`<wav>.onsets`, zoals de `.peaks` van een opname); voor een take die
//! alleen in het geheugen staat in de cachemap van de app.
//!
//! Hoe: een detectiefunctie uit de spectrale flux (log-magnitude, alleen wat erbij komt) met een
//! lichte weging naar de hoge kant (high-frequency content), venster 1024, stap 128. Een piek
//! telt als hij boven het gemiddelde van zijn omgeving uitsteekt en de hoogste is binnen 30 ms.
//! Daarna het precieze begin uit het geluid zelf: de omhullende (grootste uitslag van de laatste
//! milliseconde) gaat daar over een vijfde van laag naar piek. Elke aanslag krijgt een sterkte
//! (0 tot 1, ten opzichte van de hardste in de take); het scherm kiest met de gevoeligheid welke
//! het toont. Gemeten nauwkeurigheid in docs/quantize.md (`--example transients`).

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use realfft::RealFftPlanner;
use serde::Serialize;

use crate::arrange::Sample;

/// Verandert het zoeken, hoog dit op: dan worden oude `.onsets`-bestanden niet gebruikt.
pub const VERSION: u32 = 1;

const N: usize = 1024;
const HOP: usize = 128;

/// Eén aanslag: monster in de take en hoe sterk (0 tot 1).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Onset {
    pub frame: u64,
    pub strength: f32,
}

/// De aanslagen in `x` (mono). `sr` voor de tijden (minimale afstand, omhullende).
pub fn detect(x: &[f32], sr: u32) -> Vec<Onset> {
    detect_with(x.len(), sr, |i| x[i])
}

/// Zoals `detect`, maar leest monster voor monster (een take van een uur staat niet in het geheugen).
pub fn detect_with(frames: usize, sr: u32, mut get: impl FnMut(usize) -> f32) -> Vec<Onset> {
    if frames < N {
        return vec![];
    }
    let sr = sr.max(8000) as f64;
    let hops = (frames - N) / HOP + 1;
    let mut planner = RealFftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(N);
    let win: Vec<f32> = (0..N).map(|i| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / N as f64).cos()) as f32).collect();
    let bins = N / 2 + 1;
    // Weging: lage tonen tellen, hoge tellen meer (HFC), boven 16 kHz niets (ruis).
    let top = ((16000.0 / sr) * N as f64).min((bins - 1) as f64) as usize;
    let weight: Vec<f32> = (0..bins).map(|k| if k == 0 || k > top { 0.0 } else { 1.0 + 2.0 * k as f32 / top as f32 }).collect();
    // Log-magnitude: een zachte aanslag telt mee, rekenruis van de FFT (1e-6 van de top) niet.
    const G: f32 = 2000.0 / N as f32;
    let mut ring = vec![0f32; N];
    let mut buf = fft.make_input_vec();
    let mut spec = fft.make_output_vec();
    let mut prev = vec![0f32; bins];
    let mut d = vec![0f32; hops];
    // Monsters lezen we één keer, in volgorde.
    let mut read = 0usize;
    for (h, dv) in d.iter_mut().enumerate() {
        let end = h * HOP + N;
        while read < end {
            ring[read % N] = get(read);
            read += 1;
        }
        let start = h * HOP;
        for i in 0..N {
            buf[i] = ring[(start + i) % N] * win[i];
        }
        let _ = fft.process(&mut buf, &mut spec);
        let mut flux = 0f32;
        for k in 0..bins {
            let m = (1.0 + G * spec[k].norm()).ln();
            let diff = m - prev[k];
            if diff > 0.0 {
                flux += diff * weight[k];
            }
            prev[k] = m;
        }
        *dv = flux;
    }
    // De eerste hop heeft geen voorganger: alles "komt erbij".
    if hops > 1 {
        d[0] = 0.0;
    }
    let peak = d.iter().cloned().fold(0f32, f32::max);
    if peak <= 0.0 {
        return vec![];
    }
    // Drempel: gemiddelde van de omgeving (60 ms terug, 20 ms vooruit) keer 1,4 plus een vloer.
    let back = ((0.06 * sr) as usize / HOP).max(2);
    let ahead = ((0.02 * sr) as usize / HOP).max(1);
    let near = ((0.03 * sr) as usize / HOP).max(1);
    // Vloer: 2% van de hardste, en een vaste ondergrens (een zuivere sinus golft in de
    // verste banden een heel klein beetje; dat is geen aanslag).
    let floor = (peak * 0.02).max(2.0);
    let mut cum = vec![0f64; hops + 1];
    for i in 0..hops {
        cum[i + 1] = cum[i] + d[i] as f64;
    }
    let mut picks: Vec<(usize, f32)> = vec![];
    for h in 1..hops {
        let v = d[h];
        if v <= floor {
            continue;
        }
        let a = h.saturating_sub(back);
        let b = (h + ahead + 1).min(hops);
        let mean = ((cum[b] - cum[a]) / (b - a) as f64) as f32;
        if v < 2.0 * mean + floor {
            continue;
        }
        // De hoogste binnen 30 ms aan beide kanten (gelijk: de eerste).
        let lo = h.saturating_sub(near);
        let hi = (h + near + 1).min(hops);
        if (lo..h).any(|j| d[j] >= v) || (h + 1..hi).any(|j| d[j] > v) {
            continue;
        }
        picks.push((h, ((v - mean) / peak).clamp(0.0, 1.0)));
    }
    // Het precieze begin uit de omhullende rond het venster.
    let hold = ((sr * 0.001) as usize).max(8);
    let mut out: Vec<Onset> = Vec::with_capacity(picks.len());
    let min_gap = (0.03 * sr) as u64;
    for (h, s) in picks {
        let a = (h * HOP).saturating_sub(HOP * 2 + hold);
        let b = (h * HOP + N).min(frames);
        if b <= a + hold {
            continue;
        }
        // Het verschil tussen opeenvolgende monsters: de hoge kant. Een lage toon die nog
        // klinkt (de staart van een kick) golft dan niet mee in de omhullende.
        let mut last = if a > 0 { get(a - 1) } else { 0.0 };
        let xs: Vec<f32> = (a..b)
            .map(|i| {
                let v = get(i);
                let dv = (v - last).abs();
                last = v;
                dv
            })
            .collect();
        let mut env = vec![0f32; xs.len()];
        for i in 0..xs.len() {
            let from = i.saturating_sub(hold - 1);
            env[i] = xs[from..=i].iter().cloned().fold(0f32, f32::max);
        }
        // Waar de omhullende het snelst stijgt (over 2 ms): daar zit de aanslag.
        let rise = ((sr * 0.002) as usize).max(4);
        let mut best = (0usize, f32::MIN);
        for i in rise..env.len() {
            let dv = env[i] - env[i - rise];
            if dv > best.1 {
                best = (i, dv);
            }
        }
        // Piek na die stijging, laagste ervoor; het begin is waar hij over een vijfde gaat.
        let pk_end = (best.0 + rise * 4).min(env.len());
        let pk = env[best.0..pk_end].iter().cloned().fold(0f32, f32::max);
        let low_from = best.0.saturating_sub(rise * 4);
        let low = env[low_from..=best.0].iter().cloned().fold(f32::MAX, f32::min);
        let thr = low + 0.2 * (pk - low);
        let mut i = best.0;
        while i > low_from && env[i - 1] >= thr {
            i -= 1;
        }
        // Een omhullende van de laatste milliseconde stijgt op het eerste harde monster zelf.
        let frame = (a + i) as u64;
        if let Some(last) = out.last_mut() {
            if frame < last.frame + min_gap {
                if s > last.strength {
                    *last = Onset { frame, strength: s };
                }
                continue;
            }
        }
        out.push(Onset { frame, strength: s });
    }
    // Sterkte ten opzichte van de hardste (de sterkste krijgt 1).
    let top = out.iter().map(|o| o.strength).fold(0f32, f32::max);
    if top > 0.0 {
        for o in &mut out {
            o.strength = (o.strength / top).sqrt();
        }
    }
    out
}

/// De aanslagen van een take (mono: links plus rechts).
pub fn of_sample(s: &Sample, sr: u32) -> Vec<Onset> {
    let ch = s.channel_count().clamp(1, 2);
    let mut tap = s.tap(true);
    let frames = s.frames();
    detect_with(frames, sr, |i| (0..ch).map(|c| tap.get(c, i)).sum::<f32>() / ch as f32)
}

fn cache() -> &'static Mutex<HashMap<u64, Arc<Vec<Onset>>>> {
    static C: OnceLock<Mutex<HashMap<u64, Arc<Vec<Onset>>>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

fn dir_slot() -> &'static Mutex<Option<PathBuf>> {
    static D: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();
    D.get_or_init(|| Mutex::new(std::env::var_os("OHMYDAW_ONSET_DIR").map(PathBuf::from)))
}

/// Waar de aanslagen van takes zonder eigen bestand komen (de app: zijn cachemap).
pub fn set_cache_dir(dir: PathBuf) {
    let _ = std::fs::create_dir_all(&dir);
    *dir_slot().lock().unwrap() = Some(dir);
}

/// Hoe vaak er echt gezocht is (tests: de tweede keer komt uit de cache).
pub static SEARCHES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn key(take: &str, s: &Sample, sr: u32) -> u64 {
    let mut h = DefaultHasher::new();
    take.hash(&mut h);
    s.frames().hash(&mut h);
    s.channel_count().hash(&mut h);
    sr.hash(&mut h);
    VERSION.hash(&mut h);
    h.finish()
}

/// Waar het bestand komt: naast de wav (zoals `.peaks`), anders in de cachemap.
fn file_for(take: &str, s: &Sample, sr: u32) -> Vec<PathBuf> {
    let mut out = vec![];
    if let Some(d) = &s.disk {
        let mut p = d.path().as_os_str().to_owned();
        p.push(".onsets");
        out.push(PathBuf::from(p));
    }
    if let Some(dir) = dir_slot().lock().unwrap().clone() {
        out.push(dir.join(format!("{:016x}.onsets", key(take, s, sr))));
    }
    out
}

const MAGIC: &[u8; 4] = b"OMDO";

fn write(path: &Path, frames: u64, sr: u32, list: &[Onset]) -> std::io::Result<()> {
    let mut b = Vec::with_capacity(24 + list.len() * 12);
    b.extend_from_slice(MAGIC);
    b.extend_from_slice(&VERSION.to_le_bytes());
    b.extend_from_slice(&sr.to_le_bytes());
    b.extend_from_slice(&frames.to_le_bytes());
    b.extend_from_slice(&(list.len() as u32).to_le_bytes());
    for o in list {
        b.extend_from_slice(&o.frame.to_le_bytes());
        b.extend_from_slice(&o.strength.to_le_bytes());
    }
    // Atomisch: eerst ernaast, dan hernoemen.
    let tmp = path.with_extension("onsets.tmp");
    std::fs::File::create(&tmp)?.write_all(&b)?;
    std::fs::rename(tmp, path)
}

fn read(path: &Path, frames: u64, sr: u32) -> Option<Vec<Onset>> {
    let mut b = vec![];
    std::fs::File::open(path).ok()?.read_to_end(&mut b).ok()?;
    if b.len() < 24 || &b[0..4] != MAGIC {
        return None;
    }
    let u32_at = |i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap());
    let u64_at = |i: usize| u64::from_le_bytes(b[i..i + 8].try_into().unwrap());
    if u32_at(4) != VERSION || u32_at(8) != sr || u64_at(12) != frames {
        return None;
    }
    let n = u32_at(20) as usize;
    if b.len() != 24 + n * 12 {
        return None;
    }
    Some((0..n).map(|k| Onset { frame: u64_at(24 + k * 12), strength: f32::from_le_bytes(b[32 + k * 12..36 + k * 12].try_into().unwrap()) }).collect())
}

/// De aanslagen van take `take`: uit het geheugen, van schijf, of nu gezocht (en dan bewaard).
/// Niet op de audiothread: leest de hele take.
pub fn get(take: &str, s: &Sample, sr: u32) -> Arc<Vec<Onset>> {
    let k = key(take, s, sr);
    if let Some(v) = cache().lock().unwrap().get(&k) {
        return v.clone();
    }
    let frames = s.frames() as u64;
    let files = file_for(take, s, sr);
    let found = files.iter().find_map(|p| read(p, frames, sr));
    let list = Arc::new(match found {
        Some(v) => v,
        None => {
            SEARCHES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let v = of_sample(s, sr);
            // Naast de wav als dat kan, anders in de cachemap.
            for p in &files {
                if write(p, frames, sr, &v).is_ok() {
                    break;
                }
            }
            v
        }
    });
    cache().lock().unwrap().insert(k, list.clone());
    list
}

/// Zelfgemaakte testsignalen met bekende aanslagen (tests en `--example transients`).
#[doc(hidden)]
pub mod testsig {
    use super::Onset;


    /// Een eenvoudige ruisgenerator met vaste seed (geen crate nodig).
    pub struct Rng(pub u64);
    impl Rng {
        pub fn next(&mut self) -> f32 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            ((self.0 >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0) as f32
        }
    }

    /// Kick, snare en hihat op bekende plekken (met een beetje speling), plus zachte ruis.
    pub fn drums(sr: u32, seconds: f64, seed: u64, noise: f32, dynamics: bool) -> (Vec<f32>, Vec<usize>) {
        let n = (seconds * sr as f64) as usize;
        let mut x = vec![0f32; n];
        let mut rng = Rng(seed);
        for v in x.iter_mut() {
            *v = rng.next() * noise;
        }
        let mut hits = vec![];
        let step = 60.0 / 120.0 / 2.0; // achtsten op 120 bpm
        let mut k = 0;
        let mut t = 0.1;
        while t < seconds - 0.4 {
            let jitter = rng.next() as f64 * 0.012;
            let at = ((t + jitter) * sr as f64) as usize;
            hits.push(at);
            let kind = k % 4;
            // Met dynamiek: elke slag tussen -20 dB en 0 dB.
            let vel = if dynamics { 10f64.powf(-(rng.next() as f64).abs()) } else { 1.0 };
            let len = (0.3 * sr as f64) as usize;
            for i in 0..len.min(n - at) {
                let s = i as f64 / sr as f64;
                let v = match kind {
                    0 => {
                        // Kick: zakkende sinus met een klikje.
                        let f = 50.0 + 100.0 * (-s * 30.0).exp();
                        let ph = 2.0 * std::f64::consts::PI * (50.0 * s + 100.0 * (1.0 - (-s * 30.0).exp()) / 30.0);
                        let _ = f;
                        0.8 * ph.sin() * (-s * 8.0).exp() + 0.2 * rng.next() as f64 * (-s * 400.0).exp()
                    }
                    2 => 0.5 * rng.next() as f64 * (-s * 18.0).exp() + 0.3 * (2.0 * std::f64::consts::PI * 190.0 * s).sin() * (-s * 25.0).exp(),
                    _ => {
                        // Hihat: korte ruis, alleen de hoge kant (verschil van ruis).
                        let a = rng.next() as f64;
                        let b = rng.next() as f64;
                        0.15 * (a - b) * (-s * 60.0).exp()
                    }
                };
                let tail = (len - i) as f64 / (0.05 * sr as f64);
                x[at + i] += (vel * v * tail.min(1.0)) as f32;
            }
            t += step;
            k += 1;
        }
        (x, hits)
    }

    /// Geplukte noten (Karplus-Strong), legato: de vorige klinkt nog als de volgende begint.
    pub fn plucks(sr: u32, seconds: f64, seed: u64) -> (Vec<f32>, Vec<usize>) {
        let n = (seconds * sr as f64) as usize;
        let mut x = vec![0f32; n];
        let mut rng = Rng(seed);
        let freqs = [110.0, 146.8, 196.0, 220.0, 164.8, 246.9, 130.8, 329.6];
        let mut hits = vec![];
        let mut t = 0.15;
        let mut k = 0;
        while t < seconds - 0.6 {
            let at = (t * sr as f64) as usize;
            hits.push(at);
            let p = (sr as f64 / freqs[k % freqs.len()]) as usize;
            let mut line: Vec<f32> = (0..p).map(|_| rng.next() * 0.5).collect();
            let len = (1.2 * sr as f64) as usize;
            for i in 0..len.min(n - at) {
                let j = i % p;
                let v = line[j];
                let nx = line[(j + 1) % p];
                line[j] = 0.996 * 0.5 * (v + nx);
                // Uitklinken in 50 ms (een harde rand zou zelf een aanslag zijn).
                let tail = (len - i) as f32 / (0.05 * sr as f32);
                x[at + i] += v * tail.min(1.0);
            }
            t += 0.28 + 0.1 * (rng.next() as f64).abs();
            k += 1;
        }
        (x, hits)
    }

    /// Hoeveel gevonden, hoeveel te veel, gemiddelde en grootste afwijking (ms).
    pub fn score(found: &[Onset], truth: &[usize], sr: u32, tol_ms: f64) -> (usize, usize, f64, f64) {
        let tol = (tol_ms / 1000.0 * sr as f64) as i64;
        let mut hit = 0;
        let mut sum = 0.0;
        let mut max: f64 = 0.0;
        let mut used = vec![false; found.len()];
        for &t in truth {
            let best = found.iter().enumerate().filter(|(i, _)| !used[*i]).map(|(i, o)| (i, (o.frame as i64 - t as i64).abs())).min_by_key(|x| x.1);
            if let Some((i, d)) = best {
                if d <= tol {
                    used[i] = true;
                    hit += 1;
                    let ms = d as f64 * 1000.0 / sr as f64;
                    sum += ms;
                    max = max.max(ms);
                }
            }
        }
        let extra = used.iter().filter(|u| !**u).count();
        (hit, extra, if hit > 0 { sum / hit as f64 } else { 0.0 }, max)
    }

}

#[cfg(test)]
mod tests {
    use super::testsig::*;
    use super::*;

    const SR: u32 = 48000;

    #[test]
    fn drums_alle_tikken_op_een_milliseconde() {
        let (x, truth) = drums(SR, 8.0, 7, 0.0005, false);
        let found = detect(&x, SR);
        let (hit, extra, mean, max) = score(&found, &truth, SR, 10.0);
        assert_eq!(hit, truth.len(), "gevonden {hit} van {}", truth.len());
        assert_eq!(extra, 0, "te veel: {extra}");
        assert!(mean < 0.5 && max < 1.5, "gemiddeld {mean:.3} ms, hoogstens {max:.3} ms");
    }

    #[test]
    fn plukken_legato() {
        let (x, truth) = plucks(SR, 8.0, 3);
        let found = detect(&x, SR);
        let (hit, extra, mean, max) = score(&found, &truth, SR, 10.0);
        assert_eq!(hit, truth.len(), "gevonden {hit} van {}", truth.len());
        assert!(extra <= 1, "te veel: {extra}");
        assert!(mean < 1.0 && max < 3.0, "gemiddeld {mean:.3} ms, hoogstens {max:.3} ms");
    }

    #[test]
    fn stilte_en_een_sinus_hebben_geen_aanslagen() {
        assert!(detect(&vec![0.0; SR as usize], SR).is_empty());
        let sine: Vec<f32> = (0..SR as usize * 2).map(|i| (0.5 * (2.0 * std::f64::consts::PI * 440.0 * i as f64 / SR as f64).sin()) as f32).collect();
        // Het begin van de sinus mag (een aanslag), daarna niets.
        assert!(detect(&sine, SR).iter().all(|o| o.frame < 2000));
    }

    #[test]
    fn bestand_heen_en_terug_en_cache() {
        let dir = std::env::temp_dir().join(format!("omd-onsets-{}", std::process::id()));
        set_cache_dir(dir.clone());
        let (x, _) = drums(SR, 3.0, 11, 0.0005, false);
        let s = Sample::mem(vec![x]);
        let a = get("proef", &s, SR);
        let n = SEARCHES.load(std::sync::atomic::Ordering::Relaxed);
        cache().lock().unwrap().clear();
        let b = get("proef", &s, SR);
        assert_eq!(SEARCHES.load(std::sync::atomic::Ordering::Relaxed), n, "tweede keer van schijf");
        assert_eq!(*a, *b);
        let _ = std::fs::remove_dir_all(dir);
    }
}
