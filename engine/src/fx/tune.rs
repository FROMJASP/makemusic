//! Toonhoogtecorrectie (docs/pitchcorrect.md), zoals Auto-Tune en Pitch Correction in Logic. Dezelfde rekensom staat
//! in src/lib/tuneFx.ts (AudioWorklet voor de mixer en de export), regel voor regel in f64, zodat `verify:parity` de
//! motor en de export gelijk houdt. Geen allocatie na `new`: alles in vaste buffers.
//!
//! 1. Toonhoogte met YIN (de Cheveigné en Kawahara 2002) op links plus rechts: elke `HOP` monsters een venster van `WIN`.
//!    Alleen optellen en vermenigvuldigen in de beslissingen, zodat motor en browser hetzelfde kiezen.
//! 2. Doel: de dichtstbijzijnde toon van de toonladder, de verhouding gladgemaakt met de snelheid.
//! 3. Verschuiven met twee leeskoppen in een vertraaglijn met een Hann-venster (samen 1). Het venster is twee perioden
//!    van de gevonden toon en verandert alleen als een kop stil is.

/// Om de zoveel monsters een nieuwe meting.
pub const HOP: usize = 256;
/// Venster van de meting.
pub const WIN: usize = 512;
/// Geheugen van de meting (macht van twee).
const ANA: usize = 2048;
/// Vertraaglijn van het verschuiven (macht van twee).
const RING: usize = 4096;
/// YIN-drempel.
const THRESHOLD: f64 = 0.15;
/// Onder deze gemiddelde energie geen toon (ongeveer -70 dBFS).
const QUIET: f64 = 1e-7;

/// De tonen van een toonladder vanaf de grondtoon: 0 chromatisch, 1 majeur, 2 mineur (natuurlijk).
fn in_scale(scale: f64, step: i64) -> bool {
    let s = step.rem_euclid(12);
    match scale.round() as i64 {
        1 => matches!(s, 0 | 2 | 4 | 5 | 7 | 9 | 11),
        2 => matches!(s, 0 | 2 | 3 | 5 | 7 | 8 | 10),
        _ => true,
    }
}

/// De toon (MIDI, met breuk) waar `m` heen moet: de dichtstbijzijnde van de toonladder op grondtoon `key`.
pub fn target_note(m: f64, key: f64, scale: f64) -> f64 {
    let k = key.round() as i64;
    let c = m.round() as i64;
    let mut best = c as f64;
    let mut dist = f64::INFINITY;
    for n in (c - 3)..=(c + 3) {
        if in_scale(scale, n - k) {
            let d = (n as f64 - m).abs();
            if d < dist - 1e-12 {
                dist = d;
                best = n as f64;
            }
        }
    }
    best
}

pub struct Tune {
    sr: f64,
    min_tau: usize,
    max_tau: usize,
    ana: Box<[f64; ANA]>,
    ana_pos: usize,
    count: usize,
    d: Box<[f64; ANA]>,
    ring_l: Box<[f64; RING]>,
    ring_r: Box<[f64; RING]>,
    w: usize,
    phi: f64,
    win: [f64; 2],
    /// Laatst gevonden periode in monsters.
    period: f64,
    ratio: f64,
    step: f64,
}

impl Tune {
    pub fn new(sample_rate: u32) -> Tune {
        let sr = sample_rate.max(1) as f64;
        let min_tau = ((sr / 1000.0).floor() as usize).max(2);
        let max_tau = ((sr / 70.0).ceil() as usize).min(ANA - WIN - 2);
        let period = sr / 200.0;
        Tune {
            sr,
            min_tau,
            max_tau,
            ana: Box::new([0.0; ANA]),
            ana_pos: 0,
            count: 0,
            d: Box::new([0.0; ANA]),
            ring_l: Box::new([0.0; RING]),
            ring_r: Box::new([0.0; RING]),
            w: 0,
            phi: 0.0,
            win: [2.0 * period, 2.0 * period],
            period,
            ratio: 1.0,
            step: 0.0,
        }
    }

    pub fn reset(&mut self) {
        *self = Tune::new(self.sr as u32);
    }

