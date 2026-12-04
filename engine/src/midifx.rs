//! MIDI-effecten op live spelen (docs/pianoroll.md, na stap 6b). Wat je op een keyboard speelt gaat door
//! dezelfde keten als de blokken (`src/lib/midiFx.ts`): arpeggiator, akkoord, toonladder, velocity, echo en
//! randomizer, vlak voor het instrument. De blokken rekent het scherm vooraf uit; live kan dat niet, dus hier
//! een versie die noten aan en los krijgt en zelf plant (arpeggiator en echo).
//!
//! Draait in de uitgang: geen slot, geen allocatie. Alle buffers zijn vooraf gemaakt (`Chain::new`), een volle
//! planning laat events vallen in plaats van te groeien. Tijden zijn monsters op de klok van `Live`.
//!
//! Verschil met de blokken: de arpeggiator begint op de eerste toets (vrij lopend), niet op het raster van het
//! stuk, en toeval komt uit een eigen teller in plaats van uit de noot.

use serde::Deserialize;

/// Zoveel effecten in een keten.
pub const MAX_STAGES: usize = 8;
/// Geplande events per effect (echo's en de noot-los van de arpeggiator).
const SCHED: usize = 256;
/// Events per buffer per keten.
const EVENTS: usize = 1024;

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub enum Kind {
    #[default]
    Arp,
    Chord,
    Scale,
    Velocity,
    Echo,
    Random,
}

/// Eén effect: soort en vier getallen (betekenis per soort, zie `Spec::from_json`).
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Stage {
    pub kind: Kind,
    pub p: [f32; 4],
}

/// Een keten: de effecten, de toonsoort als twaalf bits (bit 0 = C) en het tempo.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Spec {
    pub stages: [Stage; MAX_STAGES],
    pub n: u8,
    pub scale: u16,
    pub bpm: f32,
}

/// Zoals het scherm hem stuurt (`liveFxSpec` in midiFx.ts): de getallen al omgerekend.
#[derive(Clone, Debug, Deserialize)]
pub struct SpecJson {
    pub bpm: f32,
    pub scale: u16,
    pub stages: Vec<StageJson>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct StageJson {
    pub kind: String,
    pub p: Vec<f32>,
}

impl Spec {
    /// Arp: tik in tellen, patroon (0 op, 1 neer, 2 op-neer, 3 willekeurig), octaven, gate (0 tot 1).
    /// Chord: vorm (index in `CHORD_SHAPES`). Scale: richting (1 op, -1 neer). Velocity: factor, verschuiving,
    /// toeval. Echo: tijd in tellen, herhalingen, verval (0 tot 1), halve tonen per herhaling.
    /// Random: kans (0 tot 1), bereik in halve tonen, op de toonsoort (0 of 1). Onbekend: overgeslagen.
    pub fn from_json(j: &SpecJson) -> Option<Spec> {
        let mut s = Spec { scale: j.scale & 0xFFF, bpm: if j.bpm.is_finite() && j.bpm > 0.0 { j.bpm } else { 120.0 }, ..Default::default() };
        for st in j.stages.iter() {
            let kind = match st.kind.as_str() {
                "arp" => Kind::Arp,
                "chord" => Kind::Chord,
                "scale" => Kind::Scale,
                "velocity" => Kind::Velocity,
                "echo" => Kind::Echo,
                "random" => Kind::Random,
                _ => continue,
            };
            if (s.n as usize) >= MAX_STAGES {
                break;
            }
            let mut p = [0f32; 4];
            for (i, v) in st.p.iter().take(4).enumerate() {
                p[i] = if v.is_finite() { *v } else { 0.0 };
            }
            s.stages[s.n as usize] = Stage { kind, p };
            s.n += 1;
        }
        (s.n > 0).then_some(s)
    }
}

/// Een noot aan (vel > 0) of los (vel 0) op monster `t`.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Ev {
    pub t: i64,
    pub key: u8,
    pub vel: u8,
}

// ---------------------------------------------------------------- toonsoort (zoals keySnap.ts)

pub fn in_key(p: i32, mask: u16) -> bool {
    mask == 0 || mask & (1 << p.rem_euclid(12)) != 0
}

