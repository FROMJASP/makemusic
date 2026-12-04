//! Chorus, flanger en phaser (docs/modfx.md, effectenlijst stap 3). Dezelfde rekensom staat in src/lib/modFx.ts
//! (AudioWorklet voor de mixer en de export), regel voor regel in f64, zodat `verify:parity` (variant `modfx`) de motor
//! en de export gelijk houdt. Altijd stereo: rechts loopt de LFO een kwart periode voor. Geen allocatie na `new`.

use std::f64::consts::PI;

const TAU: f64 = 2.0 * PI;

/// Een ringbuffer van 60 ms (een macht van twee), per kanaal.
fn ring_size(sr: f64) -> usize {
    let need = (0.06 * sr).ceil() as usize + 4;
    need.next_power_of_two()
}

/// Lezen van `d` monsters terug (d >= 1, het nieuwste monster is w - 1), lineair tussen twee monsters.
fn ring_read(ring: &[f64], w: usize, d: f64) -> f64 {
    let pos = w as f64 - d;
    let base = pos.floor();
    let frac = pos - base;
    let n = ring.len() as i64;
    let i0 = (base as i64).rem_euclid(n) as usize;
    let i1 = (i0 + 1) % ring.len();
    ring[i0] + (ring[i1] - ring[i0]) * frac
}

/// Vertraging met een LFO (chorus en flanger): tussen `delay` en `delay + depth` ms, terugkoppeling van het natte.
pub struct ModDelay {
    sr: f64,
    ring: [Vec<f64>; 2],
    w: usize,
    phase: f64,
}

impl ModDelay {
    pub fn new(sample_rate: u32) -> ModDelay {
        let sr = (sample_rate as f64).max(1.0);
        let n = ring_size(sr);
        ModDelay { sr, ring: [vec![0.0; n], vec![0.0; n]], w: 0, phase: 0.0 }
    }

    pub fn reset(&mut self) {
        for r in &mut self.ring {
            r.fill(0.0);
        }
        self.w = 0;
        self.phase = 0.0;
    }

    fn ch(&mut self, c: usize, x: f64, depth: f64, delay: f64, fb: f64, m: f64) -> f64 {
        let s = (TAU * (self.phase + 0.25 * c as f64)).sin();
        let most = (self.ring[0].len() - 2) as f64;
        let d = (((delay + depth * (0.5 + 0.5 * s)) * self.sr) / 1000.0).max(1.0).min(most);
        let wet = ring_read(&self.ring[c], self.w, d);
        self.ring[c][self.w] = x + fb * wet;
        x * (1.0 - m) + wet * m
    }

    /// Eén monster. Chorus: `feedback` 0.
    #[allow(clippy::too_many_arguments)]
    pub fn tick(&mut self, l: f64, r: f64, rate: f64, depth: f64, delay: f64, feedback: f64, mix: f64) -> (f64, f64) {
        let fb = (feedback / 100.0).max(-0.95).min(0.95);
        let m = (mix / 100.0).max(0.0).min(1.0);
        let a = self.ch(0, l, depth, delay, fb, m);
        let b = self.ch(1, r, depth, delay, fb, m);
        self.w = (self.w + 1) % self.ring[0].len();
        let next = self.phase + rate / self.sr;
        self.phase = next - next.floor();
        (a, b)
    }
}

/// Phaser: 2 tot 8 allpass-trappen van de eerste orde (bilineair); de frequentie zwaait tot twee octaven rond `freq`.
pub struct ModPhaser {
    sr: f64,
    z: [[f64; 8]; 2],
    last: [f64; 2],
    phase: f64,
}

/// Half van nul af, zoals `Math.round` in de browser met het teken eromheen (`mrnd` in modFx.ts).
fn rnd(x: f64) -> f64 {
    if x < 0.0 {
        -(-x + 0.5).floor()
    } else {
        (x + 0.5).floor()
    }
}

impl ModPhaser {
    pub fn new(sample_rate: u32) -> ModPhaser {
        ModPhaser { sr: (sample_rate as f64).max(1.0), z: [[0.0; 8]; 2], last: [0.0; 2], phase: 0.0 }
    }

    pub fn reset(&mut self) {
        self.z = [[0.0; 8]; 2];
        self.last = [0.0; 2];
        self.phase = 0.0;
    }

