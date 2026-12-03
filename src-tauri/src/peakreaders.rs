//! Meer vensters lezen de motorstatus (docs/vensters.md). De motor zet zijn pieken bij
//! elke statusvraag terug op nul, dus een tweede lezer zou de pieken van de eerste
//! wegnemen. Hier houdt elk venster zijn eigen hoogste waarden bij sinds het de vorige
//! keer vroeg: wat de motor teruggeeft gaat naar alle lezers, en elk venster krijgt
//! (en wist) alleen de zijne. Een venster dat twee seconden niet vroeg, telt niet meer.

use ohmydaw_engine::Status;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Default)]
struct Held {
    at: Option<Instant>,
    peaks: Vec<f32>,
    track: Vec<[f32; 2]>,
    master: [f32; 2],
}

#[derive(Default)]
pub struct PeakReaders(Mutex<HashMap<String, Held>>);

const GONE: Duration = Duration::from_secs(2);

fn merge(a: &mut Vec<f32>, b: &[f32]) {
    if a.len() < b.len() {
        a.resize(b.len(), 0.0);
    }
    a.truncate(b.len());
    for (x, y) in a.iter_mut().zip(b) {
        *x = x.max(*y);
    }
}

impl PeakReaders {
    /// `st` is net gelezen (de motor is daarmee teruggezet); geeft de status voor `who`.
    pub fn read(&self, who: &str, mut st: Status) -> Status {
        let Ok(mut map) = self.0.lock() else { return st };
        let now = Instant::now();
        map.retain(|k, h| k == who || h.at.is_some_and(|t| now.duration_since(t) < GONE));
        if map.len() <= 1 && map.get(who).map_or(true, |h| h.peaks.is_empty() && h.track.is_empty()) {
            // Eén lezer (het gewone geval): niets bij te houden.
            map.entry(who.to_string()).or_default().at = Some(now);
            return st;
        }
        for (k, h) in map.iter_mut() {
            merge(&mut h.peaks, &st.peaks);
            if h.track.len() != st.track_peaks.len() {
                h.track.resize(st.track_peaks.len(), [0.0; 2]);
            }
            for (x, y) in h.track.iter_mut().zip(&st.track_peaks) {
                x[0] = x[0].max(y[0]);
                x[1] = x[1].max(y[1]);
            }
            h.master = [h.master[0].max(st.master_peaks[0]), h.master[1].max(st.master_peaks[1])];
            if k == who {
                h.at = Some(now);
            }
        }
        let h = map.entry(who.to_string()).or_default();
        h.at = Some(now);
        st.peaks = std::mem::take(&mut h.peaks);
        st.track_peaks = std::mem::take(&mut h.track);
        st.master_peaks = std::mem::take(&mut h.master);
        h.peaks = vec![0.0; st.peaks.len()];
        h.track = vec![[0.0; 2]; st.track_peaks.len()];
        st
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn status(p: f32) -> Status {
        Status {
            playing: false,
            frame: 0,
            position: ohmydaw_engine::tempo::Position { bar: 0, beat: 0, fraction: 0.0 },
            recording: false,
            peaks: vec![p],
            track_peaks: vec![[p, p]],
            master_peaks: [p, p],
            output_latency_ms: None,
            input_latency_ms: None,
            dropouts: 0,
            buffer_frames: 0,
            laps: 0,
            disk_misses: 0,
            disk_mb: 0.0,
            render_block: 0,
            render_rt: false,
            render_late: 0,
            render_workers: 0,
            render_group: false,
        }
    }

    #[test]
    fn twee_vensters_zien_allebei_de_piek() {
        let r = PeakReaders::default();
        // Het hoofdvenster leest alleen: geen boekhouding.
        assert_eq!(r.read("main", status(0.1)).peaks, vec![0.1]);
        // Een tweede venster komt erbij.
        assert_eq!(r.read("edit-2", status(0.2)).peaks, vec![0.2]);
        // Een piek die het hoofdvenster leest, ziet het tweede venster bij zijn volgende vraag ook.
        assert_eq!(r.read("main", status(0.9)).master_peaks, [0.9, 0.9]);
        let s = r.read("edit-2", status(0.3));
        assert_eq!(s.peaks, vec![0.9]);
        assert_eq!(s.track_peaks, vec![[0.9, 0.9]]);
        // En daarna is hij bij dat venster weg (alleen wat de motor nu geeft).
        assert_eq!(r.read("edit-2", status(0.0)).peaks, vec![0.0]);
        // Het hoofdvenster had 0.3 nog niet gezien.
        assert_eq!(r.read("main", status(0.0)).peaks, vec![0.3]);
    }
}
