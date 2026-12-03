//! Luidheid volgens ITU-R BS.1770-4 / EBU R128: momentary (400 ms), short-term (3 s),
//! integrated (met de poorten van -70 LUFS en -10 LU) en true peak (4x overbemonsterd).
//!
//! Zelf geschreven. De K-weging is de filterformule van BS.1770 (hoogschap plus
//! hoogdoorlaat), voor elke samplerate uitgerekend; op 48 kHz zijn het de coëfficiënten
//! uit de norm. Geen allocatie na `new`: de meter draait op de rekenthread.
//! Nagerekend met de testsignalen van EBU Tech 3341 (zie de tests onderaan, en
//! `src/lib/loudness.ts` voor dezelfde meting in de export).

use std::f64::consts::PI;

/// Bakjes van de geschiedenis voor integrated: 0,05 LU van -70 tot +10 LUFS.
const BIN: f64 = 0.05;
const BINS: usize = 1600;
/// Stappen van 100 ms in short-term (3 s).
const SHORT: usize = 30;
/// Overbemonsteren voor true peak: zoveel tikken per fase.
const TAPS: usize = 16;
/// Onder deze waarde (LUFS of dBTP) is er niets gemeten.
pub const NONE: f32 = -200.0;

#[derive(Clone, Copy, Default)]
struct Bq {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    x1: f64,
    x2: f64,
    y1: f64,
    y2: f64,
}

impl Bq {
    #[inline]
    fn tick(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.b1 * self.x1 + self.b2 * self.x2 - self.a1 * self.y1 - self.a2 * self.y2;
        self.x2 = self.x1;
        self.x1 = x;
        self.y2 = self.y1;
        self.y1 = y;
        y
    }

    fn clear(&mut self) {
        (self.x1, self.x2, self.y1, self.y2) = (0.0, 0.0, 0.0, 0.0);
    }
}

/// De twee filters van de K-weging voor samplerate `sr` (hoogschap, dan hoogdoorlaat).
fn k_weighting(sr: f64) -> [Bq; 2] {
    // Hoogschap: +4 dB boven ~1,7 kHz (het hoofd).
    let (f0, g, q) = (1681.974450955533, 3.999843853973347, 0.7071752369554196);
    let k = (PI * f0 / sr).tan();
    let vh = 10f64.powf(g / 20.0);
    let vb = vh.powf(0.4996667741545416);
    let a0 = 1.0 + k / q + k * k;
    let shelf = Bq {
        b0: (vh + vb * k / q + k * k) / a0,
        b1: 2.0 * (k * k - vh) / a0,
        b2: (vh - vb * k / q + k * k) / a0,
        a1: 2.0 * (k * k - 1.0) / a0,
        a2: (1.0 - k / q + k * k) / a0,
        ..Default::default()
    };
    // Hoogdoorlaat rond 38 Hz (RLB).
    let (f0, q) = (38.13547087602444, 0.5003270373238773);
    let k = (PI * f0 / sr).tan();
    let a0 = 1.0 + k / q + k * k;
    let hp = Bq { b0: 1.0, b1: -2.0, b2: 1.0, a1: 2.0 * (k * k - 1.0) / a0, a2: (1.0 - k / q + k * k) / a0, ..Default::default() };
    [shelf, hp]
}

/// De coëfficiënten om `factor` keer over te bemonsteren: per fase `TAPS` tikken
/// (venster-sinc met Blackman-Harris), elke fase opgeteld 1.
fn oversampler(factor: usize) -> Vec<[f64; TAPS]> {
    (0..factor)
        .map(|ph| {
            let mut h = [0.0; TAPS];
            for (i, v) in h.iter_mut().enumerate() {
                let d = i as f64 - (TAPS / 2) as f64 + ph as f64 / factor as f64;
                let sinc = if d.abs() < 1e-12 { 1.0 } else { (PI * d).sin() / (PI * d) };
                let x = (d + (TAPS / 2) as f64) / TAPS as f64;
                let w = 0.35875 - 0.48829 * (2.0 * PI * x).cos() + 0.14128 * (4.0 * PI * x).cos() - 0.01168 * (6.0 * PI * x).cos();
                *v = sinc * w;
            }
            let sum: f64 = h.iter().sum();
            h.map(|v| v / sum)
        })
        .collect()
}