    fn ch(&mut self, c: usize, x: f64, depth: f64, freq: f64, fb: f64, n: usize, m: f64) -> f64 {
        let s = (TAU * (self.phase + 0.25 * c as f64)).sin();
        let f = (freq * 2f64.powf((2.0 * depth * s) / 100.0)).max(20.0).min(0.45 * self.sr);
        let t = ((PI * f) / self.sr).tan();
        let a = (t - 1.0) / (t + 1.0);
        let mut v = x + fb * self.last[c];
        let z = &mut self.z[c];
        for zk in z.iter_mut().take(n) {
            let y = a * v + *zk;
            *zk = v - a * y;
            v = y;
        }
        self.last[c] = v;
        x * (1.0 - m) + v * m
    }

    #[allow(clippy::too_many_arguments)]
    pub fn tick(&mut self, l: f64, r: f64, rate: f64, depth: f64, freq: f64, feedback: f64, stages: f64, mix: f64) -> (f64, f64) {
        let fb = (feedback / 100.0).max(0.0).min(0.9);
        let m = (mix / 100.0).max(0.0).min(1.0);
        let n = rnd(stages).max(2.0).min(8.0) as usize;
        let a = self.ch(0, l, depth, freq, fb, n, m);
        let b = self.ch(1, r, depth, freq, fb, n, m);
        let next = self.phase + rate / self.sr;
        self.phase = next - next.floor();
        (a, b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn impulse(fx: &mut ModDelay, n: usize, p: [f64; 5]) -> Vec<(f64, f64)> {
        (0..n).map(|i| {
            let x = if i == 0 { 1.0 } else { 0.0 };
            fx.tick(x, x, p[0], p[1], p[2], p[3], p[4])
        }).collect()
    }

    #[test]
    fn chorus_vertraagt_precies() {
        // 10 ms bij 1000 Hz, zonder diepte: de impuls op monster 10; 2,5 ms half op 2 en 3 (zoals verify-modfx.ts).
        let o = impulse(&mut ModDelay::new(1000), 12, [0.0, 0.0, 10.0, 0.0, 100.0]);
        assert_eq!(o[10].0, 1.0);
        assert!(o.iter().enumerate().all(|(i, v)| i == 10 || v.0 == 0.0));
        let o = impulse(&mut ModDelay::new(1000), 5, [0.0, 0.0, 2.5, 0.0, 100.0]);
        assert_eq!((o[2].0, o[3].0), (0.5, 0.5));
    }

    #[test]
    fn lfo_rechts_een_kwart_voor() {
        // Fase 0: links 5 + 2 * 0,5 = 6 ms, rechts 5 + 2 = 7 ms.
        let o = impulse(&mut ModDelay::new(1000), 9, [0.0, 2.0, 5.0, 0.0, 100.0]);
        assert_eq!(o[6].0, 1.0);
        assert!((o[7].1 - 1.0).abs() < 1e-12);
    }

    #[test]
    fn flanger_koppelt_terug() {
        let o = impulse(&mut ModDelay::new(1000), 8, [0.0, 0.0, 2.0, 50.0, 100.0]);
        assert_eq!((o[2].0, o[4].0, o[6].0), (1.0, 0.5, 0.25));
        let o = impulse(&mut ModDelay::new(1000), 6, [0.0, 0.0, 2.0, 200.0, 100.0]);
        assert_eq!(o[4].0, 0.95);
    }

    #[test]
    fn phaser_notch_en_trappen() {
        // Twee trappen op hun frequentie: 180 graden, met mix 50 stilte.
        let sr = 48000;
        let mut fx = ModPhaser::new(sr);
        let mut peak: f64 = 0.0;
        for i in 0..sr as usize {
            let v = (TAU * 1000.0 * i as f64 / sr as f64).sin();
            let (a, _) = fx.tick(v, 0.0, 0.0, 0.0, 1000.0, 0.0, 2.0, 50.0);
            if i > sr as usize / 2 {
                peak = peak.max(a.abs());
            }
        }
        assert!(peak < 1e-6, "{peak}");
        // 12 kHz bij 48 kHz: a = 0, elke trap een monster; 2,5 trappen rekent als 3.
        let mut fx = ModPhaser::new(sr);
        let o: Vec<f64> = (0..4).map(|i| fx.tick(if i == 0 { 1.0 } else { 0.0 }, 0.0, 0.0, 0.0, 12000.0, 0.0, 2.5, 100.0).0).collect();
        assert!((o[3] - 1.0).abs() < 1e-12 && o[0].abs() < 1e-12 && o[1].abs() < 1e-12 && o[2].abs() < 1e-12, "{o:?}");
    }
}
