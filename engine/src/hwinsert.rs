//! Hardware-insert (docs/hwinsert.md), zoals de I/O-plug-in van Logic en de Hardware Insert van Pro Tools: een extern
//! apparaat (een compressor, een galmplaat, een gitaarversterker) als insert. Het geluid van het spoor gaat via een
//! uitgang van de kaart naar het apparaat en komt via een ingang terug.
//!
//! Hoe het past in een motor die vooruit rekent (anticipate.rs): elk monster dat de rekenthread in de ring zet krijgt
//! een volgnummer (`seq`, loopt altijd door). De insert schrijft wat hij stuurt bij dat nummer (`send`); de uitgang
//! zet het op het uitgangskanaal op het moment dat dat monster klinkt en onthoudt welk nummer bij welk uitgangsmonster
//! hoorde (`hist`). De ingang rekent elk binnenkomend monster om naar het uitgangsmonster van dat moment (een teller,
//! één keer verankerd met de tijdstempels van de kaart), trekt de gemeten rondgang eraf en weet zo bij welk volgnummer
//! het teruggekomen geluid hoort (`ret`). De insert leest het terug `delay` nummers later: de rondgang plus wat de
//! motor vooruit rekent. Dat geeft hij op als vertraging, dus de compensatie (PDC) lijnt het spoor uit.
//!
//! Na een start of sprong is het eerste stuk (`delay` monsters) stil: dat geluid is nog niet terug. Offline (export,
//! freeze) gaat het geluid er ongemoeid langs, even ver vertraagd; een apparaat kan niet sneller dan de tijd.
//!
//! Alles hier is vaste ruimte en atomics: de rekenthread, de uitgang en de ingang raken het aan zonder slot. De ringen
//! worden pas gemaakt als een insert of een meting ze nodig heeft (buiten de audiothread).

use std::cell::Cell;
use std::sync::atomic::{fence, AtomicBool, AtomicI64, AtomicU32, AtomicU64, AtomicU8, AtomicUsize, Ordering};
use std::sync::OnceLock;

/// Zoveel hardware-inserts kunnen tegelijk een eigen uitgang hebben.
pub const MAX_HW: usize = 8;
/// Monsters in elke ring (2,7 s op 48 kHz): ruim boven de vertraging plus wat er vooruit gerekend is.
pub const RING: usize = 1 << 17;
const MASK: u64 = RING as u64 - 1;
/// Geen volgnummer (stilte, niet gespeeld).
pub const NO_SEQ: u64 = u64::MAX;
/// De langste vertraging die een insert opgeeft (monsters).
pub const MAX_DELAY: u64 = (RING / 2) as u64;
/// Hoe hard de tik van de meting is.
pub const PING_LEVEL: f32 = 0.5;

thread_local! {
    /// Het volgnummer van het eerste monster dat de keten nu rekent (alleen op de rekenthread, live).
    static SEQ: Cell<Option<u64>> = const { Cell::new(None) };
}

/// Een nieuw begin voor de volgnummers van een rekenthread: elke rekenthread zijn eigen reeks, zodat een nummer van
/// een vorige motor nooit voor een nieuw doorgaat.
pub fn fresh_base() -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    NEXT.fetch_add(1 << 40, Ordering::Relaxed)
}

/// Zet het volgnummer van wat de keten nu gaat rekenen (None: offline of zonder ring).
pub fn set_seq(seq: Option<u64>) {
    SEQ.with(|c| c.set(seq));
}

/// Het volgnummer van het eerste monster van deze aanroep, als er live gerekend wordt.
pub fn seq() -> Option<u64> {
    SEQ.with(|c| c.get())
}

/// Een ring van stereo-monsters per volgnummer, met het nummer erbij (zodat een oud of ontbrekend monster stilte is).
pub struct Ring {
    l: Box<[AtomicU32]>,
    r: Box<[AtomicU32]>,
    tag: Box<[AtomicU64]>,
}

impl Ring {
    fn new() -> Ring {
        let f = |n| (0..RING).map(|_| AtomicU32::new(n)).collect();
        Ring { l: f(0), r: f(0), tag: (0..RING).map(|_| AtomicU64::new(NO_SEQ)).collect() }
    }