    /// De periode in monsters van het nieuwste venster, of None (te zacht, geen duidelijke toon).
    fn detect(&mut self) -> Option<f64> {
        let need = WIN + self.max_tau;
        let start = (self.ana_pos + ANA - need) % ANA;
        let x = |i: usize| self.ana[(start + i) % ANA];
        let mut energy = 0.0;
        for j in 0..WIN {
            let v = x(j);
            energy += v * v;
        }
        if energy / WIN as f64 <= QUIET {
            return None;
        }
        // Verschilfunctie en de gecumuleerde normalisatie.
        let mut sum = 0.0;
        self.d[0] = 1.0;
        for tau in 1..=self.max_tau {
            let mut acc = 0.0;
            for j in 0..WIN {
                let diff = x(j) - x(j + tau);
                acc += diff * diff;
            }
            sum += acc;
            self.d[tau] = if sum > 0.0 { acc * tau as f64 / sum } else { 1.0 };
        }
        let mut tau = self.min_tau;
        while tau < self.max_tau {
            if self.d[tau] < THRESHOLD {
                while tau + 1 < self.max_tau && self.d[tau + 1] < self.d[tau] {
                    tau += 1;
                }
                let (a, b, c) = (self.d[tau - 1], self.d[tau], self.d[tau + 1]);
                let den = a - 2.0 * b + c;
                let shift = if den != 0.0 { ((a - c) / (2.0 * den)).clamp(-1.0, 1.0) } else { 0.0 };
                return Some(tau as f64 + shift);
            }
            tau += 1;
        }
        None
    }

    fn read(ring: &[f64; RING], w: usize, delay: f64) -> f64 {
        // `w` is waar het volgende monster komt; het nieuwste staat op w - 1.
        let pos = w as f64 - 1.0 - delay;
        let base = pos.floor();
        let frac = pos - base;
        let i0 = (base as i64).rem_euclid(RING as i64) as usize;
        let i1 = (i0 + 1) % RING;
        ring[i0] + (ring[i1] - ring[i0]) * frac
    }

    /// Eén monster. `key` 0 tot 11, `scale` 0/1/2, `speed` in ms, `amount` in procent.
    pub fn tick(&mut self, l: f64, r: f64, key: f64, scale: f64, speed: f64, amount: f64) -> (f64, f64) {
        self.ana[self.ana_pos] = (l + r) * 0.5;
        self.ana_pos = (self.ana_pos + 1) % ANA;
        self.count += 1;
        if self.count >= HOP {
            self.count = 0;
            let found = self.detect();
            let goal = match found {
                Some(p) => {
                    self.period = p;
                    let m = 69.0 + 12.0 * (self.sr / p / 440.0).log2();
                    let t = target_note(m, key, scale);
                    ((t - m) * amount.clamp(0.0, 100.0) / 100.0 / 12.0).exp2()
                }
                None => 1.0,
            };
            // De snelheid: eerste orde per stap; 0 ms is meteen.
            let k = if speed <= 0.0 { 1.0 } else { 1.0 - (-(HOP as f64) / (speed * 0.001 * self.sr)).exp() };
            let next = self.ratio + (goal - self.ratio) * k;
            self.step = (next - self.ratio) / HOP as f64;
        }
        self.ratio += self.step;

        self.ring_l[self.w] = l;
        self.ring_r[self.w] = r;
        self.w = (self.w + 1) % RING;

        let mut out = (0.0, 0.0);
        for k in 0..2 {
            let ph = (self.phi + 0.5 * k as f64).fract();
            let delay = ph * self.win[k];
            let g = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * ph).cos();
            out.0 += g * Self::read(&self.ring_l, self.w, delay);
            out.1 += g * Self::read(&self.ring_r, self.w, delay);
        }

