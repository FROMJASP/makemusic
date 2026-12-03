//! Effecten voor stem (voice-over en podcast): een de-esser, een gate/expander en een
//! ruisonderdrukking met een geleerd ruisprofiel (spectrale aftrek).
//!
//! Zelf geschreven. Dezelfde rekensom staat regel voor regel in `src/lib/voiceFx.ts`
//! (AudioWorklet voor de mixer en de export), alles in f64, monster voor monster, dus de
//! blokgrootte maakt niet uit en `verify:parity` vergelijkt ze. De browser rekent altijd
//! stereo (een mono ingang wordt links en rechts gelijk), dus hier ook (`widens`).

use std::f64::consts::PI;

/// Hoe hard een signaal is in dB (nooit min oneindig).
#[inline]
pub fn db(x: f64) -> f64 {
    20.0 * x.max(1e-12).log10()
}

#[inline]
fn undb(d: f64) -> f64 {
    10f64.powf(d / 20.0)
}

/// Een eenpolige volger: na `ms` milliseconden is 63% van de weg afgelegd.
#[inline]
fn coef(ms: f64, sr: f64) -> f64 {
    (-1.0 / (ms.max(0.01) * 0.001 * sr)).exp()
}

/// Hoogdoorlaat (RBJ, Q = 1/wortel 2), directe vorm I.
#[derive(Clone, Copy, Default)]
struct Hp {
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

impl Hp {
    fn set(&mut self, freq: f64, sr: f64) {
        let f = freq.clamp(20.0, 0.45 * sr);
        let w = 2.0 * PI * f / sr;
        let (s, c) = (w.sin(), w.cos());
        let alpha = s / (2.0 * std::f64::consts::FRAC_1_SQRT_2);
        let a0 = 1.0 + alpha;
        self.b0 = (1.0 + c) / 2.0 / a0;
        self.b1 = -(1.0 + c) / a0;
        self.b2 = (1.0 + c) / 2.0 / a0;
        self.a1 = -2.0 * c / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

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
        self.x1 = 0.0;
        self.x2 = 0.0;
        self.y1 = 0.0;
        self.y2 = 0.0;
    }
}

// ---------------------------------------------------------------- de-esser

/// Vaste verhouding van de de-esser boven zijn drempel.
const DEESS_RATIO: f64 = 4.0;

/// Een de-esser: luistert naar het hoge deel (boven `freq`) en maakt het geluid zachter
/// zolang dat boven de drempel komt, hooguit `range` dB (breedband: geen faseverschil
/// tussen een hoog en laag deel, dus geen kleuring buiten de s-klanken).
pub struct DeEsser {
    hp: [Hp; 2],
    freq: f64,
    env: f64,
    att: f64,
    rel: f64,
    sr: f64,
}

impl DeEsser {
    pub fn new(sample_rate: u32) -> DeEsser {
        let sr = sample_rate as f64;
        DeEsser { hp: [Hp::default(); 2], freq: f64::NAN, env: 0.0, att: coef(0.5, sr), rel: coef(60.0, sr), sr }
    }

    pub fn reset(&mut self) {
        self.hp.iter_mut().for_each(Hp::clear);
        self.env = 0.0;
    }

    /// Eén monster (links, rechts) met freq (Hz), drempel (dB) en bereik (dB).
    #[inline]
    pub fn tick(&mut self, l: f64, r: f64, freq: f64, threshold: f64, range: f64) -> (f64, f64) {
        if freq != self.freq {
            self.freq = freq;
            for h in self.hp.iter_mut() {
                h.set(freq, self.sr);
            }
        }
        let hl = self.hp[0].tick(l);
        let hr = self.hp[1].tick(r);
        let lvl = hl.abs().max(hr.abs());
        let k = if lvl > self.env { self.att } else { self.rel };
        self.env = k * self.env + (1.0 - k) * lvl;
        let over = db(self.env) - threshold;
        let g = if over > 0.0 { undb((-over * (1.0 - 1.0 / DEESS_RATIO)).max(-range)) } else { 1.0 };
        (l * g, r * g)
    }
}

// ---------------------------------------------------------------- gate / expander

/// Een expander die met een hoge verhouding een gate is: onder de drempel gaat het
/// geluid (ratio - 1) dB omlaag per dB, hooguit `range` dB. Openen met `attack`, dichtgaan
/// met `release`; de niveaumeter springt omhoog en zakt in 10 ms.
pub struct Gate {
    env: f64,
    g: f64,
    fall: f64,
    sr: f64,
    last: [f64; 2],
    att: f64,
    rel: f64,
}

impl Gate {
    pub fn new(sample_rate: u32) -> Gate {
        let sr = sample_rate as f64;
        Gate { env: 0.0, g: 1.0, fall: coef(10.0, sr), sr, last: [f64::NAN; 2], att: 0.0, rel: 0.0 }
    }

