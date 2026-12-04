//! Scrubben met snelheid en achteruit (shuttle), stap 9d van docs/regions-ux.md. Het scherm laat de motor een stuk
//! mix rond de muis vooruit rekenen (BounceJob, buiten de audiothread) en zet daarna alleen nog een doel: de plek onder
//! de muis. Een leeskop in de uitgang volgt dat doel met een veer: hoe verder weg, hoe sneller (begrensd), achteruit als
//! het doel achter hem ligt. Stilstand is stil. Geen allocatie, geen slot: de buffer wordt alleen vervangen (ArcSwap) en
//! de toestand van de leeskop leeft in de uitgangs-callback zelf.

/// Een stuk mix om te scrubben, al stereo, vanaf monster `from` van de tijdbalk.
pub struct ScrubBuf {
    pub from: u64,
    pub l: Vec<f32>,
    pub r: Vec<f32>,
}

impl ScrubBuf {
    pub fn empty() -> ScrubBuf {
        ScrubBuf { from: 0, l: vec![], r: vec![] }
    }
    /// Links en rechts achter elkaar (zoals BounceJob::run ze geeft).
    pub fn from_bounce(from: u64, lr: Vec<f32>) -> ScrubBuf {
        let n = lr.len() / 2;
        let mut l = lr;
        let r = l.split_off(n);
        l.truncate(n);
        ScrubBuf { from, l, r }
    }
    /// Lineair tussen twee monsters; buiten het stuk stil.
    fn at(&self, pos: f64) -> (f32, f32) {
        let p = pos - self.from as f64;
        if p < 0.0 || self.l.len() < 2 {
            return (0.0, 0.0);
        }
        let i = p.floor() as usize;
        if i + 1 >= self.l.len() {
            return (0.0, 0.0);
        }
        let f = (p - i as f64) as f32;
        (self.l[i] + (self.l[i + 1] - self.l[i]) * f, self.r[i] + (self.r[i + 1] - self.r[i]) * f)
    }
}

/// Hoe snel de leeskop hoogstens loopt (keer de gewone snelheid).
pub const MAX_RATE: f64 = 4.0;
/// In zoveel seconden haalt de leeskop het doel bij een stilstaande muis (de veer).
pub const CATCH_UP: f64 = 0.06;

/// De leeskop: waar hij is, hoe snel hij gaat en hoe hard hij klinkt. Leeft in de uitgangs-callback.
#[derive(Clone, Copy, Debug)]
pub struct ScrubHead {
    pub pos: f64,
    pub rate: f64,
    gain: f32,
    /// Bij welke scrub-start hij hoort (zie `Scrub::render`).
    pub run: u64,
}

impl ScrubHead {
    pub fn new() -> ScrubHead {
        ScrubHead { pos: 0.0, rate: 0.0, gain: 0.0, run: 0 }
    }

    /// Eén buffer: de leeskop loopt naar `target` (monster van de tijdbalk) en telt wat hij leest bij `l` en `r` op.
    /// `active` uit: uitfaden en stilstaan. Een nieuwe `run` begint op het doel zelf (geen sprong om naartoe te lopen).
    pub fn render(&mut self, buf: &ScrubBuf, target: f64, active: bool, run: u64, sr: u32, l: &mut [f32], r: &mut [f32]) {
        let n = l.len().min(r.len());
        if n == 0 {
            return;
        }
        if run != self.run {
            self.run = run;
            self.pos = target;
            self.rate = 0.0;
        }
        if !active && self.gain <= 0.0 {
            self.rate = 0.0;
            return;
        }
        let sr = sr.max(1) as f64;
        // De gewenste snelheid aan het eind van deze buffer: het verschil in CATCH_UP inhalen, begrensd.
        let want = if active { ((target - self.pos) / (CATCH_UP * sr)).clamp(-MAX_RATE, MAX_RATE) } else { 0.0 };
        let v0 = self.rate;
        // Volume volgt de snelheid (stilstand is stil), zacht bijgestuurd: ongeveer 3 ms.
        let k = (1.0 - (-1.0 / (0.003 * sr)).exp()) as f32;
        for i in 0..n {
            let t = (i + 1) as f64 / n as f64;
            let v = v0 + (want - v0) * t;
            self.pos += v;
            let g_want = if active { (v.abs() * 4.0).min(1.0) as f32 } else { 0.0 };
            self.gain += (g_want - self.gain) * k;
            if self.gain < 1e-5 && !active {
                self.gain = 0.0;
            }
            let (a, b) = buf.at(self.pos);
            l[i] += a * self.gain;
            r[i] += b * self.gain;
        }
        self.rate = want;
    }
}

