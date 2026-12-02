//! Een vertraaglijn zoals de DelayNode van de browser (Chromium,
//! platform/audio/delay.cc): eerst schrijven, dan lezen op een plek die mag
//! tussen twee monsters vallen (rechte lijn ertussen). De buffer is één blok van
//! 128 langer dan de langste vertraging, net als daar.

pub struct DelayLine {
    buf: Vec<f32>,
    w: usize,
    sr: f64,
}

impl DelayLine {
    pub fn new(max_seconds: f64, sample_rate: u32) -> DelayLine {
        let n = 128 + (max_seconds * sample_rate as f64).ceil() as usize;
        DelayLine { buf: vec![0.0; n], w: 0, sr: sample_rate as f64 }
    }

    pub fn reset(&mut self) {
        self.buf.fill(0.0);
        self.w = 0;
    }

    /// Zet `x` erin en geeft wat `seconds` geleden binnenkwam (een AudioParam: f32).
    #[inline]
    pub fn tick(&mut self, x: f32, seconds: f32) -> f32 {
        let len = self.buf.len();
        self.buf[self.w] = x;
        let frames = (seconds.max(0.0) as f64) * self.sr;
        let mut pos = self.w as f64 + len as f64 - frames;
        if pos >= len as f64 {
            pos -= len as f64;
        }
        let pos = pos.max(0.0);
        let i1 = (pos as usize).min(len - 1);
        let i2 = if i1 + 1 >= len { i1 + 1 - len } else { i1 + 1 };
        let f = (pos - i1 as f64) as f32;
        let (s1, s2) = (self.buf[i1], self.buf[i2]);
        self.w += 1;
        if self.w >= len {
            self.w = 0;
        }
        s1 + f * (s2 - s1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn een_tik_komt_precies_zo_veel_later() {
        // 10 ms op 1000 Hz is 10 monsters.
        let mut d = DelayLine::new(0.5, 1000);
        let out: Vec<f32> = (0..20).map(|i| d.tick(if i == 3 { 1.0 } else { 0.0 }, 0.01)).collect();
        // (0,01 als f32 maal 1000 is net niet 10: een fractie naast het volgende monster.)
        assert_eq!(out.iter().position(|v| *v > 0.999), Some(13));
    }

    #[test]
    fn tussen_twee_monsters_een_rechte_lijn() {
        // 2,5 monsters: half van het monster 3 terug en half van 2 terug.
        let mut d = DelayLine::new(0.5, 1000);
        let out: Vec<f32> = (0..8).map(|i| d.tick(if i == 0 { 1.0 } else { 0.0 }, 0.0025)).collect();
        assert!((out[2] - 0.5).abs() < 1e-6 && (out[3] - 0.5).abs() < 1e-6, "{out:?}");
    }

    #[test]
    fn zonder_vertraging_komt_het_meteen() {
        let mut d = DelayLine::new(0.5, 1000);
        assert_eq!(d.tick(0.7, 0.0), 0.7);
    }
}