        // Verder draaien: sneller dan het geluid zakt de toon, langzamer stijgt hij. Een kop die rond gaat (stil) krijgt
        // de lengte van nu: twee perioden.
        let before = self.phi;
        let avg = 0.5 * (self.win[0] + self.win[1]);
        let raw = before + (1.0 - self.ratio) / avg;
        let fresh = (2.0 * self.period).clamp(2.0 * self.min_tau as f64, (RING / 2) as f64);
        // Een kop gaat rond als zijn fase over een hele waarde springt; de stap is altijd kleiner dan een halve ronde.
        if raw.floor() != before.floor() {
            self.win[0] = fresh;
        }
        if (raw + 0.5).floor() != (before + 0.5).floor() {
            self.win[1] = fresh;
        }
        let phi = raw.rem_euclid(1.0);
        self.phi = phi;
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48000;

    /// Toonhoogte van een stuk met dezelfde meting (gemiddeld over de vensters), in Hz.
    fn pitch_of(x: &[f64]) -> f64 {
        let mut t = Tune::new(SR);
        let mut sum = 0.0;
        let mut n = 0.0;
        for (i, v) in x.iter().enumerate() {
            t.ana[t.ana_pos] = *v;
            t.ana_pos = (t.ana_pos + 1) % ANA;
            if i > WIN + t.max_tau && i % HOP == 0 {
                if let Some(p) = t.detect() {
                    sum += SR as f64 / p;
                    n += 1.0;
                }
            }
        }
        sum / n
    }

    fn run(freq: f64, key: f64, scale: f64, speed: f64, amount: f64) -> Vec<f64> {
        let mut t = Tune::new(SR);
        let n = SR as usize * 2;
        let mut out = Vec::with_capacity(n);
        for i in 0..n {
            let v = 0.4 * (2.0 * std::f64::consts::PI * freq * i as f64 / SR as f64).sin();
            let (a, _) = t.tick(v, v, key, scale, speed, amount);
            out.push(a);
        }
        out
    }

    #[test]
    fn doel_in_de_toonladder() {
        // 61,4 (C# plus 40 cent) in C majeur: C# hoort er niet bij, D (62) is dichterbij dan C (60).
        assert_eq!(target_note(61.4, 0.0, 1.0), 62.0);
        assert_eq!(target_note(61.4, 0.0, 0.0), 61.0);
        // A mineur (grondtoon 9): G# (68) niet, dus 67,6 gaat naar G (67).
        assert_eq!(target_note(67.6, 9.0, 2.0), 67.0);
    }

    #[test]
    fn de_meting_klopt() {
        let x: Vec<f64> = (0..SR as usize).map(|i| (2.0 * std::f64::consts::PI * 220.0 * i as f64 / SR as f64).sin()).collect();
        assert!((pitch_of(&x) - 220.0).abs() < 0.5, "{}", pitch_of(&x));
    }

    #[test]
    fn corrigeert_naar_de_toon() {
        // 30 cent te hoog boven A (440): na correctie op A.
        let f = 440.0 * (0.3f64 / 12.0).exp2();
        let out = run(f, 0.0, 0.0, 0.0, 100.0);
        let p = pitch_of(&out[SR as usize..]);
        let cents = 1200.0 * (p / 440.0).log2();
        assert!(cents.abs() < 5.0, "na correctie nog {cents:.1} cent");
        // Zonder correctie (amount 0) blijft hij te hoog.
        let raw = pitch_of(&run(f, 0.0, 0.0, 0.0, 0.0)[SR as usize..]);
        assert!((1200.0 * (raw / 440.0).log2() - 30.0).abs() < 5.0, "{raw}");
    }

    #[test]
    fn half_corrigeren() {
        let f = 440.0 * (0.4f64 / 12.0).exp2();
        let p = pitch_of(&run(f, 0.0, 0.0, 0.0, 50.0)[SR as usize..]);
        let cents = 1200.0 * (p / 440.0).log2();
        assert!((cents - 20.0).abs() < 5.0, "{cents:.1}");
    }

    #[test]
    fn stilte_blijft_stilte_en_niets_vreemds() {
        let mut t = Tune::new(SR);
        for _ in 0..SR {
            let (a, b) = t.tick(0.0, 0.0, 0.0, 0.0, 20.0, 100.0);
            assert!(a == 0.0 && b == 0.0);
        }
        let out = run(97.0, 3.0, 1.0, 50.0, 100.0);
        assert!(out.iter().all(|v| v.is_finite() && v.abs() < 1.0));
    }
}
