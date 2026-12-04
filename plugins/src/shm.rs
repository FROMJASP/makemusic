//! Het gedeelde geheugen tussen de motor en het hostproces: een bestand dat
//! beide processen in hun geheugen zetten. Bovenaan een kop met tellers
//! (atomics), dan per vak een paar vlaggen, dan per vak het geluid: twee
//! kanalen in, twee uit.
//!
//! Eén verzoek tegelijk: de motor zet het geluid van een vak klaar, schrijft
//! het verzoek (volgnummer, vak, aantal monsters) in één atomic, en wekt de
//! host. De host rekent en zet `done` op het volgnummer. De motor wacht daar
//! kort op (tot een grens) en leest het geluid terug.
//!
//! Een bundel (stap 6c): in plaats van één vak zet de motor een lijst begin-vakken
//! in de bundellijst (`batch`) en zet hij in het verzoek `BATCH` plus het aantal.
//! De host rekent elke keten uit de lijst en zet daarna één keer `done`. Zo gaan alle
//! sporen van een buffer met één seintje naar elke host, en rekenen de hosts tegelijk.

use std::fs::OpenOptions;
use std::path::Path;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

use memmap2::MmapMut;

pub const MAGIC: u32 = 0x4f4d_4450; // "OMDP"
pub const VERSION: u32 = 6;
/// Zoveel plug-ins tegelijk.
pub const MAX_SLOTS: usize = 256;
/// Zoveel monsters per verzoek; een grotere buffer gaat in stukken.
pub const MAX_FRAMES: usize = 4096;

const HEADER: usize = 64;
const SLOT_FLAGS: usize = 64;
const AUDIO_OFFSET: usize = HEADER + MAX_SLOTS * SLOT_FLAGS;
/// Per vak zes banen: in links, in rechts, uit links, uit rechts, sleutel links, sleutel rechts.
const SLOT_AUDIO: usize = 6 * MAX_FRAMES * 4;
const BATCH_OFFSET: usize = AUDIO_OFFSET + MAX_SLOTS * SLOT_AUDIO;
/// Note-events per vak (een instrument): zoveel per verzoek.
pub const MAX_EVENTS: usize = 1024;
const EVENTS_OFFSET: usize = BATCH_OFFSET + MAX_SLOTS * 4;
pub const SIZE: usize = EVENTS_OFFSET + MAX_SLOTS * MAX_EVENTS * 4;
/// In het vakveld van een verzoek: dit is een bundel, de rest is het aantal ketens.
pub const BATCH: u16 = 0x8000;

/// Een note-event in één getal: monster binnen de buffer (13 bits), soort, en twee getallen van 7 bits.
/// `AllOff` (met monster) zet alle klinkende noten uit (springen, lusronde, stoppen). `Off` draagt de
/// release velocity (0 is niet gezet). `Ctl` is een controller (VERSION 6, docs/pianoroll.md stap 3):
/// `kind` 0 CC (`a` nummer, `b` waarde), 1 pitch bend (`a` laag, `b` hoog: 14 bits, 8192 is het midden),
/// 2 kanaal-aftertouch (`a`), 3 program change (`a`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NoteEvent {
    On { frame: u32, key: u8, vel: u8 },
    Off { frame: u32, key: u8, vel: u8 },
    AllOff { frame: u32 },
    Ctl { frame: u32, kind: u8, a: u8, b: u8 },
}

pub const CTL_CC: u8 = 0;
pub const CTL_BEND: u8 = 1;
pub const CTL_PRESSURE: u8 = 2;
pub const CTL_PROGRAM: u8 = 3;

