//! Een instrument-plug-in van anderen als bron van een spoor: per buffer de noten
//! als events (aan en uit, op het monster) in het gedeelde geheugen van zijn vak,
//! vlak voordat de keten van het spoor naar de host gaat. De plug-in staat als
//! eerste vak in de keten (zie `Arrangement::build_fx`), dus bundels, PDC en
//! exporteren gaan zoals bij effecten.
//!
//! Geen allocatie in de audiothread: de noten staan vooraf gesorteerd, de events
//! gaan via een vaste rij op de stack.

use ohmydaw_plugins::shm::{NoteEvent, MAX_EVENTS};

use crate::fx::{instrument_slot, FxPlan, Rack};
use crate::synth::NoteSpec;

/// De noten van een spoor in monsters: begins en einden elk op volgorde.
pub struct InstPlan {
    /// (begin, einde, toets, velocity), op volgorde van begin.
    ons: Vec<(i64, i64, u8, u8)>,
    /// (einde, toets), op volgorde van einde.
    offs: Vec<(i64, u8)>,
    /// De langste noot, in monsters: zo ver terug zoeken naar noten die nog klinken.
    span: i64,
}

impl InstPlan {
    pub fn new(notes: &[NoteSpec], sample_rate: u32) -> InstPlan {
        let sr = sample_rate as f64;
        let mut ons: Vec<(i64, i64, u8, u8)> = notes
            .iter()
            .filter(|n| n.length > 0.0 && n.start.is_finite())
            .map(|n| {
                let a = (n.start * sr).round() as i64;
                let b = ((n.start + n.length) * sr).round() as i64;
                (a, b.max(a + 1), n.pitch.clamp(0.0, 127.0) as u8, n.vel.clamp(1.0, 127.0) as u8)
            })
            .collect();
        ons.sort_by_key(|x| (x.0, x.2));
        let mut offs: Vec<(i64, u8)> = ons.iter().map(|x| (x.1, x.2)).collect();
        offs.sort_by_key(|x| x.0);
        let span = ons.iter().map(|x| x.1 - x.0).max().unwrap_or(0);
        InstPlan { ons, offs, span }
    }

    /// De events van de buffer `from..from + frames` in `out`, op volgorde van monster (uit
    /// vóór aan op hetzelfde monster). Begint het afspelen hier (`from == entry`: start,
    /// sprong of lusronde), dan eerst alles uit en daarna de noten die op dit moment klinken.
    pub fn events(&self, from: i64, entry: i64, frames: usize, out: &mut [u32]) -> usize {
        let end = from + frames as i64;
        let mut n = 0;
        let mut push = |e: NoteEvent, n: &mut usize| {
            if *n < out.len() {
                out[*n] = e.pack();
                *n += 1;
            }
        };
        if from == entry {
            push(NoteEvent::AllOff { frame: 0 }, &mut n);
            let first = self.ons.partition_point(|x| x.0 < from - self.span);
            for &(a, b, key, vel) in &self.ons[first..] {
                if a >= from {
                    break;
                }
                if b > from {
                    push(NoteEvent::On { frame: 0, key, vel }, &mut n);
                }
            }
        }
        // Einden in deze buffer (een noot die precies op `from` eindigt ook, behalve na alles uit).
        let lo = self.offs.partition_point(|x| x.0 < from);
        for &(b, key) in &self.offs[lo..] {
            if b >= end {
                break;
            }
            if b == from && from == entry {
                continue;
            }
            push(NoteEvent::Off { frame: (b - from) as u32, key }, &mut n);
        }
        let lo = self.ons.partition_point(|x| x.0 < from);
        for &(a, _, key, vel) in &self.ons[lo..] {
            if a >= end {
                break;
            }
            push(NoteEvent::On { frame: (a - from) as u32, key, vel }, &mut n);
        }
        // Op volgorde van monster, uit vóór aan (insertion sort: kort, geen allocatie).
        let rank = |v: u32| {
            let e = NoteEvent::unpack(v);
            let k = match e {
                NoteEvent::AllOff { .. } => 0,
                NoteEvent::Off { .. } => 1,
                NoteEvent::On { .. } => 2,
            };
            (e.frame(), k)
        };
        for i in 1..n {
            let mut j = i;
            while j > 0 && rank(out[j - 1]) > rank(out[j]) {
                out.swap(j - 1, j);
                j -= 1;
            }
        }
        n
    }

