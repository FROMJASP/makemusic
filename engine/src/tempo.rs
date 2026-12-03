//! Tempo- en maatsoortkaart.
//!
//! Een stuk is een rij delen, elk vanaf een maatnummer met een eigen maatsoort
//! (`sections`), plus tempopunten (`tempos`) op plekken in maten, ook midden in een
//! maat. Een tempopunt met `ramp` wordt geleidelijk bereikt: het tempo loopt
//! rechtlijnig per kwartnoot van het vorige punt naar dit punt, zoals in Pro Tools
//! en Logic. Zonder `tempos` (een scherm van voor app 0.51.0) geldt het tempo van
//! elk deel vanaf zijn begin.
//!
//! Het tempo is in kwartnoten per minuut, zoals in elke DAW: 120 in 6/8 betekent
//! een kwart van een halve seconde, dus een achtste van een kwart seconde en een
//! maat van anderhalve seconde. Precies dezelfde formules als `src/lib/tempoMap.ts`.
//!
//! Alles wat met tijd te maken heeft (waar de klik valt, welke maat er nu speelt)
//! rekent via deze kaart. Maten tellen hier vanaf nul; het scherm telt vanaf een.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Section {
    /// Eerste maat van dit deel, vanaf nul.
    pub start_bar: u32,
    /// Kwartnoten per minuut (alleen gebruikt zonder `tempos`).
    pub bpm: f64,
    /// Teller van de maatsoort: de 6 in 6/8.
    pub num: u32,
    /// Noemer van de maatsoort: de 8 in 6/8. Een macht van twee.
    pub den: u32,
}

/// Een tempopunt: vanaf `bar` (in maten, mag een breuk zijn) geldt `bpm`. Met
/// `ramp` loopt het tempo vanaf het vorige punt geleidelijk hierheen.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct TempoPoint {
    pub bar: f64,
    pub bpm: f64,
    #[serde(default)]
    pub ramp: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct MeterSeg {
    bar: u32,
    /// Kwartnoten vanaf maat 0 tot het begin van dit deel.
    q: f64,
    /// Kwartnoten per maat.
    qpb: f64,
    num: u32,
    den: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct TempoSeg {
    /// Begin in kwartnoten en seconden.
    q: f64,
    t: f64,
    bpm: f64,
    /// Hoe hard het tempo per kwartnoot verandert (0: vast).
    k: f64,
}

#[derive(Clone, Debug, Default, Deserialize)]
struct RawMap {
    sections: Vec<Section>,
    #[serde(default)]
    tempos: Vec<TempoPoint>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(from = "RawMap")]
pub struct TempoMap {
    pub sections: Vec<Section>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tempos: Vec<TempoPoint>,
    #[serde(skip)]
    ms: Vec<MeterSeg>,
    #[serde(skip)]
    ts: Vec<TempoSeg>,
}

impl From<RawMap> for TempoMap {
    fn from(r: RawMap) -> Self {
        let mut m = TempoMap { sections: r.sections, tempos: r.tempos, ms: Vec::new(), ts: Vec::new() };
        m.rebuild();
        m
    }
}

/// Een tik van de klik: waar hij valt en of het de eerste tel van de maat is.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Click {
    pub frame: u64,
    pub accent: bool,
}

/// Waar je bent in het stuk: maat en tel vanaf nul, plus hoe ver in de tel (0 tot 1).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Position {
    pub bar: u32,
    pub beat: u32,
    pub fraction: f64,
}

impl Section {
    /// Hoeveel kwartnoten er in een maat gaan: 4/4 is 4, 6/8 is 3, 3/4 is 3, 7/8 is 3,5.
    pub fn quarters_per_bar(&self) -> f64 {
        self.num as f64 * 4.0 / self.den as f64
    }
    /// Lengte van een tel (een noemer-noot) in seconden, bij het tempo van dit deel.
    pub fn beat_seconds(&self) -> f64 {
        60.0 / self.bpm * 4.0 / self.den as f64
    }
    pub fn bar_seconds(&self) -> f64 {
        self.beat_seconds() * self.num as f64
    }
}

/// Seconden over `dq` kwartnoten vanaf tempo `bpm` dat per kwartnoot `k` verandert.
fn span(bpm: f64, k: f64, dq: f64) -> f64 {
    if k.abs() < 1e-12 {
        dq * 60.0 / bpm
    } else {
        60.0 / k * ((bpm + k * dq) / bpm).ln()
    }
}

