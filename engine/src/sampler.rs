//! De sampler (docs/sampler.md), zoals Simpler en Quick Sampler: een take als instrument. One-shot (het hele stuk, noot-uit
//! doet niets), classic (toonhoogte over het toetsenbord vanaf de root, loop, ADSR, filter) en slice (stukje i op noot
//! 36 + i). Het geluid en de instellingen zitten in een `SamplerSound` (gemaakt buiten de audiothread, gedeeld via een
//! `Arc`); een noot is een stem. Alleen het filter heeft toestand: per noot in de plan, vooraf gemaakt. Dezelfde rekensom
//! staat los in scripts/parity.mjs (verify:parity variant `sampler`): verander je hier iets, dan daar ook.

use crate::synth::NoteSpec;
use serde::Deserialize;
use std::cell::UnsafeCell;
use std::sync::Arc;

/// Kortste aan- en uitloop (seconden): geen tik.
pub const MIN_RAMP: f64 = 0.002;
/// De eerste noot van slice-stand (C1).
pub const SLICE_BASE: i32 = 36;
/// Zo lang mag een sample zijn (seconden): langer wordt afgekapt.
pub const MAX_SECONDS: f64 = 600.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Oneshot,
    Classic,
    Slice,
}

/// Wat het scherm stuurt (`InstrumentSpec::Sampler`), tijden in seconden van de take.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SamplerSpec {
    pub take_id: String,
    pub mode: Mode,
    #[serde(default = "root")]
    pub root: f64,
    #[serde(default)]
    pub start: f64,
    /// Het eind (0 of minder: het eind van de take).
    #[serde(default)]
    pub end: f64,
    #[serde(default)]
    pub loop_on: bool,
    #[serde(default)]
    pub loop_start: f64,
    #[serde(default)]
    pub loop_end: f64,
    /// ADSR: seconden, seconden, niveau 0 tot 1, seconden.
    #[serde(default)]
    pub attack: f64,
    #[serde(default)]
    pub decay: f64,
    #[serde(default = "one")]
    pub sustain: f64,
    #[serde(default = "release")]
    pub release: f64,
    /// Laagdoorlaat in Hz (20000 of meer: uit) en resonantie 0 tot 1.
    #[serde(default = "open")]
    pub cutoff: f64,
    #[serde(default)]
    pub res: f64,
    #[serde(default)]
    pub gain_db: f64,
    /// Begin van elk stukje (seconden); het eerste stukje begint bij `start` als de lijst leeg is.
    #[serde(default)]
    pub slices: Vec<f64>,
}
fn root() -> f64 {
    60.0
}
fn one() -> f64 {
    1.0
}
fn release() -> f64 {
    0.05
}
fn open() -> f64 {
    20000.0
}

/// Het geluid en de instellingen in monsters, klaar voor de audiothread.
pub struct SamplerSound {
    pub ch: Vec<Vec<f32>>,
    pub mode: Mode,
    pub root: f64,
    pub start: f64,
    pub end: f64,
    pub loop_on: bool,
    pub loop_start: f64,
    pub loop_end: f64,
    pub attack: f64,
    pub decay: f64,
    pub sustain: f64,
    pub release: f64,
    pub gain: f64,
    /// Biquad (b0, b1, b2, a1, a2), of None als het filter open staat.
    pub filter: Option<[f64; 5]>,
    /// Grenzen van de stukjes in monsters: stukje i is `edges[i]..edges[i + 1]`.
    pub edges: Vec<f64>,
    pub sr: f64,
}

/// RBJ-laagdoorlaat; None als hij open staat.
pub fn lowpass(cutoff: f64, res: f64, sr: f64) -> Option<[f64; 5]> {
    if !cutoff.is_finite() || cutoff >= 19999.0 || cutoff >= sr * 0.49 {
        return None;
    }
    let w0 = 2.0 * std::f64::consts::PI * cutoff.max(10.0) / sr;
    let q = std::f64::consts::FRAC_1_SQRT_2 + res.clamp(0.0, 1.0) * 9.3;
    let (s, c) = w0.sin_cos();
    let alpha = s / (2.0 * q);
    let a0 = 1.0 + alpha;
    Some([(1.0 - c) / 2.0 / a0, (1.0 - c) / a0, (1.0 - c) / 2.0 / a0, -2.0 * c / a0, (1.0 - alpha) / a0])
}

