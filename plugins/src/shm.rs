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
pub const VERSION: u32 = 3;
/// Zoveel plug-ins tegelijk.
pub const MAX_SLOTS: usize = 256;
/// Zoveel monsters per verzoek; een grotere buffer gaat in stukken.
pub const MAX_FRAMES: usize = 4096;

const HEADER: usize = 64;
const SLOT_FLAGS: usize = 64;
const AUDIO_OFFSET: usize = HEADER + MAX_SLOTS * SLOT_FLAGS;
const SLOT_AUDIO: usize = 4 * MAX_FRAMES * 4;
const BATCH_OFFSET: usize = AUDIO_OFFSET + MAX_SLOTS * SLOT_AUDIO;
pub const SIZE: usize = BATCH_OFFSET + MAX_SLOTS * 4;
/// In het vakveld van een verzoek: dit is een bundel, de rest is het aantal ketens.
pub const BATCH: u16 = 0x8000;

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

    /// Het geluid van een vak: 0 = in links, 1 = in rechts, 2 = uit links, 3 = uit rechts.
    /// # Safety
    /// Alleen wie aan de beurt is (de motor voor het verzoek, de host tijdens het rekenen) mag erin.
    #[allow(clippy::mut_from_ref)]
    pub unsafe fn audio(&self, slot: usize, lane: usize) -> &mut [f32] {
        assert!(slot < MAX_SLOTS && lane < 4);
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