    #[inline]
    pub fn put(&self, s: u64, a: f32, b: f32) {
        let k = (s & MASK) as usize;
        self.tag[k].store(NO_SEQ, Ordering::Relaxed);
        fence(Ordering::Release);
        self.l[k].store(a.to_bits(), Ordering::Relaxed);
        self.r[k].store(b.to_bits(), Ordering::Relaxed);
        self.tag[k].store(s, Ordering::Release);
    }

    #[inline]
    pub fn get(&self, s: u64) -> Option<(f32, f32)> {
        let k = (s & MASK) as usize;
        if self.tag[k].load(Ordering::Acquire) != s {
            return None;
        }
        let a = f32::from_bits(self.l[k].load(Ordering::Relaxed));
        let b = f32::from_bits(self.r[k].load(Ordering::Relaxed));
        fence(Ordering::Acquire);
        (self.tag[k].load(Ordering::Relaxed) == s).then_some((a, b))
    }
}

/// Eén uitgang met zijn ingang.
pub struct Slot {
    users: AtomicUsize,
    out: AtomicU32,
    inp: AtomicU32,
    stereo: AtomicBool,
    /// De gemeten rondgang in monsters.
    rt: AtomicU64,
    send: OnceLock<Ring>,
    ret: OnceLock<Ring>,
}

impl Slot {
    const fn new() -> Slot {
        Slot { users: AtomicUsize::new(0), out: AtomicU32::new(0), inp: AtomicU32::new(0), stereo: AtomicBool::new(false), rt: AtomicU64::new(0), send: OnceLock::new(), ret: OnceLock::new() }
    }
    fn live(&self) -> Option<(&Ring, &Ring)> {
        if self.users.load(Ordering::Acquire) == 0 {
            return None;
        }
        Some((self.send.get()?, self.ret.get()?))
    }
}

/// De meting: één tik op een uitgang, zoeken op een ingang.
const PING_IDLE: u8 = 0;
const PING_ARMED: u8 = 1;
const PING_LISTEN: u8 = 2;
const PING_DONE: u8 = 3;

/// Wat de meting vond: de rondgang in monsters en hoe hard de tik terugkwam (0 tot 1).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PingResult {
    pub frames: u64,
    pub level: f32,
}

pub struct Bank {
    slots: [Slot; MAX_HW],
    hist_o: OnceLock<Box<[AtomicU64]>>,
    hist_s: OnceLock<Box<[AtomicU64]>>,
    /// Uitgang: hoeveel monsters er al klonken, en (seqlock) het eerste monster en zijn tijd van de laatste buffer.
    out_count: AtomicU64,
    anchor_ver: AtomicU64,
    anchor_o: AtomicU64,
    anchor_ns: AtomicU64,
    out_frames: AtomicU32,
    sr: AtomicU32,
    /// Ingang: hoeveel monsters er binnen zijn, en hoe ver de teller van die van de uitgang ligt.
    in_count: AtomicU64,
    k: AtomicI64,
    anchored: AtomicBool,
    ping_state: AtomicU8,
    ping_out: AtomicU32,
    ping_in: AtomicU32,
    ping_at: AtomicU64,
    ping_best: AtomicU32,
    ping_best_o: AtomicU64,
    ping_window: AtomicU64,
}

impl Default for Bank {
    fn default() -> Bank {
        Bank::new()
    }
}

/// De ene bank van de motor (uitgang, ingang en rekenthread delen hem).
pub static BANK: Bank = Bank::new();

impl Bank {
    pub const fn new() -> Bank {
        Bank {
            slots: [const { Slot::new() }; MAX_HW],
            hist_o: OnceLock::new(),
            hist_s: OnceLock::new(),
            out_count: AtomicU64::new(0),
            anchor_ver: AtomicU64::new(0),
            anchor_o: AtomicU64::new(0),
            anchor_ns: AtomicU64::new(0),
            out_frames: AtomicU32::new(0),
            sr: AtomicU32::new(48000),
            in_count: AtomicU64::new(0),
            k: AtomicI64::new(0),
            anchored: AtomicBool::new(false),
            ping_state: AtomicU8::new(PING_IDLE),
            ping_out: AtomicU32::new(0),
            ping_in: AtomicU32::new(0),
            ping_at: AtomicU64::new(NO_SEQ),
            ping_best: AtomicU32::new(0),
            ping_best_o: AtomicU64::new(0),
            ping_window: AtomicU64::new(24000),
        }
    }

