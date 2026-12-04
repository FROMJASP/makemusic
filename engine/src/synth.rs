//! Het eigen instrument van MIDI-sporen: FM met twee operators, zonder samples
//! en zonder licenties van anderen.
//!
//! Stateloos: wat een noot laat horen is een zuivere functie van de tijd sinds
//! zijn begin. Er is dus geen toestand tussen buffers; springen, lussen, vooruit
//! rekenen en werkthreads werken vanzelf, en in stukjes rekenen geeft precies
//! hetzelfde als in een keer. De formule staat ook in scripts/parity.mjs (als
//! onafhankelijke controle) en moet daarmee gelijk blijven.

use serde::Deserialize;
use std::f64::consts::TAU;

/// Een noot zoals het scherm hem doorgeeft: in seconden op de tijdbalk.
#[derive(Clone, Debug, Deserialize)]
pub struct NoteSpec {
    pub start: f64,
    pub length: f64,
    pub pitch: f64,
    pub vel: f64,
    /// Release velocity (1 tot 127); 0 is niet gezet. Alleen voor plug-ins en extern.
    #[serde(default)]
    pub rel: f64,
    /// MIDI-kanaal 0 tot 15 (MPE: elke noot een eigen kanaal, docs/pianoroll.md stap 7). Alleen voor
    /// plug-ins en extern; het eigen instrument negeert het.
    #[serde(default)]
    pub ch: u8,
}

/// De klank van een preset.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Preset {
    /// Frequentie van de modulator ten opzichte van de draaggolf.
    pub ratio: f64,
    /// Modulatie-index bij de aanslag en daarna (sterft uit met `idecay` seconden).
    pub i0: f64,
    pub i1: f64,
    pub idecay: f64,
    /// ADSR in seconden (sustain als fractie).
    pub attack: f64,
    pub decay: f64,
    pub sustain: f64,
    pub release: f64,
    pub level: f64,
    /// Een tweede draaggolf iets hoger gestemd (verhouding), 0: geen.
    pub detune: f64,
}

pub fn preset(name: &str) -> Preset {
    match name {
        "bass" => Preset { ratio: 1.0, i0: 2.2, i1: 0.8, idecay: 0.15, attack: 0.003, decay: 0.6, sustain: 0.5, release: 0.08, level: 0.24, detune: 0.0 },
        "pluck" => Preset { ratio: 2.0, i0: 4.0, i1: 0.0, idecay: 0.08, attack: 0.002, decay: 0.35, sustain: 0.0, release: 0.1, level: 0.22, detune: 0.0 },
        "pad" => Preset { ratio: 1.0, i0: 1.2, i1: 1.2, idecay: 1.0, attack: 0.4, decay: 1.0, sustain: 0.8, release: 0.8, level: 0.13, detune: 1.006 },
        "lead" => Preset { ratio: 1.0, i0: 2.5, i1: 2.0, idecay: 0.3, attack: 0.01, decay: 0.3, sustain: 0.8, release: 0.12, level: 0.15, detune: 1.003 },
        // "keys" en alles wat we niet kennen: een elektrische piano.
        _ => Preset { ratio: 1.0, i0: 3.0, i1: 0.3, idecay: 0.4, attack: 0.003, decay: 1.5, sustain: 0.0, release: 0.25, level: 0.22, detune: 0.0 },
    }
}

impl Preset {
    /// De envelope terwijl de toets ingedrukt is, `t` seconden na de aanslag.
    fn held(&self, t: f64) -> f64 {
        if t < self.attack {
            t / self.attack
        } else {
            self.sustain + (1.0 - self.sustain) * (-(t - self.attack) / self.decay).exp()
        }
    }

    /// De envelope `t` seconden na de aanslag van een noot van `len` seconden.
    pub fn env(&self, t: f64, len: f64) -> f64 {
        if t < 0.0 {
            return 0.0;
        }
        if t < len {
            return self.held(t);
        }
        let x = (t - len) / self.release;
        if x >= 1.0 {
            return 0.0;
        }
        self.held(len) * (1.0 - x).powi(3)
    }

    /// Wat een noot laat horen, `t` seconden na de aanslag.
    pub fn sample(&self, t: f64, len: f64, pitch: f64, vel: f64) -> f64 {
        let e = self.env(t, len);
        if e == 0.0 {
            return 0.0;
        }
        let f = 440.0 * 2f64.powf((pitch - 69.0) / 12.0);
        let index = self.i1 + (self.i0 - self.i1) * (-t / self.idecay).exp();
        let m = (TAU * f * self.ratio * t).sin();
        let mut v = (TAU * f * t + index * m).sin();
        if self.detune > 0.0 {
            let fd = f * self.detune;
            let md = (TAU * fd * self.ratio * t).sin();
            v = 0.5 * (v + (TAU * fd * t + index * md).sin());
        }
        self.level * (vel.clamp(1.0, 127.0) / 127.0).powf(1.6) * e * v
    }
}

