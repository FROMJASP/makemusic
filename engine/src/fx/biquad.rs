//! Een biquadfilter zoals de BiquadFilterNode van de browser: dezelfde formules
//! voor de coëfficiënten (Chromium, third_party/blink/renderer/platform/audio/
//! biquad.cc, BSD-licentie, zie THIRD-PARTY-LICENSES.md) en dezelfde rekenvolgorde,
//! zodat de motor en de export (Web Audio) hetzelfde klinken.
//!
//! - Frequenties zijn genormaliseerd op de helft van de samplerate.
//! - Q is bij laag- en hoogdoorlaat een resonantie in dB (de standaard van de
//!   browser is 1), bij een piekfilter de gewone Q.
//! - Rekenen in f64, de uitkomst als f32.

use std::f64::consts::PI;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    Lowpass,
    Highpass,
    LowShelf,
    HighShelf,
    Peaking,
    /// Notch (Chromium SetNotchParams): nul op de frequentie, breedte uit Q.
    Notch,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Coefs {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

fn norm(b0: f64, b1: f64, b2: f64, a0: f64, a1: f64, a2: f64) -> Coefs {
    let k = 1.0 / a0;
    Coefs { b0: b0 * k, b1: b1 * k, b2: b2 * k, a1: a1 * k, a2: a2 * k }
}

const PASS: Coefs = Coefs { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0 };

impl Coefs {
    /// Coëfficiënten voor een vorm, met frequentie (Hz), Q en gain (dB) zoals
    /// een AudioParam ze geeft (f32), op samplerate `sr`.
    pub fn new(shape: Shape, freq: f32, q: f32, gain: f32, sr: f64) -> Coefs {
        let f = (freq as f64 / (0.5 * sr)).clamp(0.0, 1.0);
        let q = q as f64;
        let g = gain as f64;
        match shape {
            Shape::Lowpass | Shape::Highpass => {
                let low = shape == Shape::Lowpass;
                if f >= 1.0 {
                    return if low { PASS } else { Coefs { b0: 0.0, ..PASS } };
                }
                if f <= 0.0 {
                    return if low { Coefs { b0: 0.0, ..PASS } } else { PASS };
                }
                let res = 10f64.powf(q / 20.0);
                let theta = PI * f;
                let alpha = theta.sin() / (2.0 * res);
                let cosw = theta.cos();
                let beta = if low { (1.0 - cosw) / 2.0 } else { (1.0 + cosw) / 2.0 };
                let b1 = if low { 2.0 * beta } else { -2.0 * beta };
                norm(beta, b1, beta, 1.0 + alpha, -2.0 * cosw, 1.0 - alpha)
            }
            Shape::LowShelf | Shape::HighShelf => {
                let a = 10f64.powf(g / 40.0);
                let low = shape == Shape::LowShelf;
                if f >= 1.0 {
                    return if low { Coefs { b0: a * a, ..PASS } } else { PASS };
                }
                if f <= 0.0 {
                    return if low { PASS } else { Coefs { b0: a * a, ..PASS } };
                }
                let w0 = PI * f;
                let alpha = 0.5 * w0.sin() * ((a + 1.0 / a) * (1.0 / 1.0 - 1.0) + 2.0).sqrt();
                let k = w0.cos();
                let k2 = 2.0 * a.sqrt() * alpha;
                let (ap, am) = (a + 1.0, a - 1.0);
                if low {
                    norm(
                        a * (ap - am * k + k2),
                        2.0 * a * (am - ap * k),
                        a * (ap - am * k - k2),
                        ap + am * k + k2,
                        -2.0 * (am + ap * k),
                        ap + am * k - k2,
                    )
                } else {
                    norm(
                        a * (ap + am * k + k2),
                        -2.0 * a * (am + ap * k),
                        a * (ap + am * k - k2),
                        ap - am * k + k2,
                        2.0 * (am - ap * k),
                        ap - am * k - k2,
                    )
                }
            }
            Shape::Notch => {
                let q = q.max(0.0);
                if f > 0.0 && f < 1.0 {
                    if q > 0.0 {
                        let w0 = PI * f;
                        let alpha = w0.sin() / (2.0 * q);
                        let k = w0.cos();
                        norm(1.0, -2.0 * k, 1.0, 1.0 + alpha, -2.0 * k, 1.0 - alpha)
                    } else {
                        Coefs { b0: 0.0, ..PASS }
                    }
                } else {
                    PASS
                }
            }
            Shape::Peaking => {
                let a = 10f64.powf(g / 40.0);
                let q = q.max(0.0);
                if f > 0.0 && f < 1.0 {
                    if q > 0.0 {
                        let w0 = PI * f;
                        let alpha = w0.sin() / (2.0 * q);
                        let k = w0.cos();
                        norm(1.0 + alpha * a, -2.0 * k, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * k, 1.0 - alpha / a)
                    } else {
                        Coefs { b0: a * a, ..PASS }
                    }
                } else {
                    PASS
                }
            }
        }
    }
}

/// Eén filter voor één kanaal.
#[derive(Clone, Debug, Default)]
pub struct Biquad {
    pub c: Coefs,
    x1: f64,
    x2: f64,
    y1: f64,
    y2: f64,
}

impl Biquad {
    #[inline]
    pub fn tick(&mut self, x: f32) -> f32 {
        let c = &self.c;
        let x = x as f64;
        let y = c.b0 * x + c.b1 * self.x1 + c.b2 * self.x2 - c.a1 * self.y1 - c.a2 * self.y2;
        self.x2 = self.x1;
        self.x1 = x;
        self.y2 = self.y1;
        self.y1 = y;
        y as f32
    }

    /// Kleine getallen naar nul, anders wordt rekenen met bijna-nul traag.
    pub fn flush(&mut self) {
        for v in [&mut self.x1, &mut self.x2, &mut self.y1, &mut self.y2] {
            if v.abs() < 1e-30 {
                *v = 0.0;
            }
        }
    }

    pub fn reset(&mut self) {
        self.x1 = 0.0;
        self.x2 = 0.0;
        self.y1 = 0.0;
        self.y2 = 0.0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// De versterking van een filter bij frequentie `hz`, in dB, uit de coëfficiënten.
    fn response_db(c: &Coefs, hz: f64, sr: f64) -> f64 {
        let w = 2.0 * PI * hz / sr;
        let (re1, im1) = (w.cos(), -w.sin());
        let (re2, im2) = ((2.0 * w).cos(), -(2.0 * w).sin());
        let nr = c.b0 + c.b1 * re1 + c.b2 * re2;
        let ni = c.b1 * im1 + c.b2 * im2;
        let dr = 1.0 + c.a1 * re1 + c.a2 * re2;
        let di = c.a1 * im1 + c.a2 * im2;
        10.0 * ((nr * nr + ni * ni) / (dr * dr + di * di)).log10()
    }

    #[test]
    fn piekfilter_haalt_zijn_gain_op_zijn_frequentie() {
        // Met de hand: een piekfilter van +6 dB op 1000 Hz geeft daar precies +6 dB,
        // en ver ervandaan (20 Hz) bijna niets.
        let c = Coefs::new(Shape::Peaking, 1000.0, 0.9, 6.0, 48000.0);
        assert!((response_db(&c, 1000.0, 48000.0) - 6.0).abs() < 1e-6);
        assert!(response_db(&c, 20.0, 48000.0).abs() < 0.05);
    }

    #[test]
    fn notch_is_stil_op_zijn_frequentie() {
        // Met de hand: een notch op 1 kHz laat daar niets door, ver ervandaan (10 kHz) vrijwel alles.
        let c = Coefs::new(Shape::Notch, 1000.0, 2.0, 0.0, 48000.0);
        assert!(response_db(&c, 1000.0, 48000.0) < -100.0);
        assert!(response_db(&c, 10000.0, 48000.0).abs() < 0.1);
    }

    #[test]
    fn plankfilters_geven_hun_gain_ver_van_de_knik() {
        // Lage plank +9 dB op 120 Hz: bij 10 Hz bijna +9, bij 10 kHz bijna 0.
        let c = Coefs::new(Shape::LowShelf, 120.0, 1.0, 9.0, 48000.0);
        assert!((response_db(&c, 10.0, 48000.0) - 9.0).abs() < 0.1);
        assert!(response_db(&c, 10000.0, 48000.0).abs() < 0.05);
        // Hoge plank -12 dB op 8 kHz: op de knik de helft (-6 dB), bij 20 kHz bijna -12.
        let c = Coefs::new(Shape::HighShelf, 8000.0, 1.0, -12.0, 48000.0);
        assert!((response_db(&c, 8000.0, 48000.0) + 6.0).abs() < 1e-6);
        assert!((response_db(&c, 22000.0, 48000.0) + 12.0).abs() < 0.5);
    }

    #[test]
    fn hoogdoorlaat_met_q_1_staat_op_de_kantelfrequentie_1_db_hoger() {
        // Q is hier resonantie in dB: Q = 1 geeft op de kantelfrequentie +1 dB
        // (de versterking daar is precies de resonantie).
        let c = Coefs::new(Shape::Highpass, 200.0, 1.0, 0.0, 48000.0);
        assert!((response_db(&c, 200.0, 48000.0) - 1.0).abs() < 1e-6);
        assert!(response_db(&c, 20.0, 48000.0) < -35.0);
        assert!(response_db(&c, 10000.0, 48000.0).abs() < 0.01);
    }
}