    fn hist(&self) {
        self.hist_o.get_or_init(|| (0..RING).map(|_| AtomicU64::new(NO_SEQ)).collect());
        self.hist_s.get_or_init(|| (0..RING).map(|_| AtomicU64::new(NO_SEQ)).collect());
    }

    /// De samplerate en buffergrootte van de uitgang (bij het openen van de kaart).
    pub fn set_device(&self, sample_rate: u32, frames: u32) {
        self.sr.store(sample_rate, Ordering::Relaxed);
        self.out_frames.store(frames, Ordering::Relaxed);
        self.anchored.store(false, Ordering::Release);
    }

    /// Een vak voor uitgang `out` (eerste kanaal, vanaf 0) en ingang `inp`, met rondgang `rt`. Hetzelfde kanaal: hetzelfde
    /// vak (de nieuwste instellingen gelden). None als alle vakken bezet zijn. Niet op de audiothread.
    pub fn acquire(&self, out: u32, inp: u32, stereo: bool, rt: u64) -> Option<usize> {
        self.hist();
        let k = self.slots.iter().position(|s| s.users.load(Ordering::Acquire) > 0 && s.out.load(Ordering::Relaxed) == out).or_else(|| self.slots.iter().position(|s| s.users.load(Ordering::Acquire) == 0))?;
        let s = &self.slots[k];
        s.send.get_or_init(Ring::new);
        s.ret.get_or_init(Ring::new);
        s.out.store(out, Ordering::Relaxed);
        s.inp.store(inp, Ordering::Relaxed);
        s.stereo.store(stereo, Ordering::Relaxed);
        s.rt.store(rt, Ordering::Relaxed);
        s.users.fetch_add(1, Ordering::AcqRel);
        Some(k)
    }

    pub fn release(&self, k: usize) {
        if let Some(s) = self.slots.get(k) {
            let _ = s.users.try_update(Ordering::AcqRel, Ordering::Acquire, |n| n.checked_sub(1));
        }
    }

    /// De rekenthread: wat de insert op volgnummer `s` stuurt.
    #[inline]
    pub fn send(&self, k: usize, s: u64, a: f32, b: f32) {
        if let Some(r) = self.slots.get(k).and_then(|x| x.send.get()) {
            r.put(s, a, b);
        }
    }

    /// De rekenthread: wat er terugkwam voor volgnummer `s` (None: nog niet, of nooit gespeeld).
    #[inline]
    pub fn returned(&self, k: usize, s: u64) -> Option<(f32, f32)> {
        self.slots.get(k)?.ret.get()?.get(s)
    }

    /// De uitgang, na het ophalen van een buffer: `seqs` per monster (NO_SEQ als er niets speelde), `buf` door elkaar
    /// met `channels` kanalen, `ns` de tijd waarop het eerste monster klinkt.
    pub fn output(&self, seqs: &[u64], buf: &mut [f32], channels: usize, ns: Option<u64>) {
        let frames = buf.len() / channels.max(1);
        self.out_frames.store(frames as u32, Ordering::Relaxed);
        let o0 = self.out_count.load(Ordering::Relaxed);
        // Het anker: het eerste monster van deze buffer en wanneer het klinkt (0: geen tijdstempel).
        self.anchor_ver.fetch_add(1, Ordering::AcqRel);
        self.anchor_o.store(o0, Ordering::Relaxed);
        self.anchor_ns.store(ns.unwrap_or(0), Ordering::Relaxed);
        self.anchor_ver.fetch_add(1, Ordering::Release);
        if let (Some(ho), Some(hs)) = (self.hist_o.get(), self.hist_s.get()) {
            for i in 0..frames {
                let o = o0 + i as u64;
                let k = (o & MASK) as usize;
                hs[k].store(seqs.get(i).copied().unwrap_or(NO_SEQ), Ordering::Relaxed);
                ho[k].store(o, Ordering::Release);
            }
            for s in &self.slots {
                let Some((send, _)) = s.live() else { continue };
                let oc = s.out.load(Ordering::Relaxed) as usize;
                let stereo = s.stereo.load(Ordering::Relaxed) && oc + 1 < channels;
                if oc >= channels {
                    continue;
                }
                for i in 0..frames.min(seqs.len()) {
                    if seqs[i] == NO_SEQ {
                        continue;
                    }
                    if let Some((a, b)) = send.get(seqs[i]) {
                        if stereo {
                            buf[i * channels + oc] += a;
                            buf[i * channels + oc + 1] += b;
                        } else {
                            buf[i * channels + oc] += a;
                        }
                    }
                }
            }
        }
        if self.ping_state.load(Ordering::Acquire) == PING_ARMED && frames > 0 {
            let oc = self.ping_out.load(Ordering::Relaxed) as usize;
            if oc < channels {
                buf[oc] += PING_LEVEL;
            }
            self.ping_at.store(o0, Ordering::Relaxed);
            self.ping_best.store(0, Ordering::Relaxed);
            self.ping_best_o.store(o0, Ordering::Relaxed);
            self.ping_state.store(PING_LISTEN, Ordering::Release);
        }
        self.out_count.store(o0 + frames as u64, Ordering::Release);
    }