impl NoteEvent {
    pub fn pack(self) -> u32 {
        match self {
            NoteEvent::On { frame, key, vel } => (frame & 0x1fff) | 1 << 13 | (key as u32 & 127) << 15 | (vel as u32 & 127) << 22,
            NoteEvent::Off { frame, key, vel } => (frame & 0x1fff) | (key as u32 & 127) << 15 | (vel as u32 & 127) << 22,
            NoteEvent::AllOff { frame } => (frame & 0x1fff) | 1 << 14,
            NoteEvent::Ctl { frame, kind, a, b } => (frame & 0x1fff) | 3 << 13 | (a as u32 & 127) << 15 | (b as u32 & 127) << 22 | (kind as u32 & 7) << 29,
        }
    }
    pub fn unpack(v: u32) -> NoteEvent {
        let frame = v & 0x1fff;
        let (a, b) = ((v >> 15 & 127) as u8, (v >> 22 & 127) as u8);
        match v >> 13 & 3 {
            3 => NoteEvent::Ctl { frame, kind: (v >> 29 & 7) as u8, a, b },
            2 => NoteEvent::AllOff { frame },
            1 => NoteEvent::On { frame, key: a, vel: b },
            _ => NoteEvent::Off { frame, key: a, vel: b },
        }
    }
    pub fn frame(self) -> u32 {
        match self {
            NoteEvent::On { frame, .. } | NoteEvent::Off { frame, .. } | NoteEvent::AllOff { frame } | NoteEvent::Ctl { frame, .. } => frame,
        }
    }
    /// Een controller als MIDI-bericht op kanaal `ch`: (bytes, lengte). Geen controller: lengte 0.
    pub fn midi(self, ch: u8) -> ([u8; 3], usize) {
        let ch = ch & 15;
        match self {
            NoteEvent::Ctl { kind: CTL_CC, a, b, .. } => ([0xB0 | ch, a & 127, b & 127], 3),
            NoteEvent::Ctl { kind: CTL_BEND, a, b, .. } => ([0xE0 | ch, a & 127, b & 127], 3),
            NoteEvent::Ctl { kind: CTL_PRESSURE, a, .. } => ([0xD0 | ch, a & 127, 0], 2),
            NoteEvent::Ctl { kind: CTL_PROGRAM, a, .. } => ([0xC0 | ch, a & 127, 0], 2),
            _ => ([0; 3], 0),
        }
    }
}

/// Welke toetsen een instrument nu vasthoudt (per vak in de host).
#[derive(Default, Clone, Copy)]
pub struct Held([u64; 2]);

impl Held {
    pub fn get(&self, key: u8) -> bool {
        let k = (key & 127) as usize;
        self.0[k / 64] >> (k % 64) & 1 == 1
    }
    pub fn set(&mut self, key: u8, on: bool) {
        let k = (key & 127) as usize;
        if on {
            self.0[k / 64] |= 1 << (k % 64);
        } else {
            self.0[k / 64] &= !(1 << (k % 64));
        }
    }
}

pub struct Shm {
    map: MmapMut,
}

// Het geheugen wordt alleen via atomics en via de afspraak "wie aan de beurt is" gelezen en geschreven.
unsafe impl Send for Shm {}
unsafe impl Sync for Shm {}

/// Een verzoek in één getal: volgnummer, vak, aantal monsters.
pub fn pack(gen: u32, slot: u16, frames: u16) -> u64 {
    ((gen as u64) << 32) | ((slot as u64) << 16) | frames as u64
}
pub fn unpack(v: u64) -> (u32, u16, u16) {
    ((v >> 32) as u32, ((v >> 16) & 0xffff) as u16, (v & 0xffff) as u16)
}

impl Shm {
    /// Maakt het bestand (de motor).
    pub fn create(path: &Path) -> std::io::Result<Shm> {
        let f = OpenOptions::new().read(true).write(true).create(true).truncate(true).open(path)?;
        f.set_len(SIZE as u64)?;
        let map = unsafe { MmapMut::map_mut(&f)? };
        let s = Shm { map };
        s.u32_at(0).store(MAGIC, Ordering::Release);
        s.u32_at(4).store(VERSION, Ordering::Release);
        Ok(s)
    }

    /// Opent het bestand dat de motor maakte (de host).
    pub fn open(path: &Path) -> std::io::Result<Shm> {
        let f = OpenOptions::new().read(true).write(true).open(path)?;
        let map = unsafe { MmapMut::map_mut(&f)? };
        let s = Shm { map };
        if s.u32_at(0).load(Ordering::Acquire) != MAGIC || s.u32_at(4).load(Ordering::Acquire) != VERSION {
            return Err(std::io::Error::other("gedeeld geheugen van een andere versie"));
        }
        Ok(s)
    }

