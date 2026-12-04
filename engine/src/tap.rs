//! Een aftakking van één ingang (bugjacht 4-12-2026), voor het stemapparaat in de app. In het
//! venster van de Mac-app bestaat `navigator.mediaDevices` niet, dus het stemapparaat kon daar
//! de microfoon niet openen; nu luistert het via de motor, op dezelfde kaart als opnemen.
//!
//! De ingangsthread schrijft het gekozen kanaal in een ring van atomics (geen slot, geen
//! allocatie); het scherm haalt de laatste monsters op. Een monster dat net overschreven wordt
//! kan uit twee rondes komen; voor een stemapparaat maakt dat niets uit.

use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};

/// Monsters in de ring: ruim genoeg voor het venster van het stemapparaat (8192).
pub const TAP_LEN: usize = 16384;
const OFF: usize = usize::MAX;

pub struct InputTap {
    channel: AtomicUsize,
    write: AtomicUsize,
    buf: Box<[AtomicU32]>,
}

impl Default for InputTap {
    fn default() -> Self {
        Self::new()
    }
}

impl InputTap {
    pub fn new() -> Self {
        InputTap { channel: AtomicUsize::new(OFF), write: AtomicUsize::new(0), buf: (0..TAP_LEN).map(|_| AtomicU32::new(0)).collect() }
    }

    /// Welk kanaal (vanaf 0), of `None`: uit.
    pub fn set(&self, channel: Option<usize>) {
        let v = channel.unwrap_or(OFF);
        if self.channel.swap(v, Ordering::AcqRel) != v {
            // Ander kanaal: de ring leeg, anders hoort het stemapparaat even het vorige.
            for s in self.buf.iter() {
                s.store(0, Ordering::Relaxed);
            }
        }
    }

    /// Ingangsthread: de monsters van het gekozen kanaal uit een buffer met `channels` kanalen door elkaar.
    pub fn feed(&self, interleaved: &[f32], channels: usize) {
        let ch = self.channel.load(Ordering::Relaxed);
        if ch == OFF || ch >= channels || channels == 0 {
            return;
        }
        let mut w = self.write.load(Ordering::Relaxed);
        for frame in interleaved.chunks_exact(channels) {
            self.buf[w % TAP_LEN].store(frame[ch].to_bits(), Ordering::Relaxed);
            w = w.wrapping_add(1);
        }
        self.write.store(w, Ordering::Release);
    }

    /// De laatste `n` monsters (hooguit `TAP_LEN`), de oudste eerst.
    pub fn last(&self, n: usize) -> Vec<f32> {
        let n = n.min(TAP_LEN);
        let w = self.write.load(Ordering::Acquire);
        let start = w.wrapping_sub(n);
        (0..n).map(|i| f32::from_bits(self.buf[start.wrapping_add(i) % TAP_LEN].load(Ordering::Relaxed))).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neemt_alleen_het_gekozen_kanaal() {
        let t = InputTap::new();
        t.feed(&[1.0, 2.0, 3.0, 4.0], 2);
        assert_eq!(t.last(2), vec![0.0, 0.0], "uit: niets");
        t.set(Some(1));
        t.feed(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], 2);
        assert_eq!(t.last(3), vec![2.0, 4.0, 6.0]);
        t.set(Some(5));
        t.feed(&[1.0, 2.0], 2);
        assert_eq!(t.last(1), vec![0.0], "kanaal bestaat niet: niets, en de ring is leeg");
    }

    #[test]
    fn rond_de_ring() {
        let t = InputTap::new();
        t.set(Some(0));
        let data: Vec<f32> = (0..(TAP_LEN + 100)).map(|i| i as f32).collect();
        t.feed(&data, 1);
        let last = t.last(5);
        let n = data.len() as f32;
        assert_eq!(last, vec![n - 5.0, n - 4.0, n - 3.0, n - 2.0, n - 1.0]);
        assert_eq!(t.last(TAP_LEN * 2).len(), TAP_LEN);
    }
}