    pub fn reset(&mut self) {
        self.env = 0.0;
        self.g = 1.0;
    }

    /// De versterking voor dit monster (drempel en bereik in dB, attack en release in ms).
    #[inline]
    pub fn gain(&mut self, l: f64, r: f64, threshold: f64, range: f64, ratio: f64, attack: f64, release: f64) -> f64 {
        if attack != self.last[0] || release != self.last[1] {
            self.last = [attack, release];
            self.att = coef(attack, self.sr);
            self.rel = coef(release, self.sr);
        }
        let x = l.abs().max(r.abs());
        self.env = if x > self.env { x } else { self.fall * self.env + (1.0 - self.fall) * x };
        let under = db(self.env) - threshold;
        let target = if under >= 0.0 { 1.0 } else { undb((under * (ratio - 1.0)).max(-range)) };
        let k = if target > self.g { self.att } else { self.rel };
        self.g = k * self.g + (1.0 - k) * target;
        self.g
    }
}

// ---------------------------------------------------------------- ruisonderdrukking

/// Frame en stap van de ruisonderdrukking. Vast, los van de samplerate: een profiel
/// heeft altijd `BINS` waarden.
pub const FRAME: usize = 1024;
pub const HOP: usize = 256;
pub const BINS: usize = FRAME / 2 + 1;
/// Zoveel keer de ruis gaat eraf (meer dan 1 laat minder "muzikale ruis" over).
const OVER: f64 = 2.0;

/// Een vaste FFT van `FRAME` punten (radix 2, iteratief), dezelfde als in voiceFx.ts.
pub struct Fft {
    cos: Vec<f64>,
    sin: Vec<f64>,
    rev: Vec<usize>,
}

impl Fft {
    pub fn new() -> Fft {
        let n = FRAME;
        let bits = n.trailing_zeros();
        Fft {
            cos: (0..n / 2).map(|k| (2.0 * PI * k as f64 / n as f64).cos()).collect(),
            sin: (0..n / 2).map(|k| (2.0 * PI * k as f64 / n as f64).sin()).collect(),
            rev: (0..n).map(|i| i.reverse_bits() >> (usize::BITS - bits)).collect(),
        }
    }