    fn base(&self) -> *mut u8 {
        self.map.as_ptr() as *mut u8
    }

    fn u32_at(&self, off: usize) -> &AtomicU32 {
        debug_assert!(off % 4 == 0 && off + 4 <= SIZE);
        unsafe { &*(self.base().add(off) as *const AtomicU32) }
    }

    fn u64_at(&self, off: usize) -> &AtomicU64 {
        debug_assert!(off % 8 == 0 && off + 8 <= SIZE);
        unsafe { &*(self.base().add(off) as *const AtomicU64) }
    }

    /// Het lopende verzoek (zie `pack`).
    pub fn request(&self) -> &AtomicU64 {
        self.u64_at(8)
    }
    /// Het volgnummer van het laatst afgemaakte verzoek.
    pub fn done(&self) -> &AtomicU32 {
        self.u32_at(16)
    }
    /// Tikt zolang de host leeft.
    pub fn alive(&self) -> &AtomicU32 {
        self.u32_at(20)
    }
    /// De host moet stoppen.
    pub fn quit(&self) -> &AtomicU32 {
        self.u32_at(24)
    }

    /// Plek `i` in de bundellijst: het begin-vak van een keten (de motor schrijft, de host leest).
    pub fn batch(&self, i: usize) -> &AtomicU32 {
        assert!(i < MAX_SLOTS);
        self.u32_at(BATCH_OFFSET + i * 4)
    }