impl SamplerSound {
    /// Uit de spec en de monsters van de take (een of twee kanalen, op de samplerate van de motor).
    pub fn new(spec: &SamplerSpec, ch: Vec<Vec<f32>>, sample_rate: u32) -> SamplerSound {
        let sr = sample_rate as f64;
        let mut ch: Vec<Vec<f32>> = ch.into_iter().take(2).collect();
        let max = (MAX_SECONDS * sr) as usize;
        for c in ch.iter_mut() {
            c.truncate(max);
        }
        let frames = ch.first().map(|c| c.len()).unwrap_or(0) as f64;
        let start = (spec.start.max(0.0) * sr).min(frames);
        let end = if spec.end > 0.0 { (spec.end * sr).min(frames) } else { frames }.max(start);
        let loop_start = (spec.loop_start * sr).clamp(start, end);
        let loop_end = if spec.loop_end > 0.0 { (spec.loop_end * sr).clamp(loop_start, end) } else { end };
        let mut edges: Vec<f64> = spec.slices.iter().map(|s| (s * sr).clamp(start, end)).filter(|s| *s < end).collect();
        edges.sort_by(|a, b| a.partial_cmp(b).unwrap());
        edges.dedup_by(|a, b| (*a - *b).abs() < 1.0);
        if edges.first().is_none_or(|f| *f > start + 0.5) {
            edges.insert(0, start);
        }
        edges.push(end);
        SamplerSound {
            ch,
            mode: spec.mode,
            root: spec.root,
            start,
            end,
            loop_on: spec.loop_on && loop_end - loop_start >= 4.0,
            loop_start,
            loop_end,
            attack: spec.attack.max(MIN_RAMP),
            decay: spec.decay.max(0.0),
            sustain: spec.sustain.clamp(0.0, 1.0),
            release: spec.release.max(MIN_RAMP),
            gain: 10f64.powf(spec.gain_db / 20.0),
            filter: lowpass(spec.cutoff, spec.res, sr),
            edges,
            sr,
        }
    }

    pub fn stereo(&self) -> bool {
        self.ch.len() == 2
    }

    /// Waar een noot speelt: (begin, eind, snelheid, houdt hij rekening met noot-uit), of None (geen stukje).
    pub fn region(&self, pitch: f64) -> Option<(f64, f64, f64, bool)> {
        match self.mode {
            Mode::Classic => Some((self.start, self.end, 2f64.powf((pitch - self.root) / 12.0), true)),
            Mode::Oneshot => Some((self.start, self.end, 1.0, false)),
            Mode::Slice => {
                let k = pitch.round() as i32 - SLICE_BASE;
                if k < 0 || k as usize + 1 >= self.edges.len() {
                    return None;
                }
                Some((self.edges[k as usize], self.edges[k as usize + 1], 1.0, false))
            }
        }
    }

    /// Hoe lang een noot klinkt (seconden), met release.
    pub fn duration(&self, len: f64, pitch: f64) -> f64 {
        let Some((b, e, rate, gated)) = self.region(pitch) else { return 0.0 };
        let sample = (e - b) / rate / self.sr;
        if gated {
            if self.loop_on { len + self.release } else { (len + self.release).min(sample) }
        } else {
            sample
        }
    }

    /// De omhullende op tijd `t` (seconden) van een noot die `len` ingedrukt was.
    pub fn env(&self, t: f64, len: f64) -> f64 {
        let held = |t: f64| {
            if t < self.attack {
                t / self.attack
            } else if t < self.attack + self.decay && self.decay > 0.0 {
                1.0 - (1.0 - self.sustain) * (t - self.attack) / self.decay
            } else {
                self.sustain
            }
        };
        if t < len {
            held(t)
        } else {
            (held(len) * (1.0 - (t - len) / self.release)).max(0.0)
        }
    }

    /// Monster `i` (vanaf het begin van de noot) van een noot, per kanaal, vóór het filter. None: de noot is voorbij.
    #[inline]
    pub fn voice(&self, i: i64, len: f64, pitch: f64, vel: f64) -> Option<[f64; 2]> {
        let (begin, stop, rate, gated) = self.region(pitch)?;
        let mut pos = begin + i as f64 * rate;
        if gated && self.loop_on && pos >= self.loop_end {
            pos = self.loop_start + (pos - self.loop_start) % (self.loop_end - self.loop_start);
        } else if pos >= stop {
            return None;
        }
        let t = i as f64 / self.sr;
        let mut g = self.gain * vel / 127.0;
        if gated {
            g *= self.env(t, len);
        } else {
            // Geen noot-uit: alleen aan het begin en vlak voor het eind een korte loop.
            g *= (t / MIN_RAMP).min(1.0) * ((stop - pos) / (MIN_RAMP * self.sr * rate)).min(1.0);
        }
        let l = hermite(&self.ch[0], pos) * g;
        let r = if self.stereo() { hermite(&self.ch[1], pos) * g } else { l };
        Some([l, r])
    }
}