fn clamp(p: i32) -> i32 {
    p.clamp(0, 127)
}

/// De dichtstbijzijnde toon in de toonsoort; `dir` kiest bij een gelijke afstand (1 op, -1 neer).
pub fn snap(p: i32, mask: u16, dir: i32) -> i32 {
    if in_key(p, mask) {
        return p;
    }
    for d in 1..=6 {
        if in_key(p + d * dir, mask) {
            return clamp(p + d * dir);
        }
        if in_key(p - d * dir, mask) {
            return clamp(p - d * dir);
        }
    }
    p
}

/// `steps` laddertonen op of neer (eerst naar de toonsoort, dan tellen), zoals `stepInKey`.
pub fn step_in_key(pitch: i32, mut steps: i32, mask: u16) -> i32 {
    let mut p = snap(pitch, mask, if steps > 0 { 1 } else { -1 });
    if p != pitch && steps != 0 {
        steps -= steps.signum();
    }
    let dir = steps.signum();
    for _ in 0..steps.abs() {
        loop {
            p += dir;
            if in_key(p, mask) || p <= 0 || p >= 127 {
                break;
            }
        }
    }
    clamp(p)
}

/// De tonen boven een noot per akkoordvorm (dezelfde volgorde als `CHORD_SHAPES` in midiFx.ts).
fn chord_tones(key: u8, shape: usize, mask: u16, out: &mut [u8; 4]) -> usize {
    let k = key as i32;
    let mut n = 0;
    let mut put = |p: i32| {
        if (0..=127).contains(&p) && p != k && !out[..n].contains(&(p as u8)) && n < 4 {
            out[n] = p as u8;
            n += 1;
        }
    };
    match shape {
        0 => [2, 4].iter().for_each(|&s| put(step_in_key(k, s, mask))),
        1 => [2, 4, 6].iter().for_each(|&s| put(step_in_key(k, s, mask))),
        2 => [4, 7].iter().for_each(|&d| put(k + d)),
        3 => [3, 7].iter().for_each(|&d| put(k + d)),
        4 => [7, 12].iter().for_each(|&d| put(k + d)),
        5 => put(k + 12),
        _ => [5, 7].iter().for_each(|&d| put(k + d)),
    }
    n
}

// ---------------------------------------------------------------- per effect

#[derive(Clone)]
struct St {
    /// Scale en Random: waar een toets heen ging (zodat los dezelfde toon loslaat). Echo: de aanslag.
    map: [u8; 128],
    /// Arpeggiator: aanslag per vastgehouden toets (0: los).
    held: [u8; 128],
    running: bool,
    next: f64,
    idx: u32,
    sched: [Ev; SCHED],
    ns: usize,
    rng: u32,
}

impl St {
    fn new(seed: u32) -> St {
        St { map: core::array::from_fn(|i| i as u8), held: [0; 128], running: false, next: 0.0, idx: 0, sched: [Ev::default(); SCHED], ns: 0, rng: seed | 1 }
    }

    fn reset(&mut self) {
        let seed = self.rng;
        *self = St::new(seed);
    }

    /// Een getal van 0 tot 1 (xorshift32).
    fn rand(&mut self) -> f32 {
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        (x >> 8) as f32 / (1u32 << 24) as f32
    }

    fn plan(&mut self, e: Ev) {
        if self.ns < SCHED {
            self.sched[self.ns] = e;
            self.ns += 1;
        }
    }

    fn run(&mut self, s: &Stage, input: &[Ev], t_end: i64, spb: f64, mask: u16, out: &mut Vec<Ev>) {
        for &e in input {
            self.flush(s, e.t, spb, out);
            self.feed(s, e, spb, mask, out);
        }
        self.flush(s, t_end, spb, out);
    }