impl TempoMap {
    pub fn new(bpm: f64, num: u32, den: u32) -> Self {
        let mut m = Self { sections: vec![Section { start_bar: 0, bpm, num, den }], tempos: Vec::new(), ms: Vec::with_capacity(1), ts: Vec::with_capacity(1) };
        m.rebuild();
        m
    }

    /// Een kaart met delen en tempopunten (het eerste punt op maat 0).
    pub fn with_tempos(sections: Vec<Section>, tempos: Vec<TempoPoint>) -> Self {
        let mut m = Self { sections, tempos, ms: Vec::new(), ts: Vec::new() };
        m.rebuild();
        m
    }

    /// Eén tempo en één maatsoort, zonder te alloceren als er al plek is (voor de audiothread).
    pub fn set_constant(&mut self, bpm: f64, num: u32, den: u32) {
        self.sections.clear();
        self.sections.push(Section { start_bar: 0, bpm, num, den });
        self.tempos.clear();
        self.rebuild();
    }

    /// Rekent de stukken opnieuw uit. Alloceert niet als de lijsten al groot genoeg zijn.
    fn rebuild(&mut self) {
        self.ms.clear();
        for s in &self.sections {
            let q = match self.ms.last() {
                Some(p) => p.q + (s.start_bar.saturating_sub(p.bar)) as f64 * p.qpb,
                None => 0.0,
            };
            self.ms.push(MeterSeg { bar: s.start_bar, q, qpb: s.quarters_per_bar(), num: s.num.max(1), den: s.den.max(1) });
        }
        if self.ms.is_empty() {
            self.ms.push(MeterSeg { bar: 0, q: 0.0, qpb: 4.0, num: 4, den: 4 });
        }
        self.ts.clear();
        let n = if self.tempos.is_empty() { self.sections.len() } else { self.tempos.len() };
        let mut t = 0.0;
        for i in 0..n {
            let (q, bpm) = self.point(i);
            let k = if i + 1 < n {
                let (nq, nb) = self.point(i + 1);
                let ramp = !self.tempos.is_empty() && self.tempos[i + 1].ramp;
                if ramp && nq > q + 1e-12 { (nb - bpm) / (nq - q) } else { 0.0 }
            } else {
                0.0
            };
            if let Some(p) = self.ts.last() {
                t = p.t + span(p.bpm, p.k, q - p.q);
            }
            self.ts.push(TempoSeg { q, t, bpm, k });
        }
        if self.ts.is_empty() {
            self.ts.push(TempoSeg { q: 0.0, t: 0.0, bpm: 120.0, k: 0.0 });
        }
    }

    /// Tempopunt `i` als (kwartnoot, tempo): uit `tempos`, of zonder die uit de delen.
    fn point(&self, i: usize) -> (f64, f64) {
        if self.tempos.is_empty() {
            let s = &self.sections[i];
            (self.q_of_bar(s.start_bar as f64), s.bpm)
        } else {
            let p = &self.tempos[i];
            (self.q_of_bar(p.bar), p.bpm)
        }
    }

    /// Controleert de kaart: oplopende delen, eerste deel op maat nul,
    /// redelijke waarden. Een kaart die hier niet doorheen komt wordt niet gebruikt.
    pub fn validate(&self) -> Result<(), String> {
        if self.sections.is_empty() {
            return Err("no sections".into());
        }
        if self.sections[0].start_bar != 0 {
            return Err("the first section must start at bar zero".into());
        }
        for w in self.sections.windows(2) {
            if w[1].start_bar <= w[0].start_bar {
                return Err("delen moeten oplopen".into());
            }
        }
        for s in &self.sections {
            if !(10.0..=400.0).contains(&s.bpm) {
                return Err(format!("tempo {} valt buiten 10 tot 400", s.bpm));
            }
            if s.num == 0 || s.num > 32 {
                return Err(format!("numerator {} is not allowed", s.num));
            }
            if !matches!(s.den, 1 | 2 | 4 | 8 | 16 | 32) {
                return Err(format!("denominator {} is not a power of two", s.den));
            }
        }
        if !self.tempos.is_empty() {
            if self.tempos[0].bar != 0.0 {
                return Err("the first tempo point must be at bar zero".into());
            }
            for w in self.tempos.windows(2) {
                if !(w[1].bar > w[0].bar) {
                    return Err("tempopunten moeten oplopen".into());
                }
            }
            for p in &self.tempos {
                if !(10.0..=400.0).contains(&p.bpm) || !p.bar.is_finite() {
                    return Err(format!("tempo {} valt buiten 10 tot 400", p.bpm));
                }
            }
        }
        Ok(())
    }