/// 4-punts Hermite (Catmull-Rom) op plek `x`; buiten het bestand stilte.
#[inline]
pub fn hermite(s: &[f32], x: f64) -> f64 {
    let i = x.floor();
    let f = x - i;
    let i = i as i64;
    let at = |k: i64| if k >= 0 && (k as usize) < s.len() { s[k as usize] as f64 } else { 0.0 };
    let (y0, y1, y2, y3) = (at(i - 1), at(i), at(i + 1), at(i + 2));
    let c = (y2 - y0) * 0.5;
    y1 + f * (c + f * (y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3 + f * (1.5 * (y1 - y2) + 0.5 * (y3 - y0))))
}

/// Het geluid van een sampler-spec uit de takes van de motor. Een take van schijf wordt één keer gelezen. Gedeeld tussen
/// arrangementen zolang spec en take gelijk blijven (een bewerking elders kopieert het geluid niet opnieuw). Niet op de
/// audiothread.
pub fn sound_for(spec: &SamplerSpec, samples: &std::collections::HashMap<String, Arc<crate::arrange::Sample>>, sample_rate: u32) -> Option<Arc<SamplerSound>> {
    use std::sync::{Mutex, Weak};
    static CACHE: Mutex<Vec<(String, Weak<SamplerSound>)>> = Mutex::new(Vec::new());
    let sample = samples.get(&spec.take_id)?;
    let key = format!("{:?}|{:p}|{sample_rate}", spec, Arc::as_ptr(sample));
    let mut cache = CACHE.lock().unwrap();
    cache.retain(|(_, w)| w.strong_count() > 0);
    if let Some(s) = cache.iter().find(|(k, _)| *k == key).and_then(|(_, w)| w.upgrade()) {
        return Some(s);
    }
    let frames = sample.frames().min((MAX_SECONDS * sample_rate as f64) as usize);
    let n = sample.channel_count().clamp(1, 2);
    let ch: Vec<Vec<f32>> = if sample.disk.is_none() {
        sample.channels.iter().take(n).map(|c| c[..frames.min(c.len())].to_vec()).collect()
    } else {
        let mut tap = sample.tap(true);
        (0..n).map(|c| (0..frames).map(|i| tap.get(c, i)).collect()).collect()
    };
    let s = Arc::new(SamplerSound::new(spec, ch, sample_rate));
    cache.push((key, Arc::downgrade(&s)));
    Some(s)
}

#[derive(Clone, Copy, Debug)]
struct NotePlan {
    start: i64,
    end: i64,
    len: f64,
    pitch: f64,
    vel: f64,
}

/// De filtertoestand van een noot: geldig als het afspelen precies bij `next` doorgaat.
#[derive(Clone, Copy, Default)]
struct VState {
    next: i64,
    z: [[f64; 2]; 2],
}

/// De noten van een spoor met de sampler, op volgorde van begin.
pub struct SamplerPlan {
    pub sound: Arc<SamplerSound>,
    notes: Vec<NotePlan>,
    state: Vec<UnsafeCell<VState>>,
    span: i64,
}

// SAFETY: een spoor wordt per buffer door één thread gerekend (de rekenthread of één werkthread); de toestand per noot
// wordt alleen in `render` aangeraakt.
unsafe impl Sync for SamplerPlan {}

impl SamplerPlan {
    pub fn new(sound: Arc<SamplerSound>, notes: &[NoteSpec]) -> SamplerPlan {
        let sr = sound.sr;
        let mut plans: Vec<NotePlan> = notes
            .iter()
            .filter(|n| n.length > 0.0 && n.start.is_finite())
            .filter_map(|n| {
                let d = sound.duration(n.length, n.pitch);
                if d <= 0.0 {
                    return None;
                }
                let start = (n.start * sr).round() as i64;
                Some(NotePlan { start, end: start + (d * sr).ceil() as i64 + 1, len: n.length, pitch: n.pitch, vel: n.vel })
            })
            .collect();
        plans.sort_by_key(|n| n.start);
        let span = plans.iter().map(|n| n.end - n.start).max().unwrap_or(0);
        let state = plans.iter().map(|_| UnsafeCell::new(VState { next: i64::MIN, z: [[0.0; 2]; 2] })).collect();
        SamplerPlan { sound, notes: plans, state, span }
    }

