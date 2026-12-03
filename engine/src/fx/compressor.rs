//! De compressor van de browser (DynamicsCompressorNode), regel voor regel
//! overgezet uit Chromium (third_party/blink/renderer/platform/audio/
//! dynamics_compressor.cc, BSD-licentie, zie THIRD-PARTY-LICENSES.md), zodat de
//! motor en de export hetzelfde klinken.
//!
//! Hoe hij werkt: altijd twee kanalen uit (een mono-ingang klinkt links en
//! rechts), 6 ms vooruitkijken (het geluid komt 6 ms later), en elke 32 monsters
//! een nieuwe snelheid voor de omhullende. De instellingen gelden per blok van
//! 128 monsters (k-rate in Web Audio). Beide grenzen volgen de tijdbalk, zodat
//! het offline en live op dezelfde monsters valt.

const METERING_RELEASE: f32 = 0.325;
const PRE_DELAY: f32 = 0.006;
const MAX_PRE_DELAY_FRAMES: usize = 1024;
const MAX_PRE_DELAY_MASK: usize = MAX_PRE_DELAY_FRAMES - 1;
const RZ1: f32 = 0.09;
const RZ2: f32 = 0.16;
const RZ3: f32 = 0.42;
const RZ4: f32 = 0.98;
const SAT_RELEASE: f32 = 0.0025;
const PI_2: f32 = std::f32::consts::FRAC_PI_2;

fn a_base() -> f32 {
    0.999_999_999_999_999_8_f32 * RZ1 + 1.843_221_968_432_392_3e-16_f32 * RZ2 - 1.937_339_435_167_642_3e-16_f32 * RZ3 + 8.824_516_011_816_245e-18_f32 * RZ4
}
fn b_base() -> f32 {
    -1.578_832_035_284_588_8_f32 * RZ1 + 2.330_583_703_207_428_6_f32 * RZ2 - 0.914_119_420_484_042_9_f32 * RZ3 + 0.162_367_752_561_203_2_f32 * RZ4
}
fn c_base() -> f32 {
    0.533_414_286_910_642_4_f32 * RZ1 - 1.272_736_789_213_631_f32 * RZ2 + 0.925_885_604_220_751_2_f32 * RZ3 - 0.186_563_101_917_762_26_f32 * RZ4
}
fn d_base() -> f32 {
    0.087_834_631_382_072_34_f32 * RZ1 - 0.169_416_296_792_562_2_f32 * RZ2 + 0.085_880_579_515_952_72_f32 * RZ3 - 0.004_298_914_105_462_83_f32 * RZ4
}
fn e_base() -> f32 {
    -0.042_416_883_008_123_074_f32 * RZ1 + 0.111_569_382_798_760_2_f32 * RZ2 - 0.097_646_763_252_658_72_f32 * RZ3 + 0.028_494_263_462_021_576_f32 * RZ4
}

fn lin_to_db(x: f32) -> f32 {
    20.0 * x.log10()
}
fn db_to_lin(db: f32) -> f32 {
    10f32.powf(0.05 * db)
}
fn finite(x: f32, def: f32) -> f32 {
    if x.is_finite() {
        x
    } else {
        def
    }
}

/// Wat de compressor per blok van 128 krijgt (de AudioParams).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Settings {
    pub threshold: f32,
    pub knee: f32,
    pub ratio: f32,
    /// Seconden.
    pub attack: f32,
    pub release: f32,
}

pub struct Compressor {
    sr: f32,
    pre: [Vec<f32>; 2],
    read: usize,
    write: usize,
    pre_frames: usize,
    detector_average: f32,
    compressor_gain: f32,
    max_attack_diff: f32,
    // De statische curve, alleen opnieuw als de instellingen veranderen.
    ratio: f32,
    slope: f32,
    linear_threshold: f32,
    db_threshold: f32,
    db_knee: f32,
    knee_threshold: f32,
    db_knee_threshold: f32,
    db_yknee_threshold: f32,
    knee: f32,
    // Per blok van 128.
    set: Settings,
    k: f32,
    post_gain: f32,
    attack_frames: f32,
    sat_release_frames: f32,
    rel: [f32; 5],
    // Per stuk van 32.
    envelope_rate: f32,
    scaled_desired: f32,
    started: bool,
}

