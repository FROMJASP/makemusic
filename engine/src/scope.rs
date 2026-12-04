//! Aftakkingen voor het spectrum en de analyzer (docs/eq.md): het geluid van een spoor na fader en pan, of van de
//! master, zoals je het hoort. De rekenthread schrijft het in een vaste ring van atomics per vak (geen slot, geen
//! allocatie, alles statisch); het scherm haalt de laatste monsters op met `engine_scope` en rekent zelf de FFT.
//! Een monster dat net overschreven wordt kan uit twee rondes komen; voor een spectrum maakt dat niets uit.

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

/// Zoveel aftakkingen tegelijk (een EQ-venster, de analyzer op de master, een paar sporen).
pub const SLOTS: usize = 4;
/// Monsters per kanaal in een ring: ruim genoeg voor een FFT van 8192.
pub const LEN: usize = 16384;
/// Wat een vak aftakt: niets.
pub const OFF: u32 = 0;
/// De master.
pub const MASTER: u32 = 1;
/// Spoor `t` (index in het arrangement) is `TRACK + t`.
pub const TRACK: u32 = 2;

struct Slot {
    target: AtomicU32,
    /// Hoeveel monsters er ooit in kwamen (de schrijfplek is `write % LEN`).
    write: AtomicU64,
    l: [AtomicU32; LEN],
    r: [AtomicU32; LEN],
}

#[allow(clippy::declare_interior_mutable_const)]
const SLOT: Slot = Slot { target: AtomicU32::new(OFF), write: AtomicU64::new(0), l: [const { AtomicU32::new(0) }; LEN], r: [const { AtomicU32::new(0) }; LEN] };

static SCOPES: [Slot; SLOTS] = [SLOT, SLOT, SLOT, SLOT];

/// Zet wat vak `k` aftakt (`OFF`, `MASTER` of `TRACK + t`). Een ander doel begint met een lege ring.
pub fn set(k: usize, target: u32) {
    let Some(s) = SCOPES.get(k) else { return };
    if s.target.swap(target, Ordering::AcqRel) != target {
        for i in 0..LEN {
            s.l[i].store(0, Ordering::Relaxed);
            s.r[i].store(0, Ordering::Relaxed);
        }
    }
}

/// Of een vak dit doel aftakt (de rekenthread: zo niet, dan hoeft er niets).
#[inline]
pub fn wants(target: u32) -> bool {
    SCOPES.iter().any(|s| s.target.load(Ordering::Relaxed) == target)
}

/// Rekenthread: een buffer van `target` (links en rechts even lang).
pub fn feed(target: u32, l: &[f32], r: &[f32]) {
    for s in SCOPES.iter() {
        if s.target.load(Ordering::Relaxed) != target {
            continue;
        }
        let mut w = s.write.load(Ordering::Relaxed);
        for (a, b) in l.iter().zip(r) {
            let i = (w % LEN as u64) as usize;
            s.l[i].store(a.to_bits(), Ordering::Relaxed);
            s.r[i].store(b.to_bits(), Ordering::Relaxed);
            w = w.wrapping_add(1);
        }
        s.write.store(w, Ordering::Release);
    }
}

/// De laatste `n` monsters van vak `k` (hooguit `LEN`), de oudste eerst: (teller, links, rechts). De teller zegt het
/// scherm of er sinds de vorige keer iets bij kwam (anders is het stil: stilstand of een spoor zonder geluid).
pub fn last(k: usize, n: usize) -> (u64, Vec<f32>, Vec<f32>) {
    let Some(s) = SCOPES.get(k) else { return (0, vec![], vec![]) };
    let n = n.min(LEN);
    let w = s.write.load(Ordering::Acquire);
    let start = w.wrapping_sub(n as u64);
    let at = |i: usize| (start.wrapping_add(i as u64) % LEN as u64) as usize;
    let l = (0..n).map(|i| f32::from_bits(s.l[at(i)].load(Ordering::Relaxed))).collect();
    let r = (0..n).map(|i| f32::from_bits(s.r[at(i)].load(Ordering::Relaxed))).collect();
    (w, l, r)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Eén test, want de vakken zijn gedeeld over het hele proces.
    #[test]
    fn takt_alleen_het_gekozen_doel_af() {
        set(3, TRACK + 2);
        assert!(wants(TRACK + 2));
        assert!(!wants(TRACK + 1));
        feed(TRACK + 1, &[9.0], &[9.0]);
        feed(TRACK + 2, &[1.0, 2.0, 3.0], &[-1.0, -2.0, -3.0]);
        let (w, l, r) = last(3, 2);
        assert_eq!((l, r), (vec![2.0, 3.0], vec![-2.0, -3.0]));
        // Rond de ring: na LEN + 1 monsters is de oudste de tweede.
        let ones = vec![0.5; LEN];
        feed(TRACK + 2, &ones, &ones);
        feed(TRACK + 2, &[7.0], &[7.0]);
        let (w2, l, _) = last(3, LEN);
        assert_eq!(w2 - w, LEN as u64 + 1);
        assert_eq!((l[0], l[LEN - 1]), (0.5, 7.0));
        // Ander doel: leeg.
        set(3, MASTER);
        assert_eq!(last(3, 3).1, vec![0.0, 0.0, 0.0]);
        set(3, OFF);
        assert!(!wants(MASTER));
    }
}