    pub fn stereo(&self) -> bool {
        self.sound.stereo()
    }

    /// Telt de noten op voor de monsters `from..from + n`: mono in `mono`, stereo in `left`/`right`. Een noot die al klonk
    /// voor `entry` komt in `edge` monsters op (zoals de synth). Geeft terug of er iets klonk.
    pub fn render(&self, from: i64, entry: i64, edge: f64, mono: &mut [f32], left: &mut [f32], right: &mut [f32]) -> bool {
        let n = mono.len().min(left.len()).min(right.len()) as i64;
        let s = &*self.sound;
        let stereo = s.stereo();
        let first = self.notes.partition_point(|x| x.start < from - self.span);
        let mut any = false;
        for (k, note) in self.notes.iter().enumerate().skip(first) {
            if note.start >= from + n {
                break;
            }
            let a = note.start.max(from);
            let b = note.end.min(from + n);
            if a >= b {
                continue;
            }
            any = true;
            // SAFETY: zie `unsafe impl Sync`.
            let st = unsafe { &mut *self.state[k].get() };
            if st.next != a {
                st.z = [[0.0; 2]; 2];
            }
            for at in a..b {
                let Some(mut v) = s.voice(at - note.start, note.len, note.pitch, note.vel) else { break };
                if let Some(f) = s.filter {
                    for c in 0..2 {
                        let x = v[c];
                        let y = f[0] * x + st.z[c][0];
                        st.z[c][0] = f[1] * x - f[3] * y + st.z[c][1];
                        st.z[c][1] = f[2] * x - f[4] * y;
                        v[c] = y;
                    }
                }
                if note.start < entry && edge > 0.0 {
                    let g = ((at - entry) as f64 / edge).clamp(0.0, 1.0);
                    v[0] *= g;
                    v[1] *= g;
                }
                let j = (at - from) as usize;
                if stereo {
                    left[j] += v[0] as f32;
                    right[j] += v[1] as f32;
                } else {
                    mono[j] += v[0] as f32;
                }
            }
            st.next = b;
        }
        any
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(n: usize, f: f64) -> Vec<f32> {
        (0..n).map(|i| (i as f64 * f * 2.0 * std::f64::consts::PI / 48000.0).sin() as f32 * 0.5).collect()
    }
    fn spec(mode: Mode) -> SamplerSpec {
        SamplerSpec { take_id: "t".into(), mode, root: 60.0, start: 0.0, end: 0.0, loop_on: false, loop_start: 0.0, loop_end: 0.0, attack: 0.005, decay: 0.1, sustain: 0.6, release: 0.1, cutoff: 20000.0, res: 0.0, gain_db: 0.0, slices: vec![] }
    }
    fn note(start: f64, length: f64, pitch: f64) -> NoteSpec {
        NoteSpec { start, length, pitch, vel: 127.0, rel: 0.0, ch: 0 }
    }
    fn render(p: &SamplerPlan, frames: usize, block: usize) -> Vec<f32> {
        let mut m = vec![0f32; frames];
        let (mut l, mut r) = (vec![0f32; frames], vec![0f32; frames]);
        let mut at = 0;
        while at < frames {
            let e = (at + block).min(frames);
            p.render(at as i64, 0, 0.0, &mut m[at..e], &mut l[at..e], &mut r[at..e]);
            at = e;
        }
        m
    }

    #[test]
    fn in_stukjes_is_hetzelfde_als_in_een_keer_ook_met_filter() {
        let mut sp = spec(Mode::Classic);
        sp.cutoff = 1500.0;
        sp.res = 0.4;
        sp.loop_on = true;
        sp.loop_start = 0.2;
        sp.loop_end = 0.4;
        let s = Arc::new(SamplerSound::new(&sp, vec![sine(48000, 440.0)], 48000));
        let notes = [note(0.0, 1.5, 60.0), note(0.3, 0.5, 67.0), note(0.31, 0.2, 48.0)];
        let whole = render(&SamplerPlan::new(s.clone(), &notes), 96000, 96000);
        let parts = render(&SamplerPlan::new(s, &notes), 96000, 333);
        assert_eq!(whole, parts);
        assert!(whole.iter().any(|v| v.abs() > 0.1));
    }

    #[test]
    fn classic_volgt_de_toonhoogte_en_de_lus() {
        // Een octaaf hoger leest twee keer zo snel: monster i is bron 2i.
        let src: Vec<f32> = (0..48000).map(|i| i as f32 / 48000.0).collect();
        let mut sp = spec(Mode::Classic);
        sp.attack = 0.0;
        sp.sustain = 1.0;
        let s = SamplerSound::new(&sp, vec![src.clone()], 48000);
        let v = s.voice(1000, 1.0, 72.0, 127.0).unwrap()[0];
        assert!((v - src[2000] as f64).abs() < 1e-6, "{v}");
        // Met lus 0,25 tot 0,5 s: voorbij het eind van de lus terug naar het begin.
        sp.loop_on = true;
        sp.loop_start = 0.25;
        sp.loop_end = 0.5;
        let s = SamplerSound::new(&sp, vec![src.clone()], 48000);
        let v = s.voice(24000 + 600, 2.0, 60.0, 127.0).unwrap()[0];
        assert!((v - src[12000 + 600] as f64).abs() < 1e-6, "{v}");
        // Zonder lus: na het eind stil.
        assert!(SamplerSound::new(&spec(Mode::Classic), vec![src], 48000).voice(48001, 5.0, 60.0, 127.0).is_none());
    }

    #[test]
    fn oneshot_speelt_door_na_noot_uit_en_slice_kiest_het_stukje() {
        let src: Vec<f32> = (0..48000).map(|i| i as f32 / 48000.0).collect();
        let s = SamplerSound::new(&spec(Mode::Oneshot), vec![src.clone()], 48000);
        assert!(s.voice(30000, 0.01, 90.0, 127.0).is_some());
        assert!((s.duration(0.01, 60.0) - 1.0).abs() < 1e-9);
        let mut sp = spec(Mode::Slice);
        sp.slices = vec![0.0, 0.25, 0.5];
        let s = SamplerSound::new(&sp, vec![src.clone()], 48000);
        assert_eq!(s.region(37.0).map(|r| (r.0, r.1)), Some((12000.0, 24000.0)));
        assert_eq!(s.region(38.0).map(|r| (r.0, r.1)), Some((24000.0, 48000.0)));
        assert!(s.region(39.0).is_none() && s.region(35.0).is_none());
        // Stukje 1 begint op de bron bij 0,25 s.
        let v = s.voice(200, 1.0, 37.0, 127.0).unwrap()[0];
        assert!((v - src[12200] as f64).abs() < 1e-6);
    }

    #[test]
    fn begint_en_eindigt_zonder_tik() {
        let s = Arc::new(SamplerSound::new(&spec(Mode::Classic), vec![vec![0.8; 48000]], 48000));
        let out = render(&SamplerPlan::new(s, &[note(0.0, 0.2, 60.0)]), 30000, 512);
        assert!(out[0].abs() < 1e-6);
        let step = out.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0f32, f32::max);
        assert!(step < 0.01, "sprong {step}");
        assert_eq!(out[((0.2 + 0.1) * 48000.0) as usize + 200..].iter().fold(0f32, |m, v| m.max(v.abs())), 0.0);
    }

    #[test]
    fn filter_dempt_het_hoog() {
        let mut sp = spec(Mode::Oneshot);
        sp.cutoff = 300.0;
        let hi = Arc::new(SamplerSound::new(&sp, vec![sine(48000, 5000.0)], 48000));
        let out = render(&SamplerPlan::new(hi, &[note(0.0, 1.0, 60.0)]), 48000, 256);
        let peak = out[4800..].iter().fold(0f32, |m, v| m.max(v.abs()));
        assert!(peak < 0.01, "{peak}");
    }

    #[test]
    fn stereo_gaat_naar_links_en_rechts() {
        let s = Arc::new(SamplerSound::new(&spec(Mode::Oneshot), vec![vec![0.5; 4800], vec![-0.25; 4800]], 48000));
        let p = SamplerPlan::new(s, &[note(0.0, 0.1, 60.0)]);
        let (mut m, mut l, mut r) = (vec![0f32; 4800], vec![0f32; 4800], vec![0f32; 4800]);
        p.render(0, 0, 0.0, &mut m, &mut l, &mut r);
        assert!(m.iter().all(|v| *v == 0.0));
        assert!((l[1000] - 0.5).abs() < 1e-6 && (r[1000] + 0.25).abs() < 1e-6);
    }
}