    /// De events van deze buffer naar het vak van het instrument (het eerste in de keten),
    /// met de live noten van een keyboard voor spoor `track` erachter (op monster 0, zie midiin.rs).
    #[allow(clippy::too_many_arguments)]
    pub fn send(&self, chain: &[FxPlan], rack: &Rack, from: u64, entry: u64, frames: usize, live: &[(u16, u32)], track: usize) {
        let Some((bridge, slot)) = instrument_slot(chain, rack) else { return };
        let mut buf = [0u32; MAX_EVENTS];
        let mut n = self.events(from as i64, entry as i64, frames, &mut buf);
        for &(t, e) in live {
            if t as usize == track && n < buf.len() {
                buf[n] = e;
                n += 1;
            }
        }
        bridge.set_events(slot, &buf[..n]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan() -> InstPlan {
        let notes = [
            NoteSpec { start: 0.0, length: 1.0, pitch: 60.0, vel: 100.0 },
            NoteSpec { start: 0.5, length: 1.0, pitch: 64.0, vel: 80.0 },
            NoteSpec { start: 1.0, length: 0.25, pitch: 60.0, vel: 90.0 },
        ];
        InstPlan::new(&notes, 100)
    }
    fn evs(p: &InstPlan, from: i64, entry: i64, frames: usize) -> Vec<NoteEvent> {
        let mut out = [0u32; 64];
        let n = p.events(from, entry, frames, &mut out);
        out[..n].iter().map(|v| NoteEvent::unpack(*v)).collect()
    }

    #[test]
    fn noten_op_het_monster() {
        let p = plan();
        // Van het begin: alles uit, dan C aan op 0.
        assert_eq!(evs(&p, 0, 0, 10), vec![NoteEvent::AllOff { frame: 0 }, NoteEvent::On { frame: 0, key: 60, vel: 100 }]);
        assert_eq!(evs(&p, 40, 0, 20), vec![NoteEvent::On { frame: 10, key: 64, vel: 80 }]);
        // Op 100 houdt C op en begint dezelfde C opnieuw: eerst uit, dan aan.
        assert_eq!(evs(&p, 95, 0, 10), vec![NoteEvent::Off { frame: 5, key: 60 }, NoteEvent::On { frame: 5, key: 60, vel: 90 }]);
        assert_eq!(evs(&p, 120, 0, 10), vec![NoteEvent::Off { frame: 5, key: 60 }]);
        assert_eq!(evs(&p, 145, 0, 10), vec![NoteEvent::Off { frame: 5, key: 64 }]);
    }

    #[test]
    fn midden_in_beginnen_speelt_wat_klinkt() {
        let p = plan();
        // Springen naar 70: alles uit, C en E klinken op dat moment.
        assert_eq!(
            evs(&p, 70, 70, 10),
            vec![NoteEvent::AllOff { frame: 0 }, NoteEvent::On { frame: 0, key: 60, vel: 100 }, NoteEvent::On { frame: 0, key: 64, vel: 80 }]
        );
    }

    #[test]
    fn in_stukjes_zijn_alle_events_er_een_keer() {
        let p = plan();
        let mut all = vec![];
        let mut from = 0;
        while from < 200 {
            for e in evs(&p, from, 0, 7) {
                if !matches!(e, NoteEvent::AllOff { .. }) {
                    all.push(e);
                }
            }
            from += 7;
        }
        assert_eq!(all.iter().filter(|e| matches!(e, NoteEvent::On { .. })).count(), 3);
        assert_eq!(all.iter().filter(|e| matches!(e, NoteEvent::Off { .. })).count(), 3);
    }
}