impl Compressor {
    pub fn new(sample_rate: u32) -> Compressor {
        let sr = sample_rate as f32;
        let pre_frames = ((PRE_DELAY * sr) as usize).min(MAX_PRE_DELAY_FRAMES - 1);
        let _ = METERING_RELEASE;
        Compressor {
            sr,
            pre: [vec![0.0; MAX_PRE_DELAY_FRAMES], vec![0.0; MAX_PRE_DELAY_FRAMES]],
            read: 0,
            write: pre_frames,
            pre_frames,
            detector_average: 0.0,
            compressor_gain: 1.0,
            max_attack_diff: -1.0,
            ratio: -1.0,
            slope: -1.0,
            linear_threshold: -1.0,
            db_threshold: -1.0,
            db_knee: -1.0,
            knee_threshold: -1.0,
            db_knee_threshold: -1.0,
            db_yknee_threshold: -1.0,
            knee: -1.0,
            set: Settings { threshold: -24.0, knee: 30.0, ratio: 12.0, attack: 0.003, release: 0.25 },
            k: 1.0,
            post_gain: 1.0,
            attack_frames: 1.0,
            sat_release_frames: 1.0,
            rel: [0.0; 5],
            envelope_rate: 0.0,
            scaled_desired: 0.0,
            started: false,
        }
    }

    pub fn reset(&mut self) {
        self.detector_average = 0.0;
        self.compressor_gain = 1.0;
        self.max_attack_diff = -1.0;
        for b in self.pre.iter_mut() {
            b.fill(0.0);
        }
        self.read = 0;
        self.write = self.pre_frames;
        self.started = false;
    }

    /// Hoeveel later het geluid uitkomt (het vooruitkijken).
    pub fn latency(&self) -> usize {
        self.pre_frames
    }

    fn knee_curve(&self, x: f32, k: f32) -> f32 {
        if x < self.linear_threshold {
            return x;
        }
        self.linear_threshold + (1.0 - ((-k * (x - self.linear_threshold)) as f64).exp() as f32) / k
    }

    fn saturate(&self, x: f32, k: f32) -> f32 {
        if x < self.knee_threshold {
            return self.knee_curve(x, k);
        }
        let db_x = lin_to_db(x);
        let db_y = self.db_yknee_threshold + self.slope * (db_x - self.db_knee_threshold);
        db_to_lin(db_y)
    }

    fn k_at_slope(&self, desired: f32) -> f32 {
        let db_x = self.db_threshold + self.db_knee;
        let x = db_to_lin(db_x);
        let mut x2 = 1.0f32;
        let mut db_x2 = 0.0f32;
        if !(x < self.linear_threshold) {
            x2 = (x as f64 * 1.001) as f32;
            db_x2 = lin_to_db(x2);
        }
        let (mut min_k, mut max_k, mut k) = (0.1f32, 10000.0f32, 5.0f32);
        let mut slope = 1.0f32;
        for _ in 0..15 {
            if !(x < self.linear_threshold) {
                let db_y = lin_to_db(self.knee_curve(x, k));
                let db_y2 = lin_to_db(self.knee_curve(x2, k));
                slope = (db_y2 - db_y) / (db_x2 - db_x);
            }
            if slope < desired {
                max_k = k;
            } else {
                min_k = k;
            }
            k = (min_k * max_k).sqrt();
        }
        k
    }

