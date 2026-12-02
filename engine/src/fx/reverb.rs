//! De galm: dezelfde zelfgerekende impuls als `impulse` in src/lib/effects.ts
//! (ruis die uitsterft, per kanaal anders), genormaliseerd zoals de
//! ConvolverNode van de browser dat doet (Chromium, platform/audio/reverb.cc),
//! en een convolutie zonder vertraging: de eerste 256 tikken direct, de rest
//! in blokken van 256 via een FFT (gelijke partities, overlap-save).
//!
//! Alles wat groot is (impuls, spectra, FFT-plannen) wordt buiten de
//! audiothread gemaakt; `tick` alloceert niets.

use std::sync::Arc;

use realfft::num_complex::Complex;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};

/// Lengte van de directe kop en van elk blok.
const B: usize = 256;
const BINS: usize = B + 1;

/// De impuls zoals de webkant hem rekent: twee kanalen van `round(size * sr)` monsters.
pub fn impulse(size: f64, tone: f64, sample_rate: u32) -> [Vec<f32>; 2] {
    let sr = sample_rate as f64;
    let n = ((size * sr).round() as usize).max(1);
    let mk = |c: u32| {
        let mut seed: u32 = 0x9e37_79b9u32 ^ c.wrapping_mul(7919);
        let mut rnd = || {
            seed = seed.wrapping_add(0x6d2b_79f5);
            let mut t = seed;
            t = (t ^ (t >> 15)).wrapping_mul(t | 1);
            t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
            ((t ^ (t >> 14)) as f64 / 4_294_967_296.0) * 2.0 - 1.0
        };
        let a = (-2.0 * std::f64::consts::PI * tone / sr).exp();
        let mut y = 0.0f64;
        (0..n)
            .map(|i| {
                y = (1.0 - a) * rnd() + a * y;
                (y * ((-6.9 * i as f64) / n as f64).exp() * 3.0) as f32
            })
            .collect::<Vec<f32>>()
    };
    [mk(0), mk(1)]
}

/// De normalisatie van een ConvolverNode (normalize staat standaard aan):
/// op RMS, -58 dB, en geschaald naar 44,1 kHz.
pub fn normalization(ir: &[Vec<f32>], sample_rate: u32) -> f32 {
    let len = ir[0].len();
    let power: f64 = ir.iter().flat_map(|c| c.iter()).map(|v| (*v as f64) * (*v as f64)).sum();
    let mut power = ((power as f32) / (ir.len() * len) as f32).sqrt();
    if !power.is_finite() || power < 0.000_125 {
        power = 0.000_125;
    }
    let mut scale = 1.0 / power;
    scale *= 10f32.powf(-58.0 * 0.05);
    scale *= 44100.0 / sample_rate as f32;
    scale
}

/// De impulsrespons klaar voor de convolutie: kop en spectra per kanaal.
pub struct Response {
    /// Per uitgang de eerste B tikken, achterstevoren (voor een gewone som).
    head: [Vec<f32>; 2],
    /// Per uitgang de spectra van de blokken na de kop, elk BINS lang.
    parts: [Vec<Complex<f32>>; 2],
    n_parts: usize,
    pub frames: usize,
}

impl Response {
    pub fn new(ir: &[Vec<f32>; 2], scale: f32, fft: &Arc<dyn RealToComplex<f32>>) -> Response {
        let len = ir[0].len();
        let n_parts = len.saturating_sub(1) / B; // blokken na de kop
        let mut scratch = fft.make_scratch_vec();
        let mut buf = fft.make_input_vec();
        let mut spec = fft.make_output_vec();
        let mut head: [Vec<f32>; 2] = [vec![0.0; B], vec![0.0; B]];
        let mut parts: [Vec<Complex<f32>>; 2] = [Vec::with_capacity(n_parts * BINS), Vec::with_capacity(n_parts * BINS)];
        for c in 0..2 {
            for k in 0..B.min(len) {
                head[c][B - 1 - k] = ir[c][k] * scale;
            }
            for j in 1..=n_parts {
                buf.fill(0.0);
                for k in 0..B {
                    let at = j * B + k;
                    if at < len {
                        buf[k] = ir[c][at] * scale;
                    }
                }
                fft.process_with_scratch(&mut buf, &mut spec, &mut scratch).expect("fft");
                parts[c].extend_from_slice(&spec);
            }
        }
        Response { head, parts, n_parts, frames: len }
    }
}

