//! De klik. Wordt monster voor monster in de uitgang gerekend, op de tik
//! nauwkeurig, ook als de tik midden in een buffer valt of een tempowissel
//! precies op een buffergrens ligt. Alloceert niets: draait in de audiothread.

use crate::tempo::{Click, TempoMap};

const LENGTH_SECONDS: f32 = 0.03;

/// Zoveel monsters mag de plek over een tik heen schuiven (Ableton Link) zonder dat hij wegvalt.
const NUDGE_SLACK: u64 = 16;

pub struct ClickRenderer {
    sample_rate: u32,
    next: Option<Click>,
    // Klinkende tik
    remaining: u32,
    phase: f32,
    step: f32,
    amp: f32,
    decay: f32,
    pub level: f32,
}

impl ClickRenderer {
    pub fn new(sample_rate: u32) -> Self {
        Self { sample_rate, next: None, remaining: 0, phase: 0.0, step: 0.0, amp: 0.0, decay: 0.0, level: 0.8 }
    }

    /// Een ander tempo of een verschoven plek (Ableton Link): de volgende tik opnieuw zoeken,
    /// een klinkende tik klinkt uit.
    pub fn retarget(&mut self) {
        self.next = None;
    }

    /// Na springen of stoppen: de volgende tik opnieuw zoeken.
    pub fn reset(&mut self) {
        self.next = None;
        self.remaining = 0;
    }

    fn start(&mut self, accent: bool) {
        let sr = self.sample_rate as f32;
        let freq = if accent { 1600.0 } else { 1000.0 };
        self.step = std::f32::consts::TAU * freq / sr;
        self.phase = 0.0;
        self.amp = if accent { 0.5 } else { 0.32 };
        self.remaining = (LENGTH_SECONDS * sr) as u32;
        // Na de hele lengte is de tik 60 dB zachter.
        self.decay = 0.001f32.powf(1.0 / self.remaining as f32);
    }

    /// Telt de klik op bij `out` (interleaved, `channels` kanalen), voor de
    /// monsters vanaf `start_frame` op de tijdbalk.
    pub fn render(&mut self, map: &TempoMap, start_frame: u64, out: &mut [f32], channels: usize) {
        let frames = out.len() / channels.max(1);
        match self.next {
            // Link schoof de plek een paar monsters vooruit over de tik heen: hij klinkt alsnog.
            Some(c) if c.frame < start_frame && start_frame - c.frame <= NUDGE_SLACK => {
                self.next = Some(Click { frame: start_frame, ..c });
            }
            Some(c) if c.frame >= start_frame => {}
            _ => {
                // Ook bij het zoeken: een tik vlak voor de plek (bijgeschoven) klinkt nog.
                let c = map.click_at_or_after(start_frame.saturating_sub(NUDGE_SLACK), self.sample_rate);
                self.next = Some(Click { frame: c.frame.max(start_frame), ..c });
            }
        }
        for i in 0..frames {
            let now = start_frame + i as u64;
            if let Some(c) = self.next {
                if c.frame == now {
                    self.start(c.accent);
                    self.next = Some(map.click_at_or_after(now + 1, self.sample_rate));
                }
            }
            if self.remaining > 0 {
                let v = self.phase.sin() * self.amp * self.level;
                self.phase += self.step;
                self.amp *= self.decay;
                self.remaining -= 1;
                for ch in 0..channels {
                    out[i * channels + ch] += v;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48_000;

    /// De monsters waarop een tik begint: stil ervoor, geluid erop.
    fn onsets(buf: &[f32]) -> Vec<usize> {
        let mut out = vec![];
        let mut silent_for = usize::MAX / 2;
        for (i, v) in buf.iter().enumerate() {
            // sin(0) = 0, dus de tik begint met een nul; het monster erna klinkt.
            if v.abs() > 1e-6 {
                if silent_for > 1000 {
                    out.push(i - 1);
                }
                silent_for = 0;
            } else {
                silent_for += 1;
            }
        }
        out
    }

    #[test]
    fn tikken_op_de_tel() {
        let map = TempoMap::new(120.0, 4, 4);
        let mut r = ClickRenderer::new(SR);
        let mut buf = vec![0.0; SR as usize * 2];
        r.render(&map, 0, &mut buf, 1);
        // Met de hand: elke 24000 monsters een tik.
        assert_eq!(onsets(&buf), vec![0, 24_000, 48_000, 72_000]);
    }

    #[test]
    fn in_stukjes_is_hetzelfde_als_in_een_keer() {
        // Buffers van 128 en van 97 monsters, net als een geluidskaart die ze
        // in rare maten aanlevert: het resultaat moet exact gelijk zijn.
        let map = TempoMap::new(137.0, 7, 8);
        let total = SR as usize * 3;
        let mut whole = vec![0.0; total * 2];
        ClickRenderer::new(SR).render(&map, 0, &mut whole, 2);
        for chunk in [128usize, 97] {
            let mut r = ClickRenderer::new(SR);
            let mut pieces = vec![0.0; total * 2];
            let mut f = 0;
            while f < total {
                let n = chunk.min(total - f);
                r.render(&map, f as u64, &mut pieces[f * 2..(f + n) * 2], 2);
                f += n;
            }
            assert_eq!(pieces, whole, "buffer van {chunk}");
        }
    }

    #[test]
    fn accent_op_een_harder() {
        let map = TempoMap::new(120.0, 3, 4);
        let mut buf = vec![0.0; SR as usize * 2];
        ClickRenderer::new(SR).render(&map, 0, &mut buf, 1);
        let peak = |from: usize| buf[from..from + 500].iter().fold(0f32, |a, v| a.max(v.abs()));
        assert!(peak(0) > peak(24_000) * 1.4);
        assert!(peak(72_000) > peak(48_000) * 1.4); // maat 2, tel 1
    }
}
