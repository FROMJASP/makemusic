//! Toonhoogte per noot (stap 2 van docs/pitchcorrect.md), zoals Melodyne en Flex Pitch: de toon van een stuk geluid
//! meten (`pitch_track`) en het stuk opnieuw uitrekenen met een kromme van verhoudingen (`shift_curve`, via
//! `EditOp::PitchCurve` in edit.rs). Offline, dus vrij om te alloceren; geen threads.

/// Zo vaak per seconde een meting op de versie op ongeveer 16 kHz: elke 128 monsters daarvan (8 ms).
const TARGET_SR: f64 = 16000.0;
const HOP_LO: usize = 128;
const WIN_LO: usize = 256;
const THRESHOLD: f64 = 0.15;
const QUIET: f64 = 1e-7;

/// Mono en verlaagd: gemiddelde over de kanalen en over `d` monsters.
fn mono_low(chans: &[Vec<f32>], d: usize) -> Vec<f64> {
    let n = chans.first().map(|c| c.len()).unwrap_or(0) / d;
    let k = (chans.len().max(1) * d) as f64;
    (0..n)
        .map(|i| {
            let mut s = 0.0;
            for c in chans {
                for j in 0..d {
                    s += c[i * d + j] as f64;
                }
            }
            s / k
        })
        .collect()
}

/// YIN op `x[start..]`, venster `win`, tau van `min` tot `max`. De periode in monsters, of None.
fn yin(x: &[f64], start: usize, win: usize, min: usize, max: usize, d: &mut [f64]) -> Option<f64> {
    if start + win + max >= x.len() {
        return None;
    }
    let mut energy = 0.0;
    for j in 0..win {
        energy += x[start + j] * x[start + j];
    }
    if energy / win as f64 <= QUIET {
        return None;
    }
    let mut sum = 0.0;
    d[0] = 1.0;
    for tau in 1..=max {
        let mut acc = 0.0;
        for j in 0..win {
            let diff = x[start + j] - x[start + j + tau];
            acc += diff * diff;
        }
        sum += acc;
        d[tau] = if sum > 0.0 { acc * tau as f64 / sum } else { 1.0 };
    }
    let mut tau = min;
    while tau < max {
        if d[tau] < THRESHOLD {
            while tau + 1 < max && d[tau + 1] < d[tau] {
                tau += 1;
            }
            let (a, b, c) = (d[tau - 1], d[tau], d[tau + 1]);
            let den = a - 2.0 * b + c;
            let shift = if den != 0.0 { ((a - c) / (2.0 * den)).clamp(-1.0, 1.0) } else { 0.0 };
            return Some(tau as f64 + shift);
        }
        tau += 1;
    }
    None
}

/// De toon per stap van een stuk geluid: (seconden per stap, Hz per stap; 0 is geen toon). Stap i meet het venster dat
/// op `i * stap` begint.
pub fn pitch_track(chans: &[Vec<f32>], sr: u32) -> (f64, Vec<f32>) {
    let sr = sr.max(1) as f64;
    let d = ((sr / TARGET_SR).round() as usize).max(1);
    let lo_sr = sr / d as f64;
    let x = mono_low(chans, d);
    let min = ((lo_sr / 1000.0).floor() as usize).max(2);
    let max = (lo_sr / 70.0).ceil() as usize;
    let mut buf = vec![0.0; max + 2];
    let hop_sec = HOP_LO as f64 / lo_sr;
    let steps = x.len() / HOP_LO;
    let out = (0..steps)
        .map(|i| match yin(&x, i * HOP_LO, WIN_LO, min, max, &mut buf) {
            Some(p) => (lo_sr / p) as f32,
            None => 0.0,
        })
        .collect();
    (hop_sec, out)
}

/// Twee leeskoppen in een vertraaglijn met een Hann-venster, zoals Tune (fx/tune.rs), maar met een gegeven verhouding.
struct Shifter {
    ring: Vec<Vec<f64>>,
    w: usize,
    phi: f64,
    win: [f64; 2],
}

const RING: usize = 8192;

impl Shifter {
    fn new(chans: usize, period: f64) -> Shifter {
        Shifter { ring: vec![vec![0.0; RING]; chans], w: 0, phi: 0.0, win: [2.0 * period, 2.0 * period] }
    }
    fn read(&self, c: usize, delay: f64) -> f64 {
        let pos = self.w as f64 - 1.0 - delay;
        let base = pos.floor();
        let frac = pos - base;
        let i0 = (base as i64).rem_euclid(RING as i64) as usize;
        let i1 = (i0 + 1) % RING;
        self.ring[c][i0] + (self.ring[c][i1] - self.ring[c][i0]) * frac
    }
    fn tick(&mut self, x: &mut [f64], ratio: f64, period: f64) {
        for (c, v) in x.iter().enumerate() {
            self.ring[c][self.w] = *v;
        }
        self.w = (self.w + 1) % RING;
        for (c, v) in x.iter_mut().enumerate() {
            let mut o = 0.0;
            for k in 0..2 {
                let ph = (self.phi + 0.5 * k as f64).fract();
                let g = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * ph).cos();
                o += g * self.read(c, ph * self.win[k]);
            }
            *v = o;
        }
        let before = self.phi;
        let avg = 0.5 * (self.win[0] + self.win[1]);
        let raw = before + (1.0 - ratio) / avg;
        let fresh = (2.0 * period).clamp(64.0, (RING / 2) as f64);
        if raw.floor() != before.floor() {
            self.win[0] = fresh;
        }
        if (raw + 0.5).floor() != (before + 0.5).floor() {
            self.win[1] = fresh;
        }
        self.phi = raw.rem_euclid(1.0);
    }
}