    /// Alles wat voor `t` gepland stond, op volgorde; los gaat voor aan op hetzelfde monster, en wat gepland
    /// stond voor een tik van de arpeggiator op hetzelfde monster.
    fn flush(&mut self, s: &Stage, t: i64, spb: f64, out: &mut Vec<Ev>) {
        loop {
            let mut best: Option<usize> = None;
            for i in 0..self.ns {
                let e = self.sched[i];
                if e.t >= t {
                    continue;
                }
                if best.is_none_or(|b| {
                    let o = self.sched[b];
                    e.t < o.t || (e.t == o.t && e.vel == 0 && o.vel > 0)
                }) {
                    best = Some(i);
                }
            }
            let tick = if s.kind == Kind::Arp && self.running {
                let tk = self.next.round() as i64;
                (tk < t).then_some(tk)
            } else {
                None
            };
            match (best, tick) {
                (Some(b), Some(tk)) if self.sched[b].t > tk => self.arp_tick(s, spb),
                (Some(b), _) => {
                    push(out, self.sched[b]);
                    self.ns -= 1;
                    self.sched[b] = self.sched[self.ns];
                }
                (None, Some(_)) => self.arp_tick(s, spb),
                (None, None) => break,
            }
        }
    }

    /// Eén tik van de arpeggiator: de volgende toon van wat vastgehouden wordt, plus zijn los.
    fn arp_tick(&mut self, s: &Stage, spb: f64) {
        let at = self.next.round() as i64;
        let rate = (s.p[0].max(1.0 / 64.0) as f64) * spb;
        let octaves = (s.p[2].round() as i32).clamp(1, 4);
        let gate = (s.p[3] as f64).clamp(0.05, 1.0);
        let mut base = [0u8; 128];
        let mut nb = 0;
        for k in 0..128 {
            if self.held[k] > 0 {
                base[nb] = k as u8;
                nb += 1;
            }
        }
        if nb == 0 {
            self.running = false;
            self.idx = 0;
            return;
        }
        // Tonen op volgorde: per octaaf alle toetsen (zoals de blokken), elk met de aanslag van zijn toets.
        let mut tones = [(0u8, 0u8); 512];
        let mut nt = 0;
        for o in 0..octaves {
            for &k in &base[..nb] {
                let p = k as i32 + 12 * o;
                if p <= 127 {
                    tones[nt] = (p as u8, self.held[k as usize]);
                    nt += 1;
                }
            }
        }
        let pattern = s.p[1].round() as i32;
        let (pick, vel) = match pattern {
            1 => tones[nt - 1 - (self.idx as usize % nt)],
            2 if nt >= 3 => {
                let cycle = 2 * nt - 2;
                let i = self.idx as usize % cycle;
                if i < nt { tones[i] } else { tones[cycle - i] }
            }
            3 => {
                let r = self.rand();
                tones[((r * nt as f32) as usize).min(nt - 1)]
            }
            _ => tones[self.idx as usize % nt],
        };
        self.plan(Ev { t: at, key: pick, vel });
        self.plan(Ev { t: at + ((rate * gate).round() as i64).max(1), key: pick, vel: 0 });
        self.idx = self.idx.wrapping_add(1);
        self.next += rate;
    }

    fn feed(&mut self, s: &Stage, e: Ev, spb: f64, mask: u16, out: &mut Vec<Ev>) {
        let k = e.key as usize;
        match s.kind {
            Kind::Arp => {
                self.held[k] = e.vel;
                if e.vel > 0 && !self.running {
                    self.running = true;
                    self.next = e.t as f64;
                    self.idx = 0;
                }
            }
            Kind::Chord => {
                push(out, e);
                let mut tones = [0u8; 4];
                let n = chord_tones(e.key, s.p[0].round().max(0.0) as usize, mask, &mut tones);
                for &p in &tones[..n] {
                    push(out, Ev { key: p, ..e });
                }
            }
            Kind::Scale => {
                if e.vel > 0 {
                    self.map[k] = snap(e.key as i32, mask, if s.p[0] > 0.0 { 1 } else { -1 }) as u8;
                }
                push(out, Ev { key: self.map[k], ..e });
            }
            Kind::Velocity => {
                if e.vel == 0 {
                    return push(out, e);
                }
                let r = if s.p[2] > 0.0 { (self.rand() * 2.0 - 1.0) * s.p[2] } else { 0.0 };
                let v = (e.vel as f32 * s.p[0] + s.p[1] + r).round().clamp(1.0, 127.0) as u8;
                push(out, Ev { vel: v, ..e });
            }
            Kind::Echo => {
                push(out, e);
                if e.vel > 0 {
                    self.map[k] = e.vel;
                }
                let vel0 = self.map[k] as f32;
                let dt = (s.p[0].max(1.0 / 64.0) as f64) * spb;
                let repeats = (s.p[1].round() as i32).clamp(0, 16);
                for r in 1..=repeats {
                    let v = (vel0 * s.p[2].powi(r)).round();
                    let p = e.key as i32 + (s.p[3].round() as i32) * r;
                    if v < 1.0 || !(0..=127).contains(&p) {
                        break;
                    }
                    self.plan(Ev { t: e.t + (dt * r as f64).round() as i64, key: p as u8, vel: if e.vel > 0 { v as u8 } else { 0 } });
                }
            }
            Kind::Random => {
                if e.vel > 0 {
                    let mut p = e.key as i32;
                    if self.rand() < s.p[0] {
                        let d = ((self.rand() * 2.0 - 1.0) * s.p[1]).round() as i32;
                        p = clamp(p + d);
                        if s.p[2] > 0.5 {
                            p = snap(p, mask, if d >= 0 { 1 } else { -1 });
                        }
                    }
                    self.map[k] = p as u8;
                }
                push(out, Ev { key: self.map[k], ..e });
            }
        }
    }
}