/// De convolutie zelf, voor één of twee ingangen naar twee uitgangen.
pub struct Convolver {
    resp: Response,
    fft: Arc<dyn RealToComplex<f32>>,
    ifft: Arc<dyn ComplexToReal<f32>>,
    /// Per ingang: de laatste B monsters twee keer achter elkaar (voor de kop).
    hist: [Vec<f32>; 2],
    /// Per ingang het lopende blok en het vorige.
    cur: [Vec<f32>; 2],
    prev: [Vec<f32>; 2],
    /// Per ingang de spectra van de laatste blokken (een ring van n_parts).
    fdl: [Vec<Complex<f32>>; 2],
    newest: usize,
    pos: usize,
    /// Per uitgang wat de blokken na de kop bijdragen aan het lopende blok.
    tail: [Vec<f32>; 2],
    // Kladblokken.
    time: Vec<f32>,
    spec: Vec<Complex<f32>>,
    acc: Vec<Complex<f32>>,
    scratch_f: Vec<Complex<f32>>,
    scratch_i: Vec<Complex<f32>>,
}

impl Convolver {
    pub fn new(ir: &[Vec<f32>; 2], scale: f32) -> Convolver {
        let mut planner = RealFftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(2 * B);
        let ifft = planner.plan_fft_inverse(2 * B);
        let resp = Response::new(ir, scale, &fft);
        let n = resp.n_parts.max(1);
        Convolver {
            fdl: [vec![Complex::new(0.0, 0.0); n * BINS], vec![Complex::new(0.0, 0.0); n * BINS]],
            hist: [vec![0.0; 2 * B], vec![0.0; 2 * B]],
            cur: [vec![0.0; B], vec![0.0; B]],
            prev: [vec![0.0; B], vec![0.0; B]],
            tail: [vec![0.0; B], vec![0.0; B]],
            newest: 0,
            pos: 0,
            time: fft.make_input_vec(),
            spec: fft.make_output_vec(),
            acc: fft.make_output_vec(),
            scratch_f: fft.make_scratch_vec(),
            scratch_i: ifft.make_scratch_vec(),
            resp,
            fft,
            ifft,
        }
    }

    pub fn frames(&self) -> usize {
        self.resp.frames
    }

    pub fn reset(&mut self) {
        for c in 0..2 {
            self.hist[c].fill(0.0);
            self.cur[c].fill(0.0);
            self.prev[c].fill(0.0);
            self.tail[c].fill(0.0);
            self.fdl[c].fill(Complex::new(0.0, 0.0));
        }
        self.newest = 0;
        self.pos = 0;
    }

    /// Eén monster: `x` is links (of mono) en rechts; met `stereo` uit geldt
    /// alleen links. Geeft links en rechts terug.
    #[inline]
    pub fn tick(&mut self, xl: f32, xr: f32, stereo: bool) -> (f32, f32) {
        let ins = if stereo { 2 } else { 1 };
        let p = self.pos;
        for s in 0..ins {
            let x = if s == 0 { xl } else { xr };
            self.hist[s][p] = x;
            self.hist[s][p + B] = x;
            self.cur[s][p] = x;
        }
        let mut out = [0f32; 2];
        for (o, v) in out.iter_mut().enumerate() {
            let s = if stereo { o } else { 0 };
            let h = &self.hist[s][p + 1..=p + B];
            let mut sum = 0f32;
            for (a, b) in self.resp.head[o].iter().zip(h) {
                sum += a * b;
            }
            *v = sum + self.tail[o][p];
        }
        self.pos += 1;
        if self.pos == B {
            self.pos = 0;
            self.block(ins, stereo);
        }
        (out[0], out[1])
    }