/// Het stuk opnieuw uitrekenen met verhouding `ratios[i]` vanaf `i * hop` seconden (lineair ertussen). De vertraging van
/// de leeskoppen wordt teruggeschoven, zodat het geluid op zijn plek blijft. Zonder verandering (alle verhoudingen 1)
/// blijft alles zoals het was.
pub fn shift_curve(data: &mut [Vec<f32>], sr: u32, hop: f64, ratios: &[f32]) {
    if data.is_empty() || ratios.iter().all(|r| (*r - 1.0).abs() < 1e-6) {
        return;
    }
    let srf = sr.max(1) as f64;
    let (phop, track) = pitch_track(data, sr);
    let n = data[0].len();
    let period_at = |i: usize| -> f64 {
        let k = ((i as f64 / srf) / phop) as usize;
        // De laatste gevonden toon tot hier (of 200 Hz aan het begin).
        let mut j = k.min(track.len().saturating_sub(1));
        loop {
            if track.get(j).copied().unwrap_or(0.0) > 0.0 {
                return srf / track[j] as f64;
            }
            if j == 0 {
                return srf / 200.0;
            }
            j -= 1;
        }
    };
    let ratio_at = |i: usize| -> f64 {
        let t = i as f64 / srf / hop.max(1e-9);
        let a = t.floor() as usize;
        let f = t - a as f64;
        let r0 = ratios.get(a).copied().unwrap_or(1.0) as f64;
        let r1 = ratios.get(a + 1).copied().unwrap_or(r0 as f32) as f64;
        r0 + (r1 - r0) * f
    };
    let chans = data.len();
    let mut sh = Shifter::new(chans, period_at(0));
    // De koppen lopen gemiddeld een halve vensterlengte achter: zoveel extra aan het eind meenemen en vooraan weg.
    let lag = (sh.win[0] * 0.5).round() as usize;
    let mut out = vec![vec![0f32; n]; chans];
    let mut x = vec![0.0; chans];
    for i in 0..n + lag {
        for c in 0..chans {
            x[c] = if i < n { data[c][i] as f64 } else { 0.0 };
        }
        let at = i.min(n.saturating_sub(1));
        sh.tick(&mut x, ratio_at(at), period_at(at));
        if i >= lag {
            for c in 0..chans {
                out[c][i - lag] = x[c] as f32;
            }
        }
    }
    for (c, o) in out.into_iter().enumerate() {
        data[c] = o;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48000;

    fn sine(f: f64, secs: f64) -> Vec<Vec<f32>> {
        vec![(0..(SR as f64 * secs) as usize).map(|i| (0.4 * (2.0 * std::f64::consts::PI * f * i as f64 / SR as f64).sin()) as f32).collect()]
    }
    fn mean_hz(t: &[f32]) -> f64 {
        let v: Vec<f64> = t.iter().filter(|x| **x > 0.0).map(|x| *x as f64).collect();
        v.iter().sum::<f64>() / v.len() as f64
    }

    #[test]
    fn meting_per_stap() {
        let (hop, t) = pitch_track(&sine(220.0, 1.0), SR);
        assert!((hop - 0.008).abs() < 1e-9);
        assert!(t.len() > 100);
        assert!((mean_hz(&t[5..]) - 220.0).abs() < 1.0, "{}", mean_hz(&t[5..]));
        // Stilte: geen toon.
        let (_, s) = pitch_track(&[vec![0.0; SR as usize]], SR);
        assert!(s.iter().all(|x| *x == 0.0));
    }

    #[test]
    fn een_halve_toon_omhoog() {
        let mut d = sine(220.0, 1.5);
        let r = (1.0f64 / 12.0).exp2() as f32;
        let (hop, t) = pitch_track(&d, SR);
        shift_curve(&mut d, SR, hop, &vec![r; t.len()]);
        let (_, after) = pitch_track(&d, SR);
        let cents = 1200.0 * (mean_hz(&after[20..after.len() - 20]) / 220.0).log2();
        assert!((cents - 100.0).abs() < 6.0, "{cents:.1}");
    }

    #[test]
    fn niets_veranderen_is_niets() {
        let mut d = sine(300.0, 0.5);
        let before = d.clone();
        shift_curve(&mut d, SR, 0.008, &[1.0; 10]);
        assert_eq!(d, before);
    }

    #[test]
    fn blijft_op_zijn_plek() {
        // Een tik op 0,5 s blijft ongeveer op 0,5 s na een kleine verschuiving (de vertraging is teruggezet).
        let mut d = vec![vec![0f32; SR as usize]];
        for i in 0..2000 {
            d[0][24000 + i] = (0.5 * (2.0 * std::f64::consts::PI * 200.0 * i as f64 / SR as f64).sin()) as f32;
        }
        shift_curve(&mut d, SR, 0.008, &[1.02; 200]);
        let first = d[0].iter().position(|x| x.abs() > 0.01).unwrap();
        assert!((first as i64 - 24000).abs() < 300, "{first}");
    }
}