fn push(out: &mut Vec<Ev>, e: Ev) {
    if out.len() < out.capacity() {
        out.push(e);
    }
}

// ---------------------------------------------------------------- de keten

/// De keten van één spoor met zijn stand. Vooraf gemaakt; `set` en `run` alloceren niet.
pub struct Chain {
    spec: Spec,
    st: Vec<St>,
    /// Hoe vaak elke toon nu aan staat (wat de keten liet klinken), om bij een andere keten los te laten.
    sounding: [u8; 128],
    a: Vec<Ev>,
    b: Vec<Ev>,
    /// Invoer van deze buffer.
    pub input: Vec<Ev>,
}

impl Default for Chain {
    fn default() -> Chain {
        Chain::new()
    }
}

impl Chain {
    pub fn new() -> Chain {
        Chain {
            spec: Spec::default(),
            st: (0..MAX_STAGES).map(|i| St::new(0x9E37_79B9 ^ (i as u32).wrapping_mul(0x85EB_CA6B))).collect(),
            sounding: [0; 128],
            a: Vec::with_capacity(EVENTS),
            b: Vec::with_capacity(EVENTS),
            input: Vec::with_capacity(EVENTS),
        }
    }

    /// Een event van deze buffer erbij, op volgorde van tijd (zonder te alloceren; vol: weg).
    pub fn input_push(&mut self, e: Ev) {
        if self.input.len() >= self.input.capacity() {
            return;
        }
        let at = self.input.iter().rposition(|x| x.t <= e.t).map_or(0, |i| i + 1);
        self.input.insert(at, e);
    }

    /// Een (andere) keten: is hij anders, dan gaat alles wat klinkt los op `t` en begint de stand opnieuw.
    pub fn set(&mut self, spec: &Spec, t: i64, mut emit: impl FnMut(Ev)) {
        if self.spec == *spec {
            return;
        }
        self.release(t, &mut emit);
        self.spec = *spec;
        for s in self.st.iter_mut() {
            s.reset();
        }
    }

    /// Alles wat klinkt los (de keten gaat weg of verandert).
    pub fn release(&mut self, t: i64, mut emit: impl FnMut(Ev)) {
        for k in 0..128 {
            if self.sounding[k] > 0 {
                emit(Ev { t, key: k as u8, vel: 0 });
                self.sounding[k] = 0;
            }
        }
        for s in self.st.iter_mut() {
            s.reset();
        }
    }