    fn static_curve(&mut self, db_threshold: f32, db_knee: f32, ratio: f32) -> f32 {
        if db_threshold != self.db_threshold || db_knee != self.db_knee || ratio != self.ratio {
            self.db_threshold = db_threshold;
            self.linear_threshold = db_to_lin(db_threshold);
            self.db_knee = db_knee;
            self.ratio = ratio;
            self.slope = 1.0 / ratio;
            let k = self.k_at_slope(1.0 / ratio);
            self.db_knee_threshold = db_threshold + db_knee;
            self.knee_threshold = db_to_lin(self.db_knee_threshold);
            self.db_yknee_threshold = lin_to_db(self.knee_curve(self.knee_threshold, k));
            self.knee = k;
        }
        self.knee
    }

    /// Het begin van een blok van 128: nieuwe instellingen.
    fn quantum(&mut self, s: Settings) {
        self.set = s;
        let k = self.static_curve(s.threshold, s.knee, s.ratio);
        self.k = k;
        self.post_gain = (1.0 / self.saturate(1.0, k)).powf(0.6);
        self.attack_frames = s.attack.max(0.001) * self.sr;
        let release_frames = self.sr * s.release;
        self.sat_release_frames = SAT_RELEASE * self.sr;
        self.rel = [
            release_frames * a_base(),
            release_frames * b_base(),
            release_frames * c_base(),
            release_frames * d_base(),
            release_frames * e_base(),
        ];
    }

    /// Het begin van een stuk van 32: de snelheid van de omhullende.
    fn division(&mut self) {
        self.detector_average = finite(self.detector_average, 1.0);
        let desired = self.detector_average;
        let scaled = desired.asin() / PI_2;
        let releasing = scaled > self.compressor_gain;
        let mut diff = if scaled == 0.0 {
            if releasing {
                -1.0
            } else {
                1.0
            }
        } else {
            lin_to_db(self.compressor_gain / scaled)
        };
        if releasing {
            self.max_attack_diff = -1.0;
            diff = finite(diff, -1.0);
            let x = 0.25 * (diff.clamp(-12.0, 0.0) + 12.0);
            let (x2, x3, x4) = (x * x, x * x * x, (x * x) * (x * x));
            let [a, b, c, d, e] = self.rel;
            let frames = a + b * x + c * x2 + d * x3 + e * x4;
            self.envelope_rate = db_to_lin(5.0 / frames);
        } else {
            diff = finite(diff, 1.0);
            if self.max_attack_diff == -1.0 || self.max_attack_diff < diff {
                self.max_attack_diff = diff;
            }
            let eff = self.max_attack_diff.max(0.5);
            let x = 0.25 / eff;
            self.envelope_rate = 1.0 - x.powf(1.0 / self.attack_frames);
        }
        self.scaled_desired = scaled;
    }

    /// Rekent `l` (en `r` als `stereo`) door, in plaats. Monster i ligt op
    /// `from + i` van de tijdbalk; `settings(at)` geeft de instellingen op een
    /// blokgrens. Schrijft altijd twee kanalen.
    pub fn process(&mut self, from: u64, l: &mut [f32], r: &mut [f32], stereo: bool, settings: impl FnMut(u64) -> Settings) {
        self.process_keyed(from, l, r, stereo, None, settings);
    }