/// Wat de meter nu zegt (LUFS en dBTP; `NONE` = nog niets).
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub momentary: f32,
    pub short: f32,
    pub integrated: f32,
    /// De hoogste true peak sinds het begin.
    pub true_peak: f32,
}

impl Reading {
    pub const EMPTY: Reading = Reading { momentary: NONE, short: NONE, integrated: NONE, true_peak: NONE };
}

/// Eén luidheidsmeter voor een stereosignaal.
pub struct Loudness {
    k: [[Bq; 2]; 2],
    /// Monsters per stap van 100 ms.
    step: usize,
    acc: f64,
    n: usize,
    /// De energie (som van kwadraten, beide kanalen) van de laatste stappen.
    ring: [f64; SHORT],
    steps: u64,
    hist_e: Box<[f64; BINS]>,
    hist_n: Box<[u32; BINS]>,
    abs_e: f64,
    abs_n: u64,
    /// True peak: per kanaal een geschiedenis (dubbel, zodat hij aaneengesloten te lezen is).
    os: Vec<[f64; TAPS]>,
    hist: [[f64; 2 * TAPS]; 2],
    at: usize,
    peak: f64,
    momentary: f64,
    short: f64,
}

/// Van energie per monster (beide kanalen opgeteld) naar LUFS.
#[inline]
pub fn lufs(z: f64) -> f64 {
    -0.691 + 10.0 * z.max(1e-30).log10()
}

impl Loudness {
    pub fn new(sample_rate: u32) -> Loudness {
        let sr = sample_rate as f64;
        let k = k_weighting(sr);
        let factor = if sample_rate < 96000 { 4 } else if sample_rate < 192000 { 2 } else { 1 };
        Loudness {
            k: [k, k],
            step: (sr / 10.0).round() as usize,
            acc: 0.0,
            n: 0,
            ring: [0.0; SHORT],
            steps: 0,
            hist_e: Box::new([0.0; BINS]),
            hist_n: Box::new([0; BINS]),
            abs_e: 0.0,
            abs_n: 0,
            os: oversampler(factor),
            hist: [[0.0; 2 * TAPS]; 2],
            at: 0,
            peak: 0.0,
            momentary: 0.0,
            short: 0.0,
        }
    }

    /// Opnieuw beginnen (een nieuwe meting).
    pub fn reset(&mut self) {
        self.k.iter_mut().flatten().for_each(Bq::clear);
        self.acc = 0.0;
        self.n = 0;
        self.ring = [0.0; SHORT];
        self.steps = 0;
        self.hist_e.fill(0.0);
        self.hist_n.fill(0);
        self.abs_e = 0.0;
        self.abs_n = 0;
        self.hist = [[0.0; 2 * TAPS]; 2];
        self.at = 0;
        self.peak = 0.0;
        self.momentary = 0.0;
        self.short = 0.0;
    }

    /// Een stuk stereo erbij.
    pub fn push(&mut self, l: &[f32], r: &[f32]) {
        for i in 0..l.len().min(r.len()) {
            self.tick(l[i] as f64, r[i] as f64);
        }
    }

    /// `n` monsters stilte erbij.
    pub fn silence(&mut self, n: u64) {
        for _ in 0..n {
            self.tick(0.0, 0.0);
        }
    }