    /// In plaats; `inverse` zonder schalen (dat doet de aanroeper).
    pub fn run(&self, re: &mut [f64], im: &mut [f64], inverse: bool) {
        let n = FRAME;
        for i in 0..n {
            let j = self.rev[i];
            if j > i {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let sign = if inverse { 1.0 } else { -1.0 };
        let mut size = 2;
        while size <= n {
            let half = size / 2;
            let step = n / size;
            let mut start = 0;
            while start < n {
                for k in 0..half {
                    let (wr, wi) = (self.cos[k * step], sign * self.sin[k * step]);
                    let (a, b) = (start + k, start + k + half);
                    let tr = re[b] * wr - im[b] * wi;
                    let ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                }
                start += size;
            }
            size *= 2;
        }
    }
}

impl Default for Fft {
    fn default() -> Self {
        Fft::new()
    }
}

/// Het venster (wortel van Hann, periodiek): voor analyse en synthese, samen Hann.
pub fn window() -> Vec<f64> {
    (0..FRAME).map(|n| (0.5 - 0.5 * (2.0 * PI * n as f64 / FRAME as f64).cos()).sqrt()).collect()
}

/// Een ruisprofiel uit een stuk stilte: per bin de gemiddelde grootte van de frames.
/// Zelfde frames als het effect zelf (venster, stap). Te kort: None.
pub fn learn_profile(x: &[f32]) -> Option<Vec<f64>> {
    if x.len() < FRAME {
        return None;
    }
    let (fft, w) = (Fft::new(), window());
    let mut acc = vec![0.0; BINS];
    let (mut re, mut im) = (vec![0.0; FRAME], vec![0.0; FRAME]);
    let mut frames = 0;
    let mut at = 0;
    while at + FRAME <= x.len() {
        for n in 0..FRAME {
            re[n] = x[at + n] as f64 * w[n];
            im[n] = 0.0;
        }
        fft.run(&mut re, &mut im, false);
        for k in 0..BINS {
            acc[k] += (re[k] * re[k] + im[k] * im[k]).sqrt();
        }
        frames += 1;
        at += HOP;
    }
    Some(acc.into_iter().map(|v| v / frames as f64).collect())
}

/// Spectrale aftrek per kanaal, met het profiel van de ruis. Latentie: `FRAME` monsters.
pub struct Denoise {
    fft: Fft,
    w: Vec<f64>,
    noise: Vec<f64>,
    input: [Vec<f64>; 2],
    out: [Vec<f64>; 2],
    prev: [Vec<f64>; 2],
    re: Vec<f64>,
    im: Vec<f64>,
    pos: usize,
    count: usize,
}

impl Denoise {
    /// Zonder bruikbaar profiel: None (dan gaat het geluid er onveranderd langs).
    pub fn new(profile: Option<&[f64]>) -> Option<Denoise> {
        let p = profile.filter(|p| p.len() == BINS && p.iter().all(|v| v.is_finite()))?;
        Some(Denoise {
            fft: Fft::new(),
            w: window(),
            noise: p.iter().map(|v| v.max(0.0) * OVER).collect(),
            input: [vec![0.0; FRAME], vec![0.0; FRAME]],
            out: [vec![0.0; FRAME], vec![0.0; FRAME]],
            prev: [vec![1.0; BINS], vec![1.0; BINS]],
            re: vec![0.0; FRAME],
            im: vec![0.0; FRAME],
            pos: 0,
            count: 0,
        })
    }

    pub fn reset(&mut self) {
        for c in 0..2 {
            self.input[c].fill(0.0);
            self.out[c].fill(0.0);
            self.prev[c].fill(1.0);
        }
        self.pos = 0;
        self.count = 0;
    }

    /// Eén monster erin, één (FRAME monsters ouder) eruit. `reduce`: hoogstens zoveel dB eraf.
    #[inline]
    pub fn tick(&mut self, l: f64, r: f64, reduce: f64) -> (f64, f64) {
        let p = self.pos;
        self.input[0][p] = l;
        self.input[1][p] = r;
        let yl = self.out[0][p];
        let yr = self.out[1][p];
        self.out[0][p] = 0.0;
        self.out[1][p] = 0.0;
        self.pos = (p + 1) % FRAME;
        self.count += 1;
        if self.count == HOP {
            self.count = 0;
            let floor = undb(-reduce.max(0.0));
            for c in 0..2 {
                self.frame(c, floor);
            }
        }
        (yl, yr)
    }

    fn frame(&mut self, c: usize, floor: f64) {
        let start = self.pos;
        for n in 0..FRAME {
            self.re[n] = self.input[c][(start + n) % FRAME] * self.w[n];
            self.im[n] = 0.0;
        }
        self.fft.run(&mut self.re, &mut self.im, false);
        for k in 0..BINS {
            let mag = (self.re[k] * self.re[k] + self.im[k] * self.im[k]).sqrt();
            let g = (1.0 - self.noise[k] / mag.max(1e-20)).max(floor);
            // Dichtgaan gaat half zo snel als opengaan: minder gepiep in de ruis.
            let prev = self.prev[c][k];
            let g = if g >= prev { g } else { 0.5 * prev + 0.5 * g };
            self.prev[c][k] = g;
            self.re[k] *= g;
            self.im[k] *= g;
            if k > 0 && k < FRAME / 2 {
                self.re[FRAME - k] *= g;
                self.im[FRAME - k] *= g;
            }
        }
        self.fft.run(&mut self.re, &mut self.im, true);
        // Hann met een stap van een kwart telt op tot 2; de inverse FFT schaalt met 1/FRAME.
        let scale = 0.5 / FRAME as f64;
        for n in 0..FRAME {
            self.out[c][(start + n) % FRAME] += self.re[n] * self.w[n] * scale;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(f: f64, a: f64, n: usize, sr: f64) -> Vec<f64> {
        (0..n).map(|i| a * (2.0 * PI * f * i as f64 / sr).sin()).collect()
    }

    #[test]
    fn fft_heen_en_terug_is_hetzelfde() {
        let fft = Fft::new();
        let x: Vec<f64> = (0..FRAME).map(|i| ((i * 7919) % 101) as f64 / 50.0 - 1.0).collect();
        let (mut re, mut im) = (x.clone(), vec![0.0; FRAME]);
        fft.run(&mut re, &mut im, false);
        fft.run(&mut re, &mut im, true);
        for i in 0..FRAME {
            assert!((re[i] / FRAME as f64 - x[i]).abs() < 1e-12);
        }
    }

    #[test]
    fn ruisonderdrukking_met_profiel_nul_geeft_het_geluid_terug_na_een_frame() {
        let mut d = Denoise::new(Some(&vec![0.0; BINS])).unwrap();
        let x = sine(440.0, 0.5, 8000, 48000.0);
        let y: Vec<f64> = x.iter().map(|v| d.tick(*v, *v, 20.0).0).collect();
        for i in 2 * FRAME..x.len() {
            assert!((y[i] - x[i - FRAME]).abs() < 1e-9, "{i}");
        }
    }

    #[test]
    fn ruisonderdrukking_maakt_ruis_zachter_en_laat_een_toon_staan() {
        let mut seed = 1u32;
        let mut rnd = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            (seed >> 8) as f32 / (1u32 << 24) as f32 * 2.0 - 1.0
        };
        let noise: Vec<f32> = (0..48000).map(|_| 0.01 * rnd()).collect();
        let prof = learn_profile(&noise).unwrap();
        let mut d = Denoise::new(Some(&prof)).unwrap();
        let rms = |v: &[f64]| (v.iter().map(|x| x * x).sum::<f64>() / v.len() as f64).sqrt();
        let n2: Vec<f64> = (0..48000).map(|_| 0.01 * rnd() as f64).collect();
        let out: Vec<f64> = n2.iter().map(|v| d.tick(*v, *v, 20.0).0).collect();
        assert!(db(rms(&out[4096..])) < db(rms(&n2)) - 12.0);
        let tone = sine(1000.0, 0.3, 48000, 48000.0);
        let out: Vec<f64> = tone.iter().zip(&n2).map(|(t, n)| d.tick(t + n, t + n, 20.0).0).collect();
        assert!((db(rms(&out[4096..])) - db(rms(&tone))).abs() < 0.5);
    }

    #[test]
    fn gate_gaat_dicht_in_stilte_en_open_bij_geluid() {
        let mut g = Gate::new(48000);
        let mut last = 1.0;
        for _ in 0..48000 {
            last = g.gain(0.0001, 0.0001, -40.0, 30.0, 10.0, 2.0, 100.0);
        }
        assert!((db(last) + 30.0).abs() < 0.1, "{}", db(last));
        for _ in 0..4800 {
            last = g.gain(0.5, 0.5, -40.0, 30.0, 10.0, 2.0, 100.0);
        }
        assert!(db(last) > -0.01);
    }

    #[test]
    fn de_esser_laat_lage_tonen_met_rust_en_dempt_hoge() {
        let mut d = DeEsser::new(48000);
        let rms = |v: &[f64]| (v.iter().map(|x| x * x).sum::<f64>() / v.len() as f64).sqrt();
        let low = sine(200.0, 0.5, 48000, 48000.0);
        let out: Vec<f64> = low.iter().map(|v| d.tick(*v, *v, 6000.0, -30.0, 10.0).0).collect();
        assert!((db(rms(&out[4800..])) - db(rms(&low[4800..]))).abs() < 0.1);
        let high = sine(9000.0, 0.5, 48000, 48000.0);
        let out: Vec<f64> = high.iter().map(|v| d.tick(*v, *v, 6000.0, -30.0, 10.0).0).collect();
        let drop = db(rms(&high[4800..])) - db(rms(&out[4800..]));
        assert!(drop > 8.0 && drop < 10.5, "{drop}");
    }
}