    /// Een blok is vol: zijn spectrum in de ring, en de bijdrage van alle
    /// blokken na de kop aan het volgende blok uitrekenen.
    fn block(&mut self, ins: usize, stereo: bool) {
        let n = self.resp.n_parts;
        if n == 0 {
            return;
        }
        self.newest = (self.newest + 1) % n;
        for s in 0..ins {
            self.time[..B].copy_from_slice(&self.prev[s]);
            self.time[B..].copy_from_slice(&self.cur[s]);
            std::mem::swap(&mut self.prev[s], &mut self.cur[s]);
            let _ = self.fft.process_with_scratch(&mut self.time, &mut self.spec, &mut self.scratch_f);
            let at = self.newest * BINS;
            self.fdl[s][at..at + BINS].copy_from_slice(&self.spec);
        }
        let norm = 1.0 / (2 * B) as f32;
        for o in 0..2 {
            let s = if stereo { o } else { 0 };
            self.acc.fill(Complex::new(0.0, 0.0));
            for j in 0..n {
                // Blok j na de kop hoort bij het spectrum van j blokken terug.
                let x = ((self.newest + n - j) % n) * BINS;
                let hp = &self.resp.parts[o][j * BINS..(j + 1) * BINS];
                let xs = &self.fdl[s][x..x + BINS];
                for ((a, h), xv) in self.acc.iter_mut().zip(hp).zip(xs) {
                    *a += h * xv;
                }
            }
            // Het eerste en laatste vak van een reëel spectrum zijn reëel.
            self.acc[0].im = 0.0;
            self.acc[BINS - 1].im = 0.0;
            let _ = self.ifft.process_with_scratch(&mut self.acc, &mut self.time, &mut self.scratch_i);
            for k in 0..B {
                self.tail[o][k] = self.time[B + k] * norm;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gewone convolutie, monster voor monster, als waarheid.
    fn direct(x: &[f32], h: &[f32]) -> Vec<f32> {
        (0..x.len()).map(|n| (0..h.len().min(n + 1)).map(|k| x[n - k] as f64 * h[k] as f64).sum::<f64>() as f32).collect()
    }

    #[test]
    fn de_convolutie_is_gelijk_aan_de_gewone_som() {
        // Een impuls van 1000 tikken (kop plus drie blokken plus een stukje) en
        // een ingang van ruis: gelijk aan de som per monster, zonder vertraging.
        let h0: Vec<f32> = (0..1000).map(|i| ((i * 37 % 101) as f32 / 101.0 - 0.5) * (-(i as f32) / 300.0).exp()).collect();
        let h1: Vec<f32> = h0.iter().rev().cloned().collect();
        let x: Vec<f32> = (0..3000).map(|i| ((i * 7919 % 1009) as f32 / 1009.0) - 0.5).collect();
        let mut c = Convolver::new(&[h0.clone(), h1.clone()], 1.0);
        let out: Vec<(f32, f32)> = x.iter().map(|v| c.tick(*v, 0.0, false)).collect();
        let (w0, w1) = (direct(&x, &h0), direct(&x, &h1));
        for n in 0..x.len() {
            assert!((out[n].0 - w0[n]).abs() < 1e-4, "links {n}: {} {}", out[n].0, w0[n]);
            assert!((out[n].1 - w1[n]).abs() < 1e-4, "rechts {n}: {} {}", out[n].1, w1[n]);
        }
    }

    #[test]
    fn de_impuls_is_die_van_de_webkant() {
        // Waarden uit de JavaScript van `impulse` in effects.ts (Node, size 0.3,
        // tone 6000, 48 kHz): 14400 monsters per kanaal.
        let [l, r] = impulse(0.3, 6000.0, 48000);
        assert_eq!(l.len(), 14400);
        for (got, want) in [(l[0], -0.460_635_48), (l[1], -1.495_782_5), (l[1000], -0.558_578_3), (r[0], -1.051_033_4), (r[2], 1.128_901_5), (r[1000], -0.472_707_48)] {
            assert!((got - want).abs() < 1e-6, "{got} {want}");
        }
    }
}
