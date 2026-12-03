//! Varispeed voor de tape-stand: een opname sneller of trager afspelen, zoals een
//! bandrecorder, dus ook hoger of lager.
//!
//! Een gevensterde sinc (Kaiser), precies dezelfde als `src/lib/varispeed.ts` aan
//! de webkant (de export en de stems), zodat de app en de export hetzelfde klinken.
//! Bij sneller afspelen wordt het filter smaller, zodat de bovenkant niet
//! terugvouwt als vervorming. De vorm is voor elke snelheid dezelfde, alleen
//! uitgerekt: één tabel, vooraf gerekend buiten de audiothread.
//!
//! In de audiothread alleen lezen uit de tabel en optellen: geen slot, geen allocatie.

use std::sync::OnceLock;

/// Doorgangen door nul aan elke kant bij normale snelheid of trager.
pub const HALF: f64 = 16.0;
/// Hoe ver onder de helft van de samplerate het filter afsnijdt.
pub const CUTOFF: f64 = 0.94;
/// Kaiser-venster.
pub const BETA: f64 = 8.6;
/// Punten in de tabel over het hele venster.
pub const TABLE: usize = 8192;
/// Snelheid tussen een kwart en vier keer, net als de webkant.
pub const MIN_RATE: f64 = 0.25;
pub const MAX_RATE: f64 = 4.0;
/// Het meeste aantal gewichten per monster (bij vier keer zo snel).
pub const MAX_WEIGHTS: usize = 2 * (HALF as usize) * (MAX_RATE as usize) + 2;

fn bessel_i0(x: f64) -> f64 {
    let mut sum = 1.0;
    let mut term = 1.0;
    let q = x * x / 4.0;
    for k in 1..64 {
        let k = k as f64;
        term *= q / (k * k);
        sum += term;
        if term < sum * 1e-17 {
            break;
        }
    }
    sum
}

static KERNEL: OnceLock<Box<[f64]>> = OnceLock::new();

/// De vorm van het filter over het venster, van het midden (0) tot de rand (TABLE).
pub fn table() -> &'static [f64] {
    KERNEL.get_or_init(|| {
        let i0b = bessel_i0(BETA);
        (0..=TABLE + 1)
            .map(|j| {
                let v = (j as f64 / TABLE as f64).min(1.0);
                let x = CUTOFF * HALF * v;
                let sinc = if x == 0.0 { 1.0 } else { (std::f64::consts::PI * x).sin() / (std::f64::consts::PI * x) };
                let w = bessel_i0(BETA * (1.0 - v * v).max(0.0).sqrt()) / i0b;
                if v >= 1.0 { 0.0 } else { sinc * w }
            })
            .collect()
    })
}

/// Het filter voor één snelheid, vooraf uitgerekend.
#[derive(Clone, Copy, Debug)]
pub struct Kernel {
    pub rate: f64,
    taps: i64,
    fc: f64,
    to_table: f64,
}

impl Kernel {
    pub fn new(rate: f64) -> Kernel {
        let rate = rate.clamp(MIN_RATE, MAX_RATE);
        let scale = (1.0 / rate).min(1.0);
        let width = HALF / scale;
        // Zorgt dat de tabel er is voordat de audiothread hem leest.
        table();
        Kernel { rate, taps: width.ceil() as i64, fc: CUTOFF * scale, to_table: TABLE as f64 / width }
    }

    /// Eén monster per kanaal op plek `p` in het bestand (mag een breuk zijn).
    /// Buiten het bestand is het stil. Schrijft in `out` (zoveel kanalen als er zijn).
    #[inline]
    pub fn read(&self, channels: &[Vec<f32>], p: f64, out: &mut [f64; 2]) {
        self.read_tap(&mut crate::disk::Tap::new(channels, None, false), p, out);
    }