    // ------------------------------------------------------------ maten en kwartnoten

    fn meter_seg(&self, bar: f64) -> &MeterSeg {
        let mut s = &self.ms[0];
        for m in &self.ms {
            if m.bar as f64 <= bar + 1e-9 {
                s = m;
            } else {
                break;
            }
        }
        s
    }

    /// Een plek in maten als kwartnoten vanaf maat 0.
    pub fn q_of_bar(&self, bar: f64) -> f64 {
        let s = self.meter_seg(bar);
        s.q + (bar - s.bar as f64) * s.qpb
    }

    /// Kwartnoten terug naar een plek in maten.
    pub fn bar_of_q(&self, q: f64) -> f64 {
        let mut s = &self.ms[0];
        for m in &self.ms {
            if m.q <= q + 1e-9 {
                s = m;
            } else {
                break;
            }
        }
        s.bar as f64 + (q - s.q) / s.qpb
    }

    // ------------------------------------------------------------ kwartnoten en seconden

    fn tempo_seg_q(&self, q: f64) -> &TempoSeg {
        let mut s = &self.ts[0];
        for x in &self.ts {
            if x.q <= q + 1e-12 {
                s = x;
            } else {
                break;
            }
        }
        s
    }

    pub fn sec_of_q(&self, q: f64) -> f64 {
        let first = &self.ts[0];
        if q <= 0.0 {
            return q * 60.0 / first.bpm;
        }
        let s = self.tempo_seg_q(q);
        s.t + span(s.bpm, s.k, q - s.q)
    }

    pub fn q_of_sec(&self, t: f64) -> f64 {
        let first = &self.ts[0];
        if t <= 0.0 {
            return t * first.bpm / 60.0;
        }
        let mut s = first;
        for x in &self.ts {
            if x.t <= t + 1e-12 {
                s = x;
            } else {
                break;
            }
        }
        let dt = t - s.t;
        if s.k.abs() < 1e-12 {
            s.q + dt * s.bpm / 60.0
        } else {
            s.q + s.bpm * ((s.k * dt / 60.0).exp() - 1.0) / s.k
        }
    }

    /// Het tempo en de maatsoort op een tijdstip (voor het aftellen vanaf daar).
    pub fn tempo_at_seconds(&self, t: f64) -> (f64, u32, u32) {
        let q = self.q_of_sec(t.max(0.0));
        let s = self.tempo_seg_q(q);
        let bpm = s.bpm + s.k * (q - s.q);
        let bar = self.bar_of_q(q);
        let m = self.meter_seg((bar + 1e-9).floor());
        (bpm, m.num, m.den)
    }

    // ------------------------------------------------------------ maten en seconden

    /// Begin van een maat in seconden.
    pub fn bar_start_seconds(&self, bar: u32) -> f64 {
        self.sec_of_q(self.q_of_bar(bar as f64))
    }

    /// Begin van een maat in monsters, afgerond naar het dichtstbijzijnde monster.
    pub fn bar_start_frame(&self, bar: u32, sample_rate: u32) -> u64 {
        (self.bar_start_seconds(bar) * sample_rate as f64).round() as u64
    }

    /// Waar in het stuk een tijdstip valt.
    pub fn position_at(&self, seconds: f64) -> Position {
        let q = self.q_of_sec(seconds.max(0.0));
        let bar = (self.bar_of_q(q) + 1e-9).floor().max(0.0);
        let m = self.meter_seg(bar);
        let beat_q = 4.0 / m.den as f64;
        let into = (q - self.q_of_bar(bar)).max(0.0);
        let beat = (into / beat_q + 1e-9).floor();
        let fraction = ((into - beat * beat_q) / beat_q).max(0.0);
        Position { bar: bar as u32, beat: (beat as u32).min(m.num - 1), fraction }
    }

