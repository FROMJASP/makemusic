//! Tempo- en maatsoortkaart.
//!
//! Een stuk is een rij delen, elk vanaf een maatnummer met een eigen tempo en
//! maatsoort. Het tempo is in kwartnoten per minuut, zoals in elke DAW: 120 in
//! 6/8 betekent een kwart van een halve seconde, dus een achtste van een kwart
//! seconde en een maat van anderhalve seconde.
//!
//! Alles wat met tijd te maken heeft (waar de klik valt, waar een opname op de
//! tijdbalk hoort, welke maat er nu speelt) rekent via deze kaart. Maten tellen
//! hier vanaf nul; het scherm telt vanaf een.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Section {
    /// Eerste maat van dit deel, vanaf nul.
    pub start_bar: u32,
    /// Kwartnoten per minuut.
    pub bpm: f64,
    /// Teller van de maatsoort: de 6 in 6/8.
    pub num: u32,
    /// Noemer van de maatsoort: de 8 in 6/8. Een macht van twee.
    pub den: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TempoMap {
    pub sections: Vec<Section>,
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
    /// Lengte van een tel (een noemer-noot) in seconden.
    pub fn beat_seconds(&self) -> f64 {
        60.0 / self.bpm * 4.0 / self.den as f64
    }
    pub fn bar_seconds(&self) -> f64 {
        self.beat_seconds() * self.num as f64
    }
}

impl TempoMap {
    pub fn new(bpm: f64, num: u32, den: u32) -> Self {
        Self { sections: vec![Section { start_bar: 0, bpm, num, den }] }
    }

    /// Controleert de kaart: oplopende delen, eerste deel op maat nul,
    /// redelijke waarden. Een kaart die hier niet doorheen komt wordt niet gebruikt.
    pub fn validate(&self) -> Result<(), String> {
        if self.sections.is_empty() {
            return Err("geen delen".into());
        }
        if self.sections[0].start_bar != 0 {
            return Err("het eerste deel moet bij maat nul beginnen".into());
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
                return Err(format!("teller {} kan niet", s.num));
            }
            if !matches!(s.den, 1 | 2 | 4 | 8 | 16 | 32) {
                return Err(format!("noemer {} is geen macht van twee", s.den));
            }
        }
        Ok(())
    }

    /// Het deel waar een maat in valt, en de begintijd van dat deel in seconden.
    fn section_for_bar(&self, bar: u32) -> (usize, f64) {
        let mut t = 0.0;
        for (i, s) in self.sections.iter().enumerate() {
            let next = self.sections.get(i + 1);
            match next {
                Some(n) if bar >= n.start_bar => {
                    t += (n.start_bar - s.start_bar) as f64 * s.bar_seconds();
                }
                _ => return (i, t),
            }
        }
        unreachable!("validate zorgt dat er een deel is")
    }

    /// Begin van een maat in seconden.
    pub fn bar_start_seconds(&self, bar: u32) -> f64 {
        let (i, t) = self.section_for_bar(bar);
        let s = &self.sections[i];
        t + (bar - s.start_bar) as f64 * s.bar_seconds()
    }

    /// Begin van een maat in monsters, afgerond naar het dichtstbijzijnde monster.
    pub fn bar_start_frame(&self, bar: u32, sample_rate: u32) -> u64 {
        (self.bar_start_seconds(bar) * sample_rate as f64).round() as u64
    }

    /// Waar in het stuk een tijdstip valt.
    pub fn position_at(&self, seconds: f64) -> Position {
        let mut t = 0.0;
        for (i, s) in self.sections.iter().enumerate() {
            let span = self
                .sections
                .get(i + 1)
                .map(|n| (n.start_bar - s.start_bar) as f64 * s.bar_seconds());
            if let Some(span) = span {
                if seconds >= t + span {
                    t += span;
                    continue;
                }
            }
            let into = (seconds - t).max(0.0);
            let bars = (into / s.bar_seconds()).floor();
            let in_bar = into - bars * s.bar_seconds();
            let beat = (in_bar / s.beat_seconds()).floor();
            let fraction = (in_bar - beat * s.beat_seconds()) / s.beat_seconds();
            return Position {
                bar: s.start_bar + bars as u32,
                beat: (beat as u32).min(s.num - 1),
                fraction,
            };
        }
        unreachable!("validate zorgt dat er een deel is")
    }

    /// De eerste tik op of na een monster. De klik tikt op elke tel van de
    /// noemer (in 6/8 dus zes achtsten), met een accent op tel één.
    pub fn click_at_or_after(&self, frame: u64, sample_rate: u32) -> Click {
        let sr = sample_rate as f64;
        let pos = self.position_at(frame as f64 / sr);
        let mut bar = pos.bar;
        let mut beat = pos.beat;
        loop {
            let (i, _) = self.section_for_bar(bar);
            let s = self.sections[i];
            let at = ((self.bar_start_seconds(bar) + beat as f64 * s.beat_seconds()) * sr).round() as u64;
            if at >= frame {
                return Click { frame: at, accent: beat == 0 };
            }
            beat += 1;
            if beat >= s.num {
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
        let m = TempoMap {
            sections: vec![
                Section { start_bar: 0, bpm: 120.0, num: 4, den: 4 },
                Section { start_bar: 2, bpm: 60.0, num: 3, den: 4 },
            ],
        };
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
        assert!(TempoMap { sections: vec![] }.validate().is_err());
    }
}