    #[inline]
    fn tick(&mut self, l: f64, r: f64) {
        // True peak.
        let a = self.at;
        for (c, x) in [l, r].into_iter().enumerate() {
            self.hist[c][a] = x;
            self.hist[c][a + TAPS] = x;
            // hist[c][a + 1 + i] is het monster van i stappen terug... de nieuwste staat op a + TAPS.
            let h = &self.hist[c][a + 1..a + 1 + TAPS];
            for ph in &self.os {
                let mut y = 0.0;
                for i in 0..TAPS {
                    // ph[i] hoort bij het monster i stappen terug.
                    y += ph[i] * h[TAPS - 1 - i];
                }
                self.peak = self.peak.max(y.abs());
            }
        }
        self.at = (a + 1) % TAPS;
        // K-weging en energie.
        let mut e = 0.0;
        for (c, x) in [l, r].into_iter().enumerate() {
            let [s, h] = &mut self.k[c];
            let y = h.tick(s.tick(x));
            e += y * y;
        }
        self.acc += e;
        self.n += 1;
        if self.n == self.step {
            self.close_step();
        }
    }

    fn close_step(&mut self) {
        self.ring[(self.steps % SHORT as u64) as usize] = self.acc;
        self.steps += 1;
        self.acc = 0.0;
        self.n = 0;
        let sum = |k: usize| -> f64 { (0..k).map(|j| self.ring[((self.steps - 1 - j as u64) % SHORT as u64) as usize]).sum() };
        let have = self.steps.min(SHORT as u64) as usize;
        self.short = sum(have) / (have * self.step) as f64;
        if self.steps >= 4 {
            let z = sum(4) / (4 * self.step) as f64;
            self.momentary = z;
            let l = lufs(z);
            if l > -70.0 {
                let bin = (((l + 70.0) / BIN) as usize).min(BINS - 1);
                self.hist_e[bin] += z;
                self.hist_n[bin] += 1;
                self.abs_e += z;
                self.abs_n += 1;
            }
        } else {
            self.momentary = sum(have) / (4 * self.step) as f64;
        }
    }

    /// Integrated: het gemiddelde van de blokken boven -70 LUFS en boven 10 LU onder hun gemiddelde.
    pub fn integrated(&self) -> Option<f64> {
        if self.abs_n == 0 {
            return None;
        }
        let rel = lufs(self.abs_e / self.abs_n as f64) - 10.0;
        // Boven het bereik (+10 LUFS) telt het bovenste bakje, waar alles daarboven in zit.
        let from = (((rel + 70.0) / BIN).ceil().max(0.0) as usize).min(BINS - 1);
        let (mut e, mut n) = (0.0, 0u64);
        for b in from..BINS {
            e += self.hist_e[b];
            n += self.hist_n[b] as u64;
        }
        (n > 0).then(|| lufs(e / n as f64))
    }