    fn anchor(&self) -> Option<(u64, u64)> {
        for _ in 0..4 {
            let v = self.anchor_ver.load(Ordering::Acquire);
            if v == 0 || v & 1 == 1 {
                continue;
            }
            let o = self.anchor_o.load(Ordering::Relaxed);
            let ns = self.anchor_ns.load(Ordering::Relaxed);
            fence(Ordering::Acquire);
            if self.anchor_ver.load(Ordering::Relaxed) == v {
                return Some((o, ns));
            }
        }
        None
    }

    /// De ingang: `buf` door elkaar met `channels` kanalen, `ns` de tijd waarop het eerste monster binnenkwam.
    pub fn input(&self, buf: &[f32], channels: usize, ns: Option<u64>) {
        let frames = buf.len() / channels.max(1);
        let i0 = self.in_count.load(Ordering::Relaxed);
        self.in_count.store(i0 + frames as u64, Ordering::Relaxed);
        // Verankeren: welk uitgangsmonster klonk toen het eerste monster binnenkwam. Daarna telt de teller; pas als
        // de tijdstempels meer dan twee buffers anders zeggen (een gat, een herstart) opnieuw.
        let sr = self.sr.load(Ordering::Relaxed) as f64;
        let slack = 2 * self.out_frames.load(Ordering::Relaxed).max(64) as i64;
        // Zonder tijdstempels: één keer de tellers (het binnenkomende monster hoort bij het begin van de laatste
        // uitgangsbuffer), daarna alleen de teller.
        let est = match (ns, self.anchor()) {
            (Some(ns), Some((ao, ans))) if ans > 0 => Some(i0 as i64 - (ao as f64 + (ns as f64 - ans as f64) * sr / 1e9).round() as i64),
            (_, Some((ao, _))) if !self.anchored.load(Ordering::Acquire) => Some(i0 as i64 - ao as i64),
            _ => None,
        };
        if let Some(e) = est {
            if !self.anchored.load(Ordering::Acquire) || (e - self.k.load(Ordering::Relaxed)).abs() > slack {
                self.k.store(e, Ordering::Relaxed);
                self.anchored.store(true, Ordering::Release);
            }
        }
        if !self.anchored.load(Ordering::Acquire) {
            return;
        }
        let k = self.k.load(Ordering::Relaxed);
        let o_of = |i: usize| (i0 + i as u64) as i64 - k;
        // De meting: de hardste plek binnen het venster na de tik.
        if self.ping_state.load(Ordering::Acquire) == PING_LISTEN {
            let at = self.ping_at.load(Ordering::Relaxed) as i64;
            let win = self.ping_window.load(Ordering::Relaxed) as i64;
            let ic = self.ping_in.load(Ordering::Relaxed) as usize;
            let mut best = f32::from_bits(self.ping_best.load(Ordering::Relaxed));
            for i in 0..frames {
                let o = o_of(i);
                if o < at || ic >= channels {
                    continue;
                }
                if o >= at + win {
                    self.ping_state.store(PING_DONE, Ordering::Release);
                    break;
                }
                let v = buf[i * channels + ic].abs();
                if v > best {
                    best = v;
                    self.ping_best_o.store(o as u64, Ordering::Relaxed);
                }
            }
            self.ping_best.store(best.to_bits(), Ordering::Relaxed);
        }
        let (Some(ho), Some(hs)) = (self.hist_o.get(), self.hist_s.get()) else { return };
        for s in &self.slots {
            let Some((_, ret)) = s.live() else { continue };
            let ic = s.inp.load(Ordering::Relaxed) as usize;
            if ic >= channels {
                continue;
            }
            let stereo = s.stereo.load(Ordering::Relaxed) && ic + 1 < channels;
            let rt = s.rt.load(Ordering::Relaxed) as i64;
            for i in 0..frames {
                let o = o_of(i) - rt;
                if o < 0 {
                    continue;
                }
                let h = (o as u64 & MASK) as usize;
                if ho[h].load(Ordering::Acquire) != o as u64 {
                    continue;
                }
                let seq = hs[h].load(Ordering::Relaxed);
                if seq == NO_SEQ {
                    continue;
                }
                let a = buf[i * channels + ic];
                let b = if stereo { buf[i * channels + ic + 1] } else { a };
                ret.put(seq, a, b);
            }
        }
    }