    /// De eerste tik op of na een monster. De klik tikt op elke tel van de
    /// noemer (in 6/8 dus zes achtsten), met een accent op tel één.
    pub fn click_at_or_after(&self, frame: u64, sample_rate: u32) -> Click {
        let sr = sample_rate as f64;
        let pos = self.position_at(frame as f64 / sr);
        let mut bar = pos.bar;
        let mut beat = pos.beat;
        loop {
            let m = *self.meter_seg(bar as f64);
            let q = self.q_of_bar(bar as f64) + beat as f64 * 4.0 / m.den as f64;
            let at = (self.sec_of_q(q) * sr).round() as u64;
            if at >= frame {
                return Click { frame: at, accent: beat == 0 };
            }
            beat += 1;
            if beat >= m.num {
                beat = 0;
                bar += 1;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48_000;

    fn clicks(map: &TempoMap, count: usize) -> Vec<(u64, bool)> {
        let mut out = vec![];
        let mut f = 0;
        for _ in 0..count {
            let c = map.click_at_or_after(f, SR);
            out.push((c.frame, c.accent));
            f = c.frame + 1;
        }
        out
    }

    // Alle verwachte getallen hieronder zijn met de hand uitgerekend.

    #[test]
    fn vier_vier_op_120() {
        // Een kwart is een halve seconde: 24000 monsters. Een maat is 96000.
        let m = TempoMap::new(120.0, 4, 4);
        assert_eq!(
            clicks(&m, 6),
            vec![(0, true), (24_000, false), (48_000, false), (72_000, false), (96_000, true), (120_000, false)]
        );
        assert_eq!(m.bar_start_frame(3, SR), 288_000);
    }

    #[test]
    fn zes_acht_op_120() {
        // Kwart = 0,5 s, achtste = 0,25 s = 12000 monsters, maat = 6 achtsten = 72000.
        let m = TempoMap::new(120.0, 6, 8);
        assert_eq!(
            clicks(&m, 7),
            vec![
                (0, true), (12_000, false), (24_000, false), (36_000, false),
                (48_000, false), (60_000, false), (72_000, true)
            ]
        );
    }

    #[test]
    fn zeven_acht_en_drie_vier() {
        // 7/8 op 120: maat = 7 x 12000 = 84000. 3/4 op 90: kwart = 2/3 s = 32000, maat 96000.
        assert_eq!(TempoMap::new(120.0, 7, 8).bar_start_frame(1, SR), 84_000);
        assert_eq!(TempoMap::new(90.0, 3, 4).bar_start_frame(1, SR), 96_000);
        assert_eq!(Section { start_bar: 0, bpm: 120.0, num: 7, den: 8 }.quarters_per_bar(), 3.5);
    }

    #[test]
    fn wisseling_van_tempo_en_maatsoort() {
        // Twee maten 4/4 op 120 (samen 192000), dan 3/4 op 60: kwart = 1 s = 48000.
        let m = TempoMap::with_tempos(
            vec![
                Section { start_bar: 0, bpm: 120.0, num: 4, den: 4 },
                Section { start_bar: 2, bpm: 60.0, num: 3, den: 4 },
            ],
            vec![],
        );
        m.validate().unwrap();
        assert_eq!(m.bar_start_frame(2, SR), 192_000);
        assert_eq!(m.bar_start_frame(3, SR), 336_000);
        let after = clicks(&m, 11);
        assert_eq!(after[7], (168_000, false)); // laatste tel van maat 2
        assert_eq!(after[8], (192_000, true)); // eerste tel in 3/4
        assert_eq!(after[9], (240_000, false));
        assert_eq!(after[10], (288_000, false));
        // Positie: 4 seconden is maat 3 (index 2) plus 2 s = tel 3 (index 2) in 3/4.
        assert_eq!(m.position_at(6.0), Position { bar: 2, beat: 2, fraction: 0.0 });
    }

    #[test]
    fn positie_in_de_maat() {
        let m = TempoMap::new(120.0, 4, 4);
        // 2,75 s = maat 1 (vanaf nul) is 2 s, dan 0,75 s = tel 1 plus de helft.
        assert_eq!(m.position_at(2.75), Position { bar: 1, beat: 1, fraction: 0.5 });
    }

    #[test]
    fn foute_kaarten() {
        assert!(TempoMap::new(120.0, 4, 3).validate().is_err());
        assert!(TempoMap::new(0.0, 4, 4).validate().is_err());
        assert!(TempoMap::with_tempos(vec![], vec![]).validate().is_err());
    }

    #[test]
    fn tempopunten_en_maatsoort_zoals_het_scherm() {
        // Zelfde kaart als "kaart A" in verify-theory: 120, vanaf maat 2 in 3/4, vanaf maat 4 60.
        // Maat 2 op 4 s, maat 4 op 7 s (twee maten van 1,5 s), maat 5 op 10 s (3 s per maat).
        let m = TempoMap::with_tempos(
            vec![Section { start_bar: 0, bpm: 120.0, num: 4, den: 4 }, Section { start_bar: 2, bpm: 120.0, num: 3, den: 4 }],
            vec![TempoPoint { bar: 0.0, bpm: 120.0, ramp: false }, TempoPoint { bar: 4.0, bpm: 60.0, ramp: false }],
        );
        m.validate().unwrap();
        assert_eq!(m.bar_start_frame(2, SR), 192_000);
        assert_eq!(m.bar_start_frame(4, SR), 336_000);
        assert_eq!(m.bar_start_frame(5, SR), 480_000);
        // Maat 0 en 1 hebben 8 tikken, maat 2 en 3 elk 3. Na maat 4 een tel per seconde: 7, 8, 9 en 10 s.
        let after: Vec<_> = clicks(&m, 18).into_iter().skip(14).collect();
        assert_eq!(after, vec![(336_000, true), (384_000, false), (432_000, false), (480_000, true)]);
        assert_eq!(m.position_at(8.5), Position { bar: 4, beat: 1, fraction: 0.5 });
        assert_eq!(m.tempo_at_seconds(8.0), (60.0, 3, 4));
    }

    #[test]
    fn ramp() {
        // 60 naar 120 in acht kwartnoten: maat 2 op 8 x ln 2 = 5,545177 s, maat 1 (90 bpm) op 8 x ln 1,5.
        let m = TempoMap::with_tempos(
            vec![Section { start_bar: 0, bpm: 60.0, num: 4, den: 4 }],
            vec![TempoPoint { bar: 0.0, bpm: 60.0, ramp: false }, TempoPoint { bar: 2.0, bpm: 120.0, ramp: true }],
        );
        m.validate().unwrap();
        assert!((m.bar_start_seconds(1) - 3.243_721).abs() < 1e-6);
        assert!((m.bar_start_seconds(2) - 5.545_177).abs() < 1e-6);
        assert!((m.bar_start_seconds(3) - 7.545_177).abs() < 1e-6);
        assert!((m.tempo_at_seconds(m.bar_start_seconds(1)).0 - 90.0).abs() < 1e-9);
        // De tikken worden steeds dichter: elk interval korter dan het vorige, tot maat 2.
        let c = clicks(&m, 9);
        for w in c.windows(3) {
            assert!(w[2].0 - w[1].0 < w[1].0 - w[0].0);
        }
        // Heen en terug.
        for q in [1.0, 3.3, 7.9, 9.5] {
            assert!((m.q_of_sec(m.sec_of_q(q)) - q).abs() < 1e-9);
        }
    }

    #[test]
    fn tempos_uit_json_zoals_het_scherm_ze_stuurt() {
        let m: TempoMap = serde_json::from_str(
            r#"{"sections":[{"start_bar":0,"bpm":120,"num":4,"den":4}],"tempos":[{"bar":0,"bpm":120,"ramp":false},{"bar":1.5,"bpm":60,"ramp":false}]}"#,
        )
        .unwrap();
        m.validate().unwrap();
        // 1,5 maat op 120 is 3 s; daarna een kwart per seconde: maat 2 op 3 + 2 = 5 s.
        assert!((m.bar_start_seconds(2) - 5.0).abs() < 1e-12);
        // Een oud scherm stuurt alleen delen: zoals vroeger.
        let old: TempoMap = serde_json::from_str(r#"{"sections":[{"start_bar":0,"bpm":120,"num":4,"den":4}]}"#).unwrap();
        assert_eq!(old.bar_start_frame(3, SR), 288_000);
    }

    #[test]
    fn constant_zonder_alloceren() {
        let mut m = TempoMap::new(120.0, 4, 4);
        let (a, b) = (m.sections.capacity(), m.ms.capacity());
        m.set_constant(90.0, 3, 4);
        assert_eq!((m.sections.capacity(), m.ms.capacity()), (a, b));
        // 3/4 op 90: een tel is 2/3 s = 32000 monsters.
        assert_eq!(m.bar_start_frame(1, SR), 96_000);
    }
}