    pub fn reading(&self) -> Reading {
        let v = |z: f64, ok: bool| if ok && z > 0.0 { lufs(z) as f32 } else { NONE };
        Reading {
            momentary: v(self.momentary, self.steps > 0),
            short: v(self.short, self.steps > 0),
            integrated: self.integrated().map_or(NONE, |v| v as f32),
            true_peak: if self.peak > 0.0 { (20.0 * self.peak.log10()) as f32 } else { NONE },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48000;

    /// Een sinus van 1 kHz, links en rechts gelijk, met topwaarde `dbfs`.
    fn feed(m: &mut Loudness, dbfs: f64, seconds: f64) {
        feed_f(m, 1000.0, dbfs, seconds, 0.0, false);
    }

    fn feed_f(m: &mut Loudness, f: f64, dbfs: f64, seconds: f64, phase: f64, glide: bool) {
        let a = 10f64.powf(dbfs / 20.0);
        let n = (seconds * SR as f64).round() as usize;
        let mut l = vec![0f32; n];
        for (i, v) in l.iter_mut().enumerate() {
            // 20 ms erin glijden: een harde start zou zelf tussen de monsters uitschieten.
            let fade = if glide { (i as f64 / (0.02 * SR as f64)).min(1.0) } else { 1.0 };
            *v = (a * fade * (2.0 * PI * f * i as f64 / SR as f64 + phase).sin()) as f32;
        }
        m.push(&l, &l);
    }

    fn near(got: f32, want: f32, tol: f32) {
        assert!((got - want).abs() <= tol, "kreeg {got}, verwacht {want} ± {tol}");
    }

    // EBU Tech 3341, tabel 1: testsignalen 1 tot en met 5 (stereo, 1 kHz).
    #[test]
    fn tech3341_1_en_2_vaste_toon() {
        for (db, want) in [(-23.0, -23.0), (-33.0, -33.0)] {
            let mut m = Loudness::new(SR);
            feed(&mut m, db, 20.0);
            let r = m.reading();
            near(r.momentary, want, 0.1);
            near(r.short, want, 0.1);
            near(r.integrated, want, 0.1);
        }
    }

    #[test]
    fn tech3341_3_4_5_integrated_met_poorten() {
        let mut m = Loudness::new(SR);
        feed(&mut m, -36.0, 10.0);
        feed(&mut m, -23.0, 60.0);
        feed(&mut m, -36.0, 10.0);
        near(m.reading().integrated, -23.0, 0.1);

        let mut m = Loudness::new(SR);
        for (db, s) in [(-72.0, 10.0), (-36.0, 10.0), (-23.0, 60.0), (-36.0, 10.0), (-72.0, 10.0)] {
            feed(&mut m, db, s);
        }
        near(m.reading().integrated, -23.0, 0.1);

        let mut m = Loudness::new(SR);
        for (db, s) in [(-26.0, 20.0), (-20.0, 20.1), (-26.0, 20.0)] {
            feed(&mut m, db, s);
        }
        near(m.reading().integrated, -23.0, 0.1);
    }

    #[test]
    fn tech3341_short_term_en_momentary_van_toonstoten() {
        // Test 9 (short-term): 1,34 s op -20 en 1,66 s op -30, telkens opnieuw: S = -23.
        let mut m = Loudness::new(SR);
        for _ in 0..5 {
            feed(&mut m, -20.0, 1.34);
            feed(&mut m, -30.0, 1.66);
        }
        near(m.reading().short, -23.0, 0.1);
        // Test 10/11-achtig (momentary): een stoot van 0,4 s op -23 tussen stilte geeft M = -23 aan het eind van de stoot.
        let mut m = Loudness::new(SR);
        feed(&mut m, -200.0, 1.0);
        feed(&mut m, -23.0, 0.4);
        near(m.reading().momentary, -23.0, 0.1);
    }

    #[test]
    fn true_peak_tussen_de_monsters() {
        // Zoals Tech 3341 test 15 tot 18: een sinus van -6 dBFS op fs/4, fs/6 en fs/8 met een
        // fase waarbij de monsters de top missen. True peak moet -6 dBTP zijn (+0,2/-0,4 dB).
        for (f, ph) in [(SR as f64 / 4.0, PI / 4.0), (SR as f64 / 6.0, PI / 3.0), (SR as f64 / 8.0, 3.0 * PI / 8.0), (SR as f64 / 4.0, 0.0)] {
            let mut m = Loudness::new(SR);
            feed_f(&mut m, f, -6.0, 1.0, ph, true);
            let tp = m.reading().true_peak;
            assert!(tp <= -6.0 + 0.2 && tp >= -6.0 - 0.4, "{f} Hz: {tp}");
        }
        // En de monsters van fs/4 met 45 graden liggen echt lager (anders bewijst de test niets).
        let a = 10f64.powf(-6.0 / 20.0) * (PI / 4.0).sin();
        assert!(20.0 * a.log10() < -8.9);
    }

    #[test]
    fn andere_samplerates_meten_hetzelfde() {
        for sr in [44100u32, 96000] {
            let mut m = Loudness::new(sr);
            let a = 10f64.powf(-23.0 / 20.0);
            let l: Vec<f32> = (0..sr as usize * 10).map(|i| (a * (2.0 * PI * 1000.0 * i as f64 / sr as f64).sin()) as f32).collect();
            m.push(&l, &l);
            near(m.reading().integrated, -23.0, 0.1);
        }
    }
}
