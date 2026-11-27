//! Uitlijnen van een opname op de tijdbalk.
//!
//! De uitgang weet bij elke buffer welk monster van de tijdbalk hij speelt en
//! op welk moment dat uit de luidspreker komt. De ingang weet op welk moment
//! een monster binnenkwam. Wie speelt, speelt op wat hij op dat moment hoort.
//! Dus: het monster dat binnenkwam op moment T hoort bij het monster van de
//! tijdbalk dat op moment T klonk. Zo vallen de vertraging van de uitgang en
//! die van de ingang allebei weg, zolang de driver ze eerlijk opgeeft. Wat de
//! driver niet opgeeft (bijvoorbeeld de omzetters in de kaart) komt er als
//! gemeten verschil bij.

use std::sync::atomic::{AtomicU64, Ordering};

/// Een paar (tijdstip, monster) dat in één keer geschreven en gelezen wordt.
/// Een seqlock: de schrijver hoogt een teller op voor en na, de lezer probeert
/// opnieuw als de teller oneven was of veranderde. Geen slot, dus veilig in de
/// audiothread.
#[derive(Default)]
pub struct OutputClock {
    seq: AtomicU64,
    nanos: AtomicU64,
    frame: AtomicU64,
}

impl OutputClock {
    pub fn write(&self, playback_nanos: u64, frame: u64) {
        self.seq.fetch_add(1, Ordering::AcqRel);
        self.nanos.store(playback_nanos, Ordering::Release);
        self.frame.store(frame, Ordering::Release);
        self.seq.fetch_add(1, Ordering::AcqRel);
    }

    /// None als er nog nooit geschreven is.
    pub fn read(&self) -> Option<(u64, u64)> {
        for _ in 0..64 {
            let a = self.seq.load(Ordering::Acquire);
            if a == 0 {
                return None;
            }
            if a % 2 == 1 {
                std::hint::spin_loop();
                continue;
            }
            let n = self.nanos.load(Ordering::Acquire);
            let f = self.frame.load(Ordering::Acquire);
            if self.seq.load(Ordering::Acquire) == a {
                return Some((n, f));
            }
        }
        None
    }
}

/// Welk monster van de tijdbalk klonk op tijdstip `at_nanos`, gegeven dat
/// monster `ref_frame` klonk op `ref_nanos`. Kan negatief zijn (voor het begin).
pub fn transport_frame_at(at_nanos: u64, ref_nanos: u64, ref_frame: u64, sample_rate: u32) -> f64 {
    let dt = at_nanos as f64 - ref_nanos as f64;
    ref_frame as f64 + dt * sample_rate as f64 / 1e9
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tien_milliseconden_later_is_480_monsters() {
        // 48 kHz: 10 ms = 480 monsters. Met de hand.
        assert_eq!(transport_frame_at(1_010_000_000, 1_000_000_000, 48_000, 48_000), 48_480.0);
        assert_eq!(transport_frame_at(990_000_000, 1_000_000_000, 48_000, 48_000), 47_520.0);
        // 44,1 kHz: 5 ms = 220,5 monsters.
        assert_eq!(transport_frame_at(1_005_000_000, 1_000_000_000, 0, 44_100), 220.5);
    }

    #[test]
    fn klok_leest_wat_er_geschreven_is() {
        let c = OutputClock::default();
        assert_eq!(c.read(), None);
        c.write(123, 456);
        assert_eq!(c.read(), Some((123, 456)));
    }

    #[test]
    fn klok_onder_druk_geeft_nooit_een_half_paar() {
        use std::sync::Arc;
        let c = Arc::new(OutputClock::default());
        let w = c.clone();
        let writer = std::thread::spawn(move || {
            for i in 1..200_000u64 {
                w.write(i * 10, i * 10 + 7);
            }
        });
        for _ in 0..200_000 {
            if let Some((n, f)) = c.read() {
                assert_eq!(f, n + 7, "paar door elkaar gelezen");
            }
        }
        writer.join().unwrap();
    }
}