    /// Zoals `process`, met een sidechain: de omhullende volgt `key` (links en rechts,
    /// even lang als `l`) in plaats van de ingang zelf. Het geluid zelf komt nog steeds
    /// 6 ms later, zodat de sleutel net zo vooruitkijkt als de ingang zonder sleutel.
    pub fn process_keyed(&mut self, from: u64, l: &mut [f32], r: &mut [f32], stereo: bool, key: Option<(&[f32], &[f32])>, mut settings: impl FnMut(u64) -> Settings) {
        for i in 0..l.len() {
            let at = from + i as u64;
            if at % 128 == 0 || !self.started {
                self.quantum(settings(at));
            }
            if at % 32 == 0 || !self.started {
                self.division();
                self.started = true;
            }
            let src = [l[i], if stereo { r[i] } else { l[i] }];
            let mut input = 0.0f32;
            for (j, s) in src.iter().enumerate() {
                self.pre[j][self.write] = *s;
                input = input.max(s.abs());
            }
            if let Some((kl, kr)) = key {
                input = kl[i].abs().max(kr[i].abs());
            }
            let shaped = self.saturate(input, self.k);
            let attenuation = if input <= 0.0001 { 1.0 } else { shaped / input };
            let db_att = (-lin_to_db(attenuation)).max(2.0);
            let sat_release_rate = db_to_lin(db_att / self.sat_release_frames) - 1.0;
            let rate = if attenuation > self.detector_average { sat_release_rate } else { 1.0 };
            self.detector_average += (attenuation - self.detector_average) * rate;
            self.detector_average = finite(self.detector_average.min(1.0), 1.0);
            if self.envelope_rate < 1.0 {
                self.compressor_gain += (self.scaled_desired - self.compressor_gain) * self.envelope_rate;
            } else {
                self.compressor_gain = (self.compressor_gain * self.envelope_rate).min(1.0);
            }
            let warped = ((PI_2 * self.compressor_gain) as f64).sin() as f32;
            let total = self.post_gain * warped;
            l[i] = self.pre[0][self.read] * total;
            r[i] = self.pre[1][self.read] * total;
            self.read = (self.read + 1) & MAX_PRE_DELAY_MASK;
            self.write = (self.write + 1) & MAX_PRE_DELAY_MASK;
            if (at + 1) % 32 == 0 {
                // Einde van een stuk: bijna-nul wordt nul, zoals in Chromium.
                if self.detector_average.abs() < f32::MIN_POSITIVE {
                    self.detector_average = 0.0;
                }
                if self.compressor_gain.abs() < f32::MIN_POSITIVE {
                    self.compressor_gain = 0.0;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(threshold: f32, ratio: f32) -> Settings {
        Settings { threshold, knee: 0.0, ratio, attack: 0.001, release: 0.08 }
    }

    #[test]
    fn het_geluid_komt_6_ms_later() {
        // 6 ms op 48 kHz is 288 monsters. Een zachte tik (ver onder de drempel) komt daar.
        let mut c = Compressor::new(48000);
        let (mut l, mut r) = (vec![0f32; 600], vec![0f32; 600]);
        l[10] = 0.001;
        c.process(0, &mut l, &mut r, false, |_| s(-6.0, 4.0));
        let at = l.iter().position(|v| v.abs() > 0.0).unwrap();
        assert_eq!(at, 10 + 288);
        // Mono in, twee kanalen uit.
        assert_eq!(l[298], r[298]);
    }

    #[test]
    fn de_sleutel_laat_een_zacht_signaal_duiken() {
        // Een zacht signaal (ver onder de drempel) met een harde sleutel: het duikt. Zonder
        // sleutel blijft het gelijk.
        let n = 48000;
        let sleutel = vec![1.0f32; n];
        let mut c = Compressor::new(48000);
        let (mut l, mut r) = (vec![0.01f32; n], vec![0f32; n]);
        c.process_keyed(0, &mut l, &mut r, false, Some((&sleutel, &sleutel)), |_| s(-30.0, 20.0));
        let mut d = Compressor::new(48000);
        let (mut l2, mut r2) = (vec![0.01f32; n], vec![0f32; n]);
        d.process(0, &mut l2, &mut r2, false, |_| s(-30.0, 20.0));
        assert!(l[n - 100] < l2[n - 100] * 0.2, "{} {}", l[n - 100], l2[n - 100]);
    }

    #[test]
    fn een_hard_signaal_wordt_zachter() {
        // Een blok van 0 dBFS met een drempel van -20 dB en ratio 20: na het
        // aanvallen ligt de uitgang ruim onder de ingang.
        let mut c = Compressor::new(48000);
        let n = 48000;
        let (mut l, mut r) = (vec![1.0f32; n], vec![0f32; n]);
        c.process(0, &mut l, &mut r, false, |_| s(-20.0, 20.0));
        let tail = l[n - 100].abs();
        assert!(tail < 0.5, "{tail}");
    }
}