impl Default for ScrubHead {
    fn default() -> Self {
        ScrubHead::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Een oplopende helling: monster i heeft waarde i / 1e6, zodat je ziet waar de leeskop las.
    fn ramp(from: u64, n: usize) -> ScrubBuf {
        let l: Vec<f32> = (0..n).map(|i| i as f32 / 1e6).collect();
        ScrubBuf { from, r: l.clone(), l }
    }

    #[test]
    fn stilstand_is_stil() {
        let b = ramp(0, 48000);
        let mut h = ScrubHead::new();
        let (mut l, mut r) = (vec![0f32; 256], vec![0f32; 256]);
        h.render(&b, 1000.0, true, 1, 48000, &mut l, &mut r);
        assert!(l.iter().all(|x| x.abs() < 1e-9), "op het doel staan klinkt niet");
    }

    #[test]
    fn vooruit_en_achteruit() {
        let b = ramp(0, 96000);
        let mut h = ScrubHead::new();
        let (mut l, mut r) = (vec![0f32; 256], vec![0f32; 256]);
        h.render(&b, 10000.0, true, 1, 48000, &mut l, &mut r);
        // Doel 2000 verder: hij loopt vooruit, dus de gelezen waarden stijgen.
        for _ in 0..4 {
            l.fill(0.0);
            r.fill(0.0);
            h.render(&b, 12000.0, true, 1, 48000, &mut l, &mut r);
        }
        assert!(h.rate > 0.0 && h.pos > 10000.0);
        assert!(l[255] > l[128] && l[128] > 0.0, "vooruit: oplopend");
        // Nu een doel ver ervoor: achteruit, dalend.
        for _ in 0..4 {
            l.fill(0.0);
            r.fill(0.0);
            h.render(&b, 2000.0, true, 1, 48000, &mut l, &mut r);
        }
        assert!(h.rate < 0.0);
        assert!(l[255] < l[128], "achteruit: dalend");
    }

    #[test]
    fn begrensd_op_max_rate() {
        let b = ramp(0, 480000);
        let mut h = ScrubHead::new();
        let (mut l, mut r) = (vec![0f32; 512], vec![0f32; 512]);
        h.render(&b, 0.0, true, 1, 48000, &mut l, &mut r);
        for _ in 0..20 {
            h.render(&b, 400000.0, true, 1, 48000, &mut l, &mut r);
        }
        assert!((h.rate - MAX_RATE).abs() < 1e-9);
    }

    #[test]
    fn nieuwe_start_springt_naar_het_doel() {
        let b = ramp(0, 48000);
        let mut h = ScrubHead::new();
        let (mut l, mut r) = (vec![0f32; 64], vec![0f32; 64]);
        h.render(&b, 100.0, true, 1, 48000, &mut l, &mut r);
        h.render(&b, 30000.0, true, 2, 48000, &mut l, &mut r);
        assert!((h.pos - 30000.0).abs() < 1.0, "geen lange loop naar een nieuwe plek");
    }

    #[test]
    fn uit_faadt_uit_en_buiten_het_stuk_stil() {
        let b = ramp(1000, 1000);
        let mut h = ScrubHead::new();
        let (mut l, mut r) = (vec![0f32; 256], vec![0f32; 256]);
        h.render(&b, 1200.0, true, 1, 48000, &mut l, &mut r);
        for _ in 0..3 {
            h.render(&b, 1500.0, true, 1, 48000, &mut l, &mut r);
        }
        for _ in 0..40 {
            l.fill(0.0);
            r.fill(0.0);
            h.render(&b, 1500.0, false, 1, 48000, &mut l, &mut r);
        }
        assert!(l.iter().all(|x| x.abs() < 1e-6), "na uit is het stil");
        // Voor het stuk: stil, geen paniek.
        let mut h2 = ScrubHead::new();
        h2.render(&b, 10.0, true, 1, 48000, &mut l, &mut r);
        h2.render(&b, 400.0, true, 1, 48000, &mut l, &mut r);
        assert!(l.iter().all(|x| x.is_finite()));
    }

    #[test]
    fn bounce_in_tweeen() {
        let b = ScrubBuf::from_bounce(5, vec![1.0, 2.0, 3.0, 4.0]);
        assert_eq!((b.from, b.l.clone(), b.r.clone()), (5, vec![1.0, 2.0], vec![3.0, 4.0]));
    }
}