    /// Een meting beginnen: een tik op uitgang `out`, luisteren op ingang `inp` (hooguit een halve seconde).
    pub fn ping(&self, out: u32, inp: u32) {
        self.ping_out.store(out, Ordering::Relaxed);
        self.ping_in.store(inp, Ordering::Relaxed);
        self.ping_window.store((self.sr.load(Ordering::Relaxed) / 2).max(1) as u64, Ordering::Relaxed);
        self.ping_state.store(PING_ARMED, Ordering::Release);
    }

    /// De uitkomst van de laatste meting, als hij klaar is.
    pub fn ping_result(&self) -> Option<PingResult> {
        if self.ping_state.load(Ordering::Acquire) != PING_DONE {
            return None;
        }
        let at = self.ping_at.load(Ordering::Relaxed);
        Some(PingResult { frames: self.ping_best_o.load(Ordering::Relaxed).saturating_sub(at), level: f32::from_bits(self.ping_best.load(Ordering::Relaxed)) })
    }

    /// Hoeveel later dan het sturen de insert het terug leest: de rondgang plus wat er vooruit gerekend wordt (blokken
    /// van de rekenthread en buffers van uitgang en ingang), met wat speling.
    pub fn delay_for(&self, rt: u64, block: usize) -> u64 {
        let buf = self.out_frames.load(Ordering::Relaxed).max(256) as u64;
        (rt + 4 * block as u64 + 3 * buf + 256).min(MAX_DELAY)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Een nagebootste kaart: elke buffer eerst de uitgang, dan komt `rt` monsters later binnen wat er klonk (plus
    /// een ruis die je niet wil terugzien). Rekent zoals de motor: vooruit, met volgnummers.
    struct Rig {
        bank: Box<Bank>,
        wire: Vec<Vec<f32>>,
        rt: usize,
        channels: usize,
    }

    impl Rig {
        fn new(rt: usize) -> Rig {
            let bank = Box::new(Bank::new());
            bank.set_device(48000, 256);
            Rig { bank, wire: vec![], rt, channels: 4 }
        }
        /// Eén buffer: `seqs` per monster. Geeft wat er op de uitgang stond.
        fn tick(&mut self, seqs: &[u64]) -> Vec<f32> {
            let n = seqs.len();
            let mut out = vec![0f32; n * self.channels];
            let o0 = self.bank.out_count.load(Ordering::Relaxed);
            self.bank.output(seqs, &mut out, self.channels, Some(o0 * 1_000_000_000 / 48000));
            // Het apparaat: uitgang 2-3 komt op ingang 0-1, `rt` later, en halveert het geluid.
            for f in out.chunks(self.channels) {
                self.wire.push(vec![f[2] * 0.5, f[3] * 0.5, 0.0, 0.0]);
            }
            let i0 = self.bank.in_count.load(Ordering::Relaxed) as usize;
            let mut inp = vec![0f32; n * self.channels];
            for i in 0..n {
                let at = (i0 + i) as i64 - self.rt as i64;
                if at >= 0 {
                    if let Some(w) = self.wire.get(at as usize) {
                        inp[i * self.channels..(i + 1) * self.channels].copy_from_slice(w);
                    }
                }
            }
            self.bank.input(&inp, self.channels, Some(i0 as u64 * 1_000_000_000 / 48000));
            out
        }
    }

    #[test]
    fn de_meting_vindt_de_rondgang() {
        for rt in [0usize, 37, 300, 1000] {
            let mut rig = Rig::new(rt);
            rig.bank.ping(2, 0);
            for _ in 0..200 {
                rig.tick(&[NO_SEQ; 256]);
                if rig.bank.ping_result().is_some() {
                    break;
                }
            }
            let p = rig.bank.ping_result().expect("klaar");
            assert_eq!(p.frames, rt as u64, "rondgang {rt}");
            assert!((p.level - PING_LEVEL * 0.5).abs() < 1e-6);
        }
    }

    #[test]
    fn heen_en_terug_op_het_volgnummer() {
        // Rondgang 300 (zo gemeten). De rekenthread rekent 3 buffers vooruit en leest terug op seq - delay.
        let rt = 300;
        let mut rig = Rig::new(rt);
        let k = rig.bank.acquire(2, 0, true, rt as u64).unwrap();
        let delay = rig.bank.delay_for(rt as u64, 384);
        let signal = |s: u64| ((s as f32) * 0.01).sin() * 0.8;
        let ahead = 3 * 256;
        let mut rendered: u64 = 0;
        let mut got: Vec<(u64, Option<(f32, f32)>)> = vec![];
        let mut played: u64 = 0;
        // De rekenthread is `ahead` monsters voor: monster s wordt gerekend als s - ahead klinkt.
        for _ in 0..80 {
            while rendered < played + 256 + ahead {
                let s = rendered;
                rig.bank.send(k, s, signal(s), -signal(s));
                if s >= delay {
                    got.push((s, rig.bank.returned(k, s - delay)));
                }
                rendered += 1;
            }
            let seqs: Vec<u64> = (played..played + 256).collect();
            rig.tick(&seqs);
            played += 256;
        }
        // Alles na de eerste `delay` monsters is terug: half zo hard (het apparaat), links en rechts.
        let mut n = 0;
        for (s, r) in got {
            let want = signal(s - delay) * 0.5;
            let (a, b) = r.unwrap_or_else(|| panic!("seq {s} niet terug"));
            assert!((a - want).abs() < 1e-6 && (b + want).abs() < 1e-6, "seq {s}: {a} {b} {want}");
            n += 1;
        }
        assert!(n > 10000);
    }

    #[test]
    fn niet_gespeeld_is_stilte_en_vrijgeven() {
        let mut rig = Rig::new(100);
        let k = rig.bank.acquire(2, 0, false, 100).unwrap();
        // Volgnummers 0..256 gestuurd maar nooit gespeeld (een sprong gooide ze weg): niets terug.
        for s in 0..256 {
            rig.bank.send(k, s, 0.5, 0.5);
        }
        for _ in 0..4 {
            rig.tick(&[NO_SEQ; 256]);
        }
        assert!((0..256).all(|s| rig.bank.returned(k, s).is_none()));
        // Mono: alleen kanaal 2 krijgt het geluid.
        rig.bank.send(k, 1000, 0.25, 0.9);
        let out = rig.tick(&[1000; 1]);
        assert_eq!(&out[..4], &[0.0, 0.0, 0.25, 0.0]);
        // Zelfde uitgang: zelfde vak; vrijgeven tot nul: niet meer gestuurd.
        assert_eq!(rig.bank.acquire(2, 1, false, 100), Some(k));
        rig.bank.release(k);
        rig.bank.release(k);
        let out = rig.tick(&[1000; 1]);
        assert_eq!(&out[..4], &[0.0; 4]);
    }

    #[test]
    fn de_ring_kent_oude_nummers_niet() {
        let r = Ring::new();
        r.put(5, 1.0, 2.0);
        assert_eq!(r.get(5), Some((1.0, 2.0)));
        r.put(5 + RING as u64, 3.0, 4.0);
        assert_eq!(r.get(5), None);
        assert_eq!(r.get(5 + RING as u64), Some((3.0, 4.0)));
    }
}