    /// Eén buffer tot monster `t_end`: de invoer (`input`, op volgorde) door de keten, plus wat gepland stond.
    pub fn run(&mut self, t_end: i64, sample_rate: f64, mut emit: impl FnMut(Ev)) {
        let spb = 60.0 / self.spec.bpm.max(1.0) as f64 * sample_rate;
        self.a.clear();
        self.a.extend_from_slice(&self.input);
        self.input.clear();
        for i in 0..self.spec.n as usize {
            self.b.clear();
            let stage = self.spec.stages[i];
            self.st[i].run(&stage, &self.a, t_end, spb, self.spec.scale, &mut self.b);
            std::mem::swap(&mut self.a, &mut self.b);
        }
        for &e in self.a.iter() {
            let s = &mut self.sounding[e.key as usize];
            if e.vel > 0 {
                *s = s.saturating_add(1);
            } else {
                *s = s.saturating_sub(1);
            }
            emit(e);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const C: u16 = 0b1010_1011_0101; // C D E F G A B
    const SR: f64 = 48_000.0;
    /// Bij 120 bpm is een tel 24000 monsters.
    fn spec(stages: &[(Kind, [f32; 4])]) -> Spec {
        let mut s = Spec { scale: C, bpm: 120.0, ..Default::default() };
        for (i, (k, p)) in stages.iter().enumerate() {
            s.stages[i] = Stage { kind: *k, p: *p };
        }
        s.n = stages.len() as u8;
        s
    }
    fn on(t: i64, key: u8) -> Ev {
        Ev { t, key, vel: 100 }
    }
    fn off(t: i64, key: u8) -> Ev {
        Ev { t, key, vel: 0 }
    }
    /// Een keten draaien in buffers van `buf` monsters tot `end`, met de invoer op hun plek.
    fn play(s: &Spec, input: &[Ev], end: i64, buf: i64) -> Vec<Ev> {
        let mut c = Chain::new();
        c.set(s, 0, |_| {});
        let mut out = vec![];
        let mut t = 0;
        while t < end {
            let e = (t + buf).min(end);
            c.input.extend(input.iter().filter(|x| x.t >= t && x.t < e));
            c.run(e, SR, |x| out.push(x));
            t = e;
        }
        out
    }

    #[test]
    fn toonsoort_zoals_keysnap() {
        assert!(in_key(60, C) && !in_key(61, C));
        assert_eq!((snap(61, C, 1), snap(61, C, -1), snap(64, C, 1)), (62, 60, 64));
        // C plus een terts in C is E, plus een kwint G; vanaf C# telt de stap naar D mee (zoals stepInKey): E.
        assert_eq!((step_in_key(60, 2, C), step_in_key(60, 4, C), step_in_key(61, 2, C)), (64, 67, 64));
    }

    #[test]
    fn akkoord_aan_en_los() {
        let s = spec(&[(Kind::Chord, [0.0; 4])]);
        let out = play(&s, &[on(10, 62), off(500, 62)], 1000, 256);
        // D in C: D F A.
        assert_eq!(out, vec![on(10, 62), on(10, 65), on(10, 69), off(500, 62), off(500, 65), off(500, 69)]);
        let maj = spec(&[(Kind::Chord, [2.0, 0.0, 0.0, 0.0])]);
        assert_eq!(play(&maj, &[on(0, 62)], 10, 10).iter().map(|e| e.key).collect::<Vec<_>>(), vec![62, 66, 69]);
    }

    #[test]
    fn toonladder_laat_dezelfde_toon_los() {
        let s = spec(&[(Kind::Scale, [1.0, 0.0, 0.0, 0.0])]);
        assert_eq!(play(&s, &[on(0, 61), off(100, 61)], 200, 64), vec![on(0, 62), off(100, 62)]);
    }

    #[test]
    fn velocity_schaalt_en_begrenst() {
        let s = spec(&[(Kind::Velocity, [0.5, 10.0, 0.0, 0.0])]);
        assert_eq!(play(&s, &[on(0, 60), off(5, 60)], 10, 10), vec![Ev { t: 0, key: 60, vel: 60 }, off(5, 60)]);
        let hard = spec(&[(Kind::Velocity, [2.0, 64.0, 0.0, 0.0])]);
        assert_eq!(play(&hard, &[on(0, 60)], 10, 10)[0].vel, 127);
    }

    #[test]
    fn echo_herhaalt_zachter_en_laat_los() {
        // Een achtste (12000 monsters) later, twee keer, 50% zachter, een octaaf hoger.
        let s = spec(&[(Kind::Echo, [0.5, 2.0, 0.5, 12.0])]);
        let out = play(&s, &[on(0, 60), off(6000, 60)], 40_000, 512);
        assert_eq!(
            out,
            vec![on(0, 60), off(6000, 60), Ev { t: 12000, key: 72, vel: 50 }, off(18000, 72), Ev { t: 24000, key: 84, vel: 25 }, off(30000, 84)]
        );
    }

    #[test]
    fn arpeggiator_tikt_over_buffers_heen() {
        // C en E vastgehouden, zestienden (6000 monsters), gate 50%, omhoog, een octaaf.
        let s = spec(&[(Kind::Arp, [0.25, 0.0, 1.0, 0.5])]);
        let input = [on(100, 60), on(100, 64), off(20_000, 60), off(20_000, 64)];
        let out = play(&s, &input, 40_000, 512);
        let ons: Vec<(i64, u8)> = out.iter().filter(|e| e.vel > 0).map(|e| (e.t, e.key)).collect();
        assert_eq!(ons, vec![(100, 60), (6100, 64), (12100, 60), (18100, 64)]);
        assert_eq!(out.iter().filter(|e| e.vel == 0).count(), 4, "{out:?}");
        assert_eq!(out.iter().find(|e| e.vel == 0).unwrap().t, 3100);
        // In stukjes van 64 of in één keer: hetzelfde.
        assert_eq!(out, play(&s, &input, 40_000, 40_000));
        assert_eq!(out, play(&s, &input, 40_000, 64));
    }

    #[test]
    fn arpeggiator_op_neer_en_octaven() {
        let s = spec(&[(Kind::Arp, [0.25, 2.0, 2.0, 0.5])]);
        let out = play(&s, &[on(0, 60), on(0, 64)], 6000 * 7, 1024);
        // Tonen 60 64 72 76; op-neer zonder de randen dubbel: 60 64 72 76 72 64 60.
        let keys: Vec<u8> = out.iter().filter(|e| e.vel > 0).map(|e| e.key).collect();
        assert_eq!(keys, vec![60, 64, 72, 76, 72, 64, 60]);
    }

    #[test]
    fn keten_achter_elkaar_en_loslaten_bij_een_andere_keten() {
        // Akkoord (drieklank in C) en dan een octaaf hoger via echo zonder herhalingen: drie tonen.
        let s = spec(&[(Kind::Chord, [0.0; 4]), (Kind::Velocity, [1.0, -20.0, 0.0, 0.0])]);
        let mut c = Chain::new();
        c.set(&s, 0, |_| {});
        c.input.push(on(0, 60));
        let mut out = vec![];
        c.run(100, SR, |e| out.push(e));
        assert_eq!(out.iter().map(|e| (e.key, e.vel)).collect::<Vec<_>>(), vec![(60, 80), (64, 80), (67, 80)]);
        // Een andere keten terwijl ze klinken: alle drie los.
        let mut rel = vec![];
        c.set(&spec(&[(Kind::Scale, [1.0; 4])]), 200, |e| rel.push(e));
        assert_eq!(rel, vec![off(200, 60), off(200, 64), off(200, 67)]);
    }

    #[test]
    fn uit_json() {
        let j: SpecJson = serde_json::from_str(r#"{"bpm":90,"scale":4095,"stages":[{"kind":"arp","p":[0.25,0,1,0.8]},{"kind":"nope","p":[]},{"kind":"echo","p":[0.5,3,0.6,0]}]}"#).unwrap();
        let s = Spec::from_json(&j).unwrap();
        assert_eq!((s.n, s.stages[0].kind, s.stages[1].kind, s.bpm), (2, Kind::Arp, Kind::Echo, 90.0));
        assert!(Spec::from_json(&SpecJson { bpm: 120.0, scale: 0, stages: vec![] }).is_none());
    }

    #[test]
    fn geen_allocatie_bij_een_volle_planning() {
        // Veel echo's tegelijk: de planning loopt vol en laat vallen in plaats van te groeien.
        let s = spec(&[(Kind::Echo, [0.125, 16.0, 0.99, 0.0])]);
        let input: Vec<Ev> = (0..100).map(|k| on(k, 20 + k as u8)).collect();
        let out = play(&s, &input, 200_000, 4096);
        assert!(out.len() <= 100 + SCHED);
    }
}
