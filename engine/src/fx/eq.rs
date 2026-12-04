//! De parametrische EQ met acht banden (src/lib/eq.ts): elke band een klok, plank, cut (12 tot 48 dB per octaaf) of
//! notch. Dezelfde trappen als `eqStages` in eq.ts, elk een biquad met de formules van de BiquadFilterNode
//! (biquad.rs), in dezelfde volgorde, met de uitgang als een GainNode erachter. Zo klinken export en motor gelijk
//! (`pnpm verify:parity`, variant eq). Geen allocatie: vaste vakken voor 32 trappen per kanaal.

use super::biquad::{Biquad, Coefs, Shape};
use super::FxPlan;

pub const BANDS: usize = 8;
/// Zes per band (on, type, freq, gain, q, slope) en de uitgang.
pub const PARAMS: usize = BANDS * 6 + 1;
const MAX_STAGES: usize = BANDS * 4;

macro_rules! band {
    ($n:literal, $on:expr, $ty:expr, $f:expr, $q:expr, $sl:expr) => {
        [
            (concat!("b", $n, "on"), $on),
            (concat!("b", $n, "type"), $ty),
            (concat!("b", $n, "freq"), $f),
            (concat!("b", $n, "gain"), 0.0),
            (concat!("b", $n, "q"), $q),
            (concat!("b", $n, "slope"), $sl),
        ]
    };
}

const SQRT1_2: f64 = std::f64::consts::FRAC_1_SQRT_2;

/// De parameters op volgorde met hun standaard (EQ_DEFAULT in eq.ts). Type: 0 klok, 1 lage plank, 2 hoge plank,
/// 3 low cut, 4 high cut, 5 notch.
pub static PARAM_LIST: [(&str, f64); PARAMS] = {
    let b = [
        band!("1", 0.0, 3.0, 30.0, SQRT1_2, 24.0),
        band!("2", 1.0, 1.0, 100.0, 1.0, 12.0),
        band!("3", 1.0, 0.0, 250.0, 1.0, 12.0),
        band!("4", 1.0, 0.0, 1000.0, 1.0, 12.0),
        band!("5", 1.0, 0.0, 2500.0, 1.0, 12.0),
        band!("6", 1.0, 0.0, 6000.0, 1.0, 12.0),
        band!("7", 1.0, 2.0, 10000.0, 1.0, 12.0),
        band!("8", 0.0, 4.0, 18000.0, SQRT1_2, 24.0),
    ];
    let mut out = [("out", 0.0); PARAMS];
    let mut i = 0;
    while i < BANDS {
        let mut j = 0;
        while j < 6 {
            out[i * 6 + j] = b[i][j];
            j += 1;
        }
        i += 1;
    }
    out
};

/// De resonantie in dB van trap `i` van een cut met `m` trappen (`cutResonanceDb` in eq.ts, zelfde rekenvolgorde).
pub fn cut_resonance_db(q: f64, i: usize, m: usize) -> f64 {
    let butter = |i: usize| 1.0 / (2.0 * ((std::f64::consts::PI * (2 * i + 1) as f64) / (4 * m) as f64).cos());
    let ql = if m == 1 {
        q
    } else if i == m - 1 {
        butter(i) * (q / SQRT1_2)
    } else {
        butter(i)
    };
    20.0 * ql.log10()
}

/// De trappen uit de parameters (`eqStages` in eq.ts): (vorm, frequentie, Q, gain), als f32 zoals een AudioParam.
fn stages(p: &[f32; PARAMS], out: &mut [(Shape, f32, f32, f32); MAX_STAGES]) -> usize {
    let mut n = 0;
    for b in 0..BANDS {
        let v = |j: usize| p[b * 6 + j] as f64;
        if v(0) < 0.5 {
            continue;
        }
        let ty = v(1).round().clamp(0.0, 5.0) as u8;
        let (freq, gain, q) = (v(2), v(3), v(4));
        match ty {
            3 | 4 => {
                let m = (v(5) / 12.0).round().clamp(1.0, 4.0) as usize;
                let shape = if ty == 3 { Shape::Highpass } else { Shape::Lowpass };
                for i in 0..m {
                    out[n] = (shape, freq as f32, cut_resonance_db(q, i, m) as f32, 0.0);
                    n += 1;
                }
            }
            0 => {
                out[n] = (Shape::Peaking, freq as f32, q as f32, gain as f32);
                n += 1;
            }
            5 => {
                out[n] = (Shape::Notch, freq as f32, q as f32, 0.0);
                n += 1;
            }
            _ => {
                out[n] = (if ty == 1 { Shape::LowShelf } else { Shape::HighShelf }, freq as f32, q as f32, gain as f32);
                n += 1;
            }
        }
    }
    n
}