    /// Als `read`, maar uit een take in het geheugen of op schijf.
    #[inline]
    pub fn read_tap(&self, tap: &mut crate::disk::Tap, p: f64, out: &mut [f64; 2]) {
        let t = table();
        let len = tap.frames() as i64;
        let i0 = p.floor() as i64;
        let first = i0 - self.taps + 1;
        let count = (2 * self.taps) as usize;
        let mut w = [0f64; MAX_WEIGHTS];
        for (k, wk) in w.iter_mut().enumerate().take(count) {
            let d = (p - (first + k as i64) as f64).abs() * self.to_table;
            let j = d.floor() as usize;
            *wk = if j >= TABLE { 0.0 } else { self.fc * (t[j] + (t[j + 1] - t[j]) * (d - j as f64)) };
        }
        let lo = (-first).max(0) as usize;
        let hi = ((len - first).max(0) as usize).min(count);
        out[0] = 0.0;
        out[1] = 0.0;
        for (c, o) in out.iter_mut().enumerate().take(tap.channels().min(2)) {
            let mut acc = 0.0f64;
            for k in lo..hi {
                acc += tap.get(c, (first + k as i64) as usize) as f64 * w[k];
            }
            *o = acc;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(freq: f64, sr: f64, n: usize) -> Vec<f32> {
        (0..n).map(|i| (2.0 * std::f64::consts::PI * freq * i as f64 / sr).sin() as f32).collect()
    }

    #[test]
    fn op_een_heel_monster_bij_normale_snelheid_is_het_het_monster_zelf() {
        // sinc(0) = 1 en sinc(k) = 0 voor hele k: met CUTOFF onder 1 bijna, niet precies.
        // Een langzame golf moet er wel heel dicht bij liggen.
        let x = sine(50.0, 48000.0, 4000);
        let k = Kernel::new(1.0);
        let mut o = [0.0; 2];
        k.read(&[x.clone()], 2000.0, &mut o);
        assert!((o[0] - x[2000] as f64).abs() < 1e-3, "{} {}", o[0], x[2000]);
    }

    #[test]
    fn tussen_twee_monsters_volgt_hij_de_golf() {
        // Een toon van 1 kHz op 48 kHz, gelezen op 1000,5: de echte golf op die plek.
        let sr = 48000.0;
        let x = sine(1000.0, sr, 4000);
        let k = Kernel::new(1.0);
        let mut o = [0.0; 2];
        for p in [1000.5, 1777.25, 2500.9] {
            k.read(&[x.clone()], p, &mut o);
            let want = (2.0 * std::f64::consts::PI * 1000.0 * p / sr).sin();
            assert!((o[0] - want).abs() < 2e-3, "{p}: {} {}", o[0], want);
        }
    }

    #[test]
    fn sneller_houdt_een_lage_toon_heel() {
        // Twee keer zo snel: een toon van 500 Hz wordt 1000 Hz en blijft even hard.
        let sr = 48000.0;
        let x = sine(500.0, sr, 20000);
        let k = Kernel::new(2.0);
        let mut o = [0.0; 2];
        for n in [3000usize, 4001, 5555] {
            k.read(&[x.clone()], n as f64 * 2.0, &mut o);
            let want = (2.0 * std::f64::consts::PI * 1000.0 * n as f64 / sr).sin();
            assert!((o[0] - want).abs() < 3e-3, "{n}: {} {}", o[0], want);
        }
    }

    #[test]
    fn sneller_laat_een_te_hoge_toon_niet_terugvouwen() {
        // 18 kHz twee keer zo snel is 36 kHz, boven de helft van 48 kHz: weg, niet
        // teruggevouwen naar 12 kHz. Het filter haalt hem minstens 60 dB omlaag.
        let sr = 48000.0;
        let x = sine(18000.0, sr, 20000);
        let k = Kernel::new(2.0);
        let mut o = [0.0; 2];
        let mut peak = 0f64;
        for n in 2000..6000 {
            k.read(&[x.clone()], n as f64 * 2.0, &mut o);
            peak = peak.max(o[0].abs());
        }
        assert!(peak < 1e-3, "{peak}");
    }

    #[test]
    fn buiten_het_bestand_is_het_stil() {
        let x = vec![1.0f32; 100];
        let k = Kernel::new(1.5);
        let mut o = [0.0; 2];
        k.read(&[x.clone()], -200.0, &mut o);
        assert_eq!(o[0], 0.0);
        k.read(&[x], 400.0, &mut o);
        assert_eq!(o[0], 0.0);
    }
}