    fn flag(&self, slot: usize, i: usize) -> &AtomicU32 {
        assert!(slot < MAX_SLOTS && i < SLOT_FLAGS / 4);
        self.u32_at(HEADER + slot * SLOT_FLAGS + i * 4)
    }
    /// 1 als de plug-in in dit vak klaar is om te rekenen (de host zet dit).
    pub fn ready(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 0)
    }
    /// 1: de plug-in moet stil beginnen (de motor zet dit bij starten van afspelen).
    pub fn reset(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 1)
    }
    /// Kanalen in bij dit verzoek (1 of 2; de motor zet dit).
    pub fn in_channels(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 2)
    }
    /// Kanalen uit (1 of 2; de host zet dit).
    pub fn out_channels(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 3)
    }
    /// Hoeveel monsters de plug-in het geluid later geeft (de host zet dit).
    pub fn latency(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 4)
    }
    /// Een keten in één verzoek (stap 6b): het vak dat hierna komt plus één, 0 = dit is
    /// de laatste. De host geeft de uitgang van dit vak als ingang aan het volgende.
    pub fn next(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 5)
    }

    /// Hoeveel note-events er bij dit verzoek in het vak staan (de motor zet dit; 0 voor een effect).
    pub fn event_count(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 6)
    }
    /// De note-events van dit stuk (vanaf `event_base`, `frames` lang), met monsters vanaf het
    /// begin van het stuk. "Alles uit" wordt een note-off per toets die nog klinkt (`held`).
    pub fn events_for(&self, slot: usize, frames: usize, held: &mut Held, mut f: impl FnMut(NoteEvent)) {
        let n = (self.event_count(slot).load(Ordering::Acquire) as usize).min(MAX_EVENTS);
        let base = self.event_base(slot).load(Ordering::Acquire);
        for i in 0..n {
            let e = NoteEvent::unpack(self.event(slot, i).load(Ordering::Relaxed));
            let fr = e.frame();
            if fr < base || fr >= base + frames as u32 {
                continue;
            }
            let fr = fr - base;
            match e {
                NoteEvent::On { key, vel, .. } => {
                    held.set(key, true);
                    f(NoteEvent::On { frame: fr, key, vel });
                }
                NoteEvent::Off { key, vel, .. } => {
                    held.set(key, false);
                    f(NoteEvent::Off { frame: fr, key, vel });
                }
                NoteEvent::Ctl { kind, a, b, .. } => f(NoteEvent::Ctl { frame: fr, kind, a, b }),
                NoteEvent::AllOff { .. } => {
                    for key in 0..128u8 {
                        if held.get(key) {
                            held.set(key, false);
                            f(NoteEvent::Off { frame: fr, key, vel: 0 });
                        }
                    }
                }
            }
        }
    }

    /// Bij een buffer in stukken (meer dan MAX_FRAMES): waar dit stuk begint. De host neemt
    /// alleen de events van `base` tot `base + monsters`, en telt ze vanaf `base`.
    pub fn event_base(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 7)
    }
    /// Note-event `i` van een vak, gepakt met `note_event` (de motor schrijft, de host leest).
    pub fn event(&self, slot: usize, i: usize) -> &AtomicU32 {
        assert!(slot < MAX_SLOTS && i < MAX_EVENTS);
        self.u32_at(EVENTS_OFFSET + (slot * MAX_EVENTS + i) * 4)
    }

    /// Kanalen van de sidechain-sleutel bij dit verzoek (0: geen sleutel, 2: banen 4 en 5;
    /// de motor zet dit). De host geeft hem aan de tweede ingangsbus van de plug-in.
    pub fn key_channels(&self, slot: usize) -> &AtomicU32 {
        self.flag(slot, 8)
    }

    /// Het geluid van een vak: 0 = in links, 1 = in rechts, 2 = uit links, 3 = uit rechts,
    /// 4 = sleutel links, 5 = sleutel rechts (sidechain).
    /// # Safety
    /// Alleen wie aan de beurt is (de motor voor het verzoek, de host tijdens het rekenen) mag erin.
    #[allow(clippy::mut_from_ref)]
    pub unsafe fn audio(&self, slot: usize, lane: usize) -> &mut [f32] {
        assert!(slot < MAX_SLOTS && lane < 6);
        let p = self.base().add(AUDIO_OFFSET + slot * SLOT_AUDIO + lane * MAX_FRAMES * 4) as *mut f32;
        std::slice::from_raw_parts_mut(p, MAX_FRAMES)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn een_verzoek_past_in_een_getal() {
        assert_eq!(unpack(pack(7, 300, 4096)), (7, 300, 4096));
        assert_eq!(unpack(pack(u32::MAX, u16::MAX, 1)), (u32::MAX, u16::MAX, 1));
        // Een bundel van alle vakken past ook.
        assert_eq!(unpack(pack(3, BATCH | MAX_SLOTS as u16, 128)), (3, BATCH | 256, 128));
    }

    #[test]
    fn note_events_heen_en_terug() {
        for e in [
            NoteEvent::On { frame: 4095, key: 127, vel: 1 },
            NoteEvent::Off { frame: 0, key: 60, vel: 0 },
            NoteEvent::Off { frame: 9, key: 61, vel: 127 },
            NoteEvent::AllOff { frame: 17 },
            NoteEvent::On { frame: 8000, key: 0, vel: 127 },
            NoteEvent::Ctl { frame: 8191, kind: CTL_CC, a: 64, b: 127 },
            NoteEvent::Ctl { frame: 3, kind: CTL_BEND, a: 127, b: 0 },
            NoteEvent::Ctl { frame: 0, kind: CTL_PROGRAM, a: 5, b: 0 },
        ] {
            assert_eq!(NoteEvent::unpack(e.pack()), e);
        }
    }

    #[test]
    fn twee_kanten_zien_hetzelfde_geheugen() {
        let dir = std::env::temp_dir().join(format!("omd-shm-test-{}", std::process::id()));
        let a = Shm::create(&dir).unwrap();
        let b = Shm::open(&dir).unwrap();
        a.ready(5).store(1, Ordering::Release);
        unsafe { a.audio(5, 1)[10] = 0.25 };
        assert_eq!(b.ready(5).load(Ordering::Acquire), 1);
        assert_eq!(unsafe { b.audio(5, 1)[10] }, 0.25);
        std::fs::remove_file(dir).unwrap();
    }
}