/// Een noot klaar voor de audiothread: in monsters.
#[derive(Clone, Copy, Debug)]
pub struct NotePlan {
    pub start: i64,
    /// Lengte met de toets ingedrukt, in seconden.
    pub len: f64,
    /// Tot waar hij klinkt (met de release), in monsters.
    pub end: i64,
    pub pitch: f64,
    pub vel: f64,
}

/// De noten van een spoor met het eigen instrument, op volgorde van begin.
pub struct SynthPlan {
    pub preset: Preset,
    pub notes: Vec<NotePlan>,
    /// De langste noot met release, in monsters: zo ver terug zoeken naar noten die nog klinken.
    span: i64,
    sr: f64,
}

impl SynthPlan {
    pub fn new(preset: Preset, notes: &[NoteSpec], sample_rate: u32) -> SynthPlan {
        let sr = sample_rate as f64;
        let mut plans: Vec<NotePlan> = notes
            .iter()
            .filter(|n| n.length > 0.0 && n.start.is_finite())
            .map(|n| {
                let start = (n.start * sr).round() as i64;
                let end = start + ((n.length + preset.release) * sr).ceil() as i64 + 1;
                NotePlan { start, len: n.length, end, pitch: n.pitch, vel: n.vel }
            })
            .collect();
        plans.sort_by_key(|n| n.start);
        let span = plans.iter().map(|n| n.end - n.start).max().unwrap_or(0);
        SynthPlan { preset, notes: plans, span, sr }
    }

    /// Telt de noten op in `out` (mono) voor de monsters `from..from + out.len()`.
    /// Een noot die al klonk voor `entry` (het afspelen begon midden in de noot)
    /// komt in `edge` monsters op, tegen een tik. Geeft terug of er iets klonk.
    pub fn render(&self, from: i64, entry: i64, edge: f64, out: &mut [f32]) -> bool {
        let n = out.len() as i64;
        let first = self.notes.partition_point(|x| x.start < from - self.span);
        let mut any = false;
        for note in &self.notes[first..] {
            if note.start >= from + n {
                break;
            }
            let a = note.start.max(from);
            let b = note.end.min(from + n);
            if a >= b {
                continue;
            }
            any = true;
            for at in a..b {
                let t = (at - note.start) as f64 / self.sr;
                let mut v = self.preset.sample(t, note.len, note.pitch, note.vel);
                if note.start < entry && edge > 0.0 {
                    v *= ((at - entry) as f64 / edge).clamp(0.0, 1.0);
                }
                out[(at - from) as usize] += v as f32;
            }
        }
        any
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan() -> SynthPlan {
        let notes = [
            NoteSpec { start: 0.0, length: 0.5, pitch: 60.0, vel: 100.0, rel: 0.0, ch: 0 },
            NoteSpec { start: 0.25, length: 1.0, pitch: 64.0, vel: 80.0, rel: 0.0, ch: 0 },
            NoteSpec { start: 0.25, length: 1.0, pitch: 67.0, vel: 127.0, rel: 0.0, ch: 0 },
        ];
        SynthPlan::new(preset("pad"), &notes, 48000)
    }

    #[test]
    fn in_stukjes_is_hetzelfde_als_in_een_keer() {
        let p = plan();
        let mut whole = vec![0f32; 96000];
        p.render(0, 0, 192.0, &mut whole);
        let mut parts = vec![0f32; 96000];
        for (k, chunk) in parts.chunks_mut(441).enumerate() {
            p.render(k as i64 * 441, 0, 192.0, chunk);
        }
        assert_eq!(whole, parts);
    }

    #[test]
    fn begint_en_eindigt_zonder_tik() {
        for name in ["keys", "bass", "pluck", "pad", "lead"] {
            let pr = preset(name);
            // Het eerste monster is stil, en na de release ook.
            assert_eq!(pr.sample(0.0, 0.5, 60.0, 100.0), 0.0, "{name}");
            assert!(pr.env(0.5 + pr.release, 0.5).abs() < 1e-12, "{name}");
            // Vlak voor het eind van de release bijna stil.
            assert!(pr.env(0.5 + pr.release * 0.99, 0.5) < 1e-5, "{name}");
        }
    }

    #[test]
    fn een_akkoord_blijft_onder_nul() {
        for name in ["keys", "bass", "pluck", "pad", "lead"] {
            let notes: Vec<NoteSpec> = [48.0, 60.0, 64.0, 67.0].iter().map(|&p| NoteSpec { start: 0.0, length: 2.0, pitch: p, vel: 127.0, rel: 0.0, ch: 0 }).collect();
            let p = SynthPlan::new(preset(name), &notes, 48000);
            let mut out = vec![0f32; 48000 * 3];
            p.render(0, 0, 0.0, &mut out);
            let peak = out.iter().fold(0f32, |m, v| m.max(v.abs()));
            assert!(peak < 1.0 && peak > 0.05, "{name}: {peak}");
        }
    }

    #[test]
    fn midden_in_een_noot_beginnen_komt_op() {
        let p = plan();
        let mut out = vec![0f32; 480];
        p.render(12000, 12000, 192.0, &mut out);
        assert_eq!(out[0], 0.0);
        assert!(out[300].abs() > 0.0);
    }
}