/// De vorm (welke trappen): een andere vorm is in de browser een nieuwe keten, dus een lege toestand.
fn shape_of(p: &[f32; PARAMS]) -> [u8; BANDS] {
    std::array::from_fn(|b| {
        let v = |j: usize| p[b * 6 + j] as f64;
        if v(0) < 0.5 {
            return 0;
        }
        let ty = v(1).round().clamp(0.0, 5.0) as u8;
        let m = if ty == 3 || ty == 4 { (v(5) / 12.0).round().clamp(1.0, 4.0) as u8 } else { 1 };
        1 + ty * 4 + (m - 1)
    })
}

pub struct Eq {
    f: [[Biquad; MAX_STAGES]; 2],
    n: usize,
    gain: f32,
    last: [f32; PARAMS],
    shape: [u8; BANDS],
    sr: f64,
    buf: [(Shape, f32, f32, f32); MAX_STAGES],
}

impl Eq {
    pub fn new(sr: f64) -> Eq {
        Eq {
            f: std::array::from_fn(|_| std::array::from_fn(|_| Biquad::default())),
            n: 0,
            gain: 1.0,
            last: [f32::NAN; PARAMS],
            shape: [u8::MAX; BANDS],
            sr,
            buf: [(Shape::Peaking, 0.0, 0.0, 0.0); MAX_STAGES],
        }
    }

    fn set(&mut self, p: [f32; PARAMS]) {
        if p == self.last {
            return;
        }
        self.last = p;
        let shape = shape_of(&p);
        if shape != self.shape {
            self.shape = shape;
            self.reset();
        }
        self.n = stages(&p, &mut self.buf);
        for (i, (s, f, q, g)) in self.buf[..self.n].iter().enumerate() {
            let c = Coefs::new(*s, *f, *q, *g, self.sr);
            self.f[0][i].c = c;
            self.f[1][i].c = c;
        }
        // Zoals een GainNode: de waarde als f32 (`dbGain` in effects.ts).
        self.gain = 10f64.powf(p[PARAMS - 1] as f64 / 20.0) as f32;
    }

    fn params(p: &FxPlan, at: u64) -> [f32; PARAMS] {
        std::array::from_fn(|i| p.at(i, at) as f32)
    }

    pub fn reset(&mut self) {
        for ch in self.f.iter_mut() {
            for b in ch.iter_mut() {
                b.reset();
            }
        }
    }

    pub fn process(&mut self, p: &FxPlan, from: u64, l: &mut [f32], r: &mut [f32], stereo: bool) {
        let chans = if stereo { 2 } else { 1 };
        if !p.moving() {
            self.set(Self::params(p, from));
        }
        for i in 0..l.len() {
            if p.moving() {
                self.set(Self::params(p, from + i as u64));
            }
            for c in 0..chans {
                let x = if c == 0 { &mut l[i] } else { &mut r[i] };
                let mut v = *x;
                for b in self.f[c][..self.n].iter_mut() {
                    v = b.tick(v);
                }
                *x = v * self.gain;
            }
        }
        for ch in self.f.iter_mut() {
            for b in ch[..self.n].iter_mut() {
                b.flush();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn de_lijst_volgt_eq_ts() {
        // Met de hand: band 1 begint bij index 0, band 8 bij 42, de uitgang is de laatste (48).
        assert_eq!(PARAM_LIST[0], ("b1on", 0.0));
        assert_eq!(PARAM_LIST[1], ("b1type", 3.0));
        assert_eq!(PARAM_LIST[2], ("b1freq", 30.0));
        assert_eq!(PARAM_LIST[44], ("b8freq", 18000.0));
        assert_eq!(PARAM_LIST[46].0, "b8q");
        assert_eq!(PARAM_LIST[48], ("out", 0.0));
    }

    #[test]
    fn butterworth_trappen() {
        // Vierde orde (24 dB): Q 0,5412 en 1,3066, dus -5,33 en +2,32 dB resonantie. Eén trap: de Q van de band.
        assert!((cut_resonance_db(SQRT1_2, 0, 2) - 20.0 * 0.541196f64.log10()).abs() < 1e-4);
        assert!((cut_resonance_db(SQRT1_2, 1, 2) - 20.0 * 1.306563f64.log10()).abs() < 1e-4);
        assert!((cut_resonance_db(10f64.powf(1.0 / 20.0), 0, 1) - 1.0).abs() < 1e-12);
    }
}
