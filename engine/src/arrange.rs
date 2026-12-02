//! Het arrangement: welke stukken geluid (regions) op welk spoor waar klinken,
//! en het mengpaneel erachter (fader, pan, dempen en solo, master).
//!
//! Dezelfde rekenregels als de webkant (`scheduleRegion` in src/lib/comp.ts en
//! de mixer in src/lib/mixer.ts), zodat een stuk in de app en in de browser
//! hetzelfde klinkt:
//! - een region: rechte fades in en uit, zijn eigen volume in dB, en een paar
//!   milliseconden afronding aan de randen tegen tikken;
//! - een spoor: fader in dB, dan pan met de wet van een StereoPannerNode
//!   (mono: gelijk vermogen; stereo: de andere kant schuift erbij);
//! - gedempt is een fader op niets.
//!
//! Wat hier draait in de audiothread alloceert niets: het arrangement is vooraf
//! gebouwd, en elke buffer wordt in vaste kladblokken gerekend.

use std::collections::HashMap;
use std::sync::Arc;

use serde::Deserialize;

use crate::varispeed::Kernel;

/// Een take, uitgepakt op de samplerate van de motor. Per kanaal een rij.
pub struct Sample {
    pub channels: Vec<Vec<f32>>,
}

impl Sample {
    pub fn frames(&self) -> usize {
        self.channels.first().map(|c| c.len()).unwrap_or(0)
    }
}

/// Zoals het scherm een region doorgeeft: alles in seconden.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionSpec {
    pub take_id: String,
    /// Waar hij begint op de tijdbalk.
    pub start: f64,
    /// Vanaf waar in het bestand.
    pub offset: f64,
    pub length: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    #[serde(default)]
    pub gain_db: f64,
    /// Al uitgerekend geluid (een stem): niet afronden aan de randen, anders
    /// verliest de eerste klap van een drumspoor zijn aanslag.
    #[serde(default)]
    pub raw: bool,
    /// Tape-stand: afspeelsnelheid (2 is twee keer zo snel en een octaaf hoger).
    /// `length` en de fades blijven seconden in het bestand; op de tijdbalk duurt
    /// de region `length / rate`. Zonder (of 1): zoals altijd.
    #[serde(default)]
    pub rate: Option<f64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackSpec {
    pub id: String,
    pub volume_db: f64,
    pub pan: f64,
    /// Niet gedempt, of gesoloed als er iets gesoloed is.
    pub audible: bool,
    /// Fase omgedraaid (Ø): het signaal maal min een, na de fader.
    #[serde(default)]
    pub invert: bool,
    /// Een groepsspoor: geen eigen regions, maar de som van zijn leden door
    /// zijn fader en pan (een bus). Leden wijzen ernaar met `bus`.
    #[serde(default)]
    pub is_bus: bool,
    /// Het id van de groep (bus) waar dit spoor in speelt, in plaats van de master.
    #[serde(default)]
    pub bus: Option<String>,
    pub regions: Vec<RegionSpec>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArrangementSpec {
    pub tracks: Vec<TrackSpec>,
    pub master_db: f64,
    pub click_db: f64,
    pub click_pan: f64,
    pub click_audible: bool,
}

pub struct RegionPlan {
    sample: Arc<Sample>,
    /// In monsters op de tijdbalk.
    start: i64,
    /// In monsters in het bestand.
    offset: i64,
    /// Op de tijdbalk, in monsters (met tape-stand dus niet die van het bestand).
    length: i64,
    /// Tape-stand: de resampler, en waar in het bestand de region begint (een breuk mag).
    tape: Option<(Kernel, f64)>,
    fade_in: f64,
    fade_out: f64,
    gain: f32,
    raw: bool,
}

pub struct TrackPlan {
    pub gain: f32,
    pub pan: f32,
    regions: Vec<RegionPlan>,
    /// Bij een groep: welke busbuffer (0 tot MAX_BUSES).
    pub bus_slot: Option<usize>,
    /// Bij een lid: de busbuffer van zijn groep.
    pub to_bus: Option<usize>,
}

/// Het arrangement zoals de audiothread het leest. Wordt nooit gewijzigd, alleen vervangen.
pub struct Arrangement {
    pub tracks: Vec<TrackPlan>,
    pub master: f32,
    pub click_gain: f32,
    pub click_pan: f32,
    /// Hoeveel monsters de afronding aan de randen van een region duurt.
    edge: f64,
}

/// Decibel naar versterking; -100 en lager is stil, zoals in de mixer van de webkant.
pub fn db_to_gain(db: f64) -> f32 {
    if !db.is_finite() || db <= -100.0 {
        0.0
    } else {
        10f64.powf(db / 20.0) as f32
    }
}

/// Een mono-signaal over links en rechts verdelen (StereoPannerNode, gelijk vermogen).
pub fn pan_mono(pan: f32) -> (f32, f32) {
    let x = (pan.clamp(-1.0, 1.0) + 1.0) / 2.0;
    let a = x * std::f32::consts::FRAC_PI_2;
    (a.cos(), a.sin())
}

/// Een stereo-signaal pannen zoals een StereoPannerNode: naar rechts schuift
/// een deel van links bij rechts, en omgekeerd. Geeft (l, r) terug.
pub fn pan_stereo(pan: f32, l: f32, r: f32) -> (f32, f32) {
    let p = pan.clamp(-1.0, 1.0);
    if p <= 0.0 {
        let a = (p + 1.0) * std::f32::consts::FRAC_PI_2;
        (l + r * a.cos(), r * a.sin())
    } else {
        let a = p * std::f32::consts::FRAC_PI_2;
        (l * a.cos(), r + l * a.sin())
    }
}

impl RegionPlan {
    /// Het volume door de fades heen, zonder afronding: `env` van scheduleRegion.
    fn env(&self, t: f64) -> f64 {
        let len = self.length as f64;
        let mut v = 1.0f64;
        if self.fade_in > 0.0 && t < self.fade_in {
            v = v.min(t / self.fade_in);
        }
        if self.fade_out > 0.0 && t > len - self.fade_out {
            v = v.min(((len - t) / self.fade_out).max(0.0));
        }
        v
    }

    /// De versterking `t` monsters na het begin van de region, als het afspelen
    /// `t0` monsters na het begin instapte (0 als hij vanaf zijn begin klinkt).
    /// Precies zoals scheduleRegion in de browser: rechte lijnen door vaste
    /// punten. Van nul naar het volume in `edge` monsters, de knikken van de
    /// fades, en in `edge` monsters terug naar nul aan het eind.
    fn envelope(&self, t: f64, t0: f64, edge: f64) -> f32 {
        let len = self.length as f64;
        if t < t0 || t >= len {
            return 0.0;
        }
        if self.raw {
            return self.gain;
        }
        let mut pts = [(0f64, 0f64); 6];
        let mut n = 0;
        let mut push = |x: f64, y: f64| {
            pts[n] = (x, y);
            n += 1;
        };
        push(t0, 0.0);
        push(t0 + edge, self.env(t0));
        let (a, b) = (self.fade_in, len - self.fade_out);
        for p in [a.min(b), a.max(b)] {
            if p > t0 + edge && p < len - edge {
                push(p, self.env(p));
            }
        }
        push(len - edge, self.env(len - edge));
        push(len, 0.0);
        let pts = &pts[..n];
        let mut v = 0.0;
        for w in pts.windows(2) {
            let ((x0, y0), (x1, y1)) = (w[0], w[1]);
            if t >= x0 && t <= x1 {
                v = if x1 > x0 { y0 + (y1 - y0) * (t - x0) / (x1 - x0) } else { y1 };
                break;
            }
        }
        v as f32 * self.gain
    }
}

impl Arrangement {
    pub fn empty() -> Arrangement {
        Arrangement { tracks: vec![], master: 1.0, click_gain: 1.0, click_pan: 0.0, edge: 0.0 }
    }

    /// Bouwen buiten de audiothread. Een region waarvan het geluid er (nog)
    /// niet is, wordt overgeslagen.
    pub fn build(spec: &ArrangementSpec, samples: &HashMap<String, Arc<Sample>>, sample_rate: u32) -> Arrangement {
        let sr = sample_rate as f64;
        // Elke groep een eigen busbuffer; een lid speelt daarin, als die groep bestaat.
        let mut slots: HashMap<&str, usize> = HashMap::new();
        for t in &spec.tracks {
            if t.is_bus && slots.len() < MAX_BUSES {
                let n = slots.len();
                slots.insert(t.id.as_str(), n);
            }
        }
        let tracks = spec
            .tracks
            .iter()
            .map(|t| TrackPlan {
                bus_slot: if t.is_bus { slots.get(t.id.as_str()).copied() } else { None },
                to_bus: if t.is_bus { None } else { t.bus.as_deref().and_then(|b| slots.get(b).copied()) },
                gain: if !t.audible { 0.0 } else if t.invert { -db_to_gain(t.volume_db) } else { db_to_gain(t.volume_db) },
                pan: t.pan as f32,
                regions: t
                    .regions
                    .iter()
                    .filter_map(|r| {
                        let sample = samples.get(&r.take_id)?.clone();
                        let rate = r.rate.filter(|v| v.is_finite() && *v > 0.0 && (v - 1.0).abs() > 1e-9);
                        if let Some(rate) = rate {
                            // Tape-stand: alles op de tijdbalk is `rate` keer korter.
                            let kernel = Kernel::new(rate);
                            let rate = kernel.rate;
                            let pos = r.offset.max(0.0) * sr;
                            let room = ((sample.frames() as f64 - pos) / rate).floor() as i64;
                            let length = ((r.length / rate * sr).round() as i64).min(room);
                            if length <= 0 {
                                return None;
                            }
                            return Some(RegionPlan {
                                sample,
                                start: (r.start * sr).round() as i64,
                                offset: pos.floor() as i64,
                                length,
                                tape: Some((kernel, pos)),
                                fade_in: r.fade_in.max(0.0) / rate * sr,
                                fade_out: r.fade_out.max(0.0) / rate * sr,
                                gain: db_to_gain(r.gain_db),
                                raw: r.raw,
                            });
                        }
                        let offset = (r.offset.max(0.0) * sr).round() as i64;
                        // Niet langer dan wat er in het bestand staat.
                        let room = sample.frames() as i64 - offset;
                        let length = ((r.length * sr).round() as i64).min(room);
                        if length <= 0 {
                            return None;
                        }
                        Some(RegionPlan {
                            sample,
                            start: (r.start * sr).round() as i64,
                            offset,
                            length,
                            tape: None,
                            fade_in: r.fade_in.max(0.0) * sr,
                            fade_out: r.fade_out.max(0.0) * sr,
                            gain: db_to_gain(r.gain_db),
                            raw: r.raw,
                        })
                    })
                    .collect(),
            })
            .collect();
        Arrangement {
            tracks,
            master: db_to_gain(spec.master_db),
            click_gain: if spec.click_audible { db_to_gain(spec.click_db) } else { 0.0 },
            click_pan: spec.click_pan as f32,
            // 4 ms, net als de webkant.
            edge: 0.004 * sr,
        }
    }

    /// Het geluid van één spoor vanaf monster `from` op de tijdbalk, vóór fader
    /// en pan: mono regions in `mono`, stereo regions in `left` en `right`.
    /// Alle drie worden eerst leeggemaakt en zijn even lang. `entry` is waar het
    /// afspelen begon (of de lus opnieuw begon): een region die daar al klonk
    /// komt in een paar milliseconden op, net als in de browser, tegen een tik.
    pub fn render_track(&self, track: usize, from: u64, entry: u64, mono: &mut [f32], left: &mut [f32], right: &mut [f32]) -> (bool, bool) {
        mono.fill(0.0);
        left.fill(0.0);
        right.fill(0.0);
        let n = mono.len() as i64;
        let from = from as i64;
        let entry = entry as i64;
        let (mut has_mono, mut has_stereo) = (false, false);
        let Some(t) = self.tracks.get(track) else { return (false, false) };
        for r in &t.regions {
            let a = r.start.max(from);
            let b = (r.start + r.length).min(from + n);
            if a >= b {
                continue;
            }
            let chans = &r.sample.channels;
            let stereo = chans.len() >= 2;
            let mut tv = [0f64; 2];
            for at in a..b {
                let i = (at - from) as usize;
                let into = at - r.start;
                // Waar het afspelen in deze region instapte.
                let t0 = (entry - r.start).max(0) as f64;
                let mut g = r.envelope(into as f64, t0, self.edge);
                // Een stem die al klonk: kort laten opkomen tegen een tik.
                if r.raw && r.start < entry && self.edge > 0.0 {
                    g *= ((at - entry) as f64 / self.edge).min(1.0) as f32;
                }
                if let Some((k, pos)) = &r.tape {
                    // Tape-stand: monster `into` van de region komt van plek pos + into * rate.
                    if g != 0.0 {
                        k.read(chans, pos + into as f64 * k.rate, &mut tv);
                        if stereo {
                            left[i] += tv[0] as f32 * g;
                            right[i] += tv[1] as f32 * g;
                        } else {
                            mono[i] += tv[0] as f32 * g;
                        }
                    }
                    continue;
                }
                let src = (r.offset + into) as usize;
                if stereo {
                    left[i] += chans[0][src] * g;
                    right[i] += chans[1][src] * g;
                } else {
                    mono[i] += chans[0][src] * g;
                }
            }
            if stereo {
                has_stereo = true;
            } else {
                has_mono = true;
            }
        }
        (has_mono, has_stereo)
    }
}

/// Het mengen van alle sporen in een buffer, met kladblokken die vooraf
/// bestaan. Fader en pan glijden per buffer naar hun nieuwe stand, anders tikt
/// het als je een fader beweegt.
pub struct Mixdown {
    mono: Vec<f32>,
    left: Vec<f32>,
    right: Vec<f32>,
    /// Per groep links en rechts: wat de leden erin spelen, vóór de groepsfader.
    bus_l: Vec<Vec<f32>>,
    bus_r: Vec<Vec<f32>>,
    /// Per spoor de versterking van de vorige buffer (fader maal pan), links en rechts.
    last: Vec<[f32; 4]>,
    /// Per spoor de hoogste uitslag na fader en pan, links en rechts, sinds de
    /// meters het laatst gelezen werden.
    pub peaks: Vec<[f32; 2]>,
}

pub const MAX_TRACKS: usize = 512;
/** Zoveel groepen kan een arrangement hebben. */
pub const MAX_BUSES: usize = 64;

impl Mixdown {
    pub fn new(max_frames: usize) -> Mixdown {
        Mixdown {
            mono: vec![0.0; max_frames],
            left: vec![0.0; max_frames],
            right: vec![0.0; max_frames],
            bus_l: vec![vec![0.0; max_frames]; MAX_BUSES],
            bus_r: vec![vec![0.0; max_frames]; MAX_BUSES],
            last: vec![[f32::NAN; 4]; MAX_TRACKS],
            peaks: vec![[0.0; 2]; MAX_TRACKS],
        }
    }

    /// Alleen als de kaart ineens een grotere buffer vraagt dan bij het starten.
    pub fn ensure(&mut self, frames: usize) {
        if self.mono.len() < frames {
            self.mono.resize(frames, 0.0);
            self.left.resize(frames, 0.0);
            self.right.resize(frames, 0.0);
            for b in self.bus_l.iter_mut().chain(self.bus_r.iter_mut()) {
                b.resize(frames, 0.0);
            }
        }
    }

    /// Telt alle sporen op bij `out_l` en `out_r`, vanaf monster `from`, zonder master.
    /// Eerst de sporen (een lid van een groep in de bus van die groep), dan elke
    /// groep door zijn fader en pan, zoals een StereoPannerNode op een stereobus.
    pub fn mix(&mut self, arr: &Arrangement, from: u64, entry: u64, out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len();
        self.ensure(n);
        for t in &arr.tracks {
            if let Some(b) = t.bus_slot {
                self.bus_l[b][..n].fill(0.0);
                self.bus_r[b][..n].fill(0.0);
            }
        }
        for (ti, t) in arr.tracks.iter().enumerate().take(MAX_TRACKS) {
            if t.bus_slot.is_some() {
                continue;
            }
            let (pm_l, pm_r) = pan_mono(t.pan);
            // Stereo: versterking van links naar links en rechts, en van rechts.
            let (sl_l, sl_r) = pan_stereo(t.pan, 1.0, 0.0);
            let (sr_l, sr_r) = pan_stereo(t.pan, 0.0, 1.0);
            let target = [t.gain * pm_l, t.gain * pm_r, t.gain, 0.0];
            let prev = if self.last[ti][0].is_nan() { target } else { self.last[ti] };
            self.last[ti] = target;
            let (mono, left, right) = (&mut self.mono[..n], &mut self.left[..n], &mut self.right[..n]);
            let (has_mono, has_stereo) = arr.render_track(ti, from, entry, mono, left, right);
            if !has_mono && !has_stereo {
                continue;
            }
            let (dl, dr): (&mut [f32], &mut [f32]) = match t.to_bus {
                Some(b) => (&mut self.bus_l[b][..n], &mut self.bus_r[b][..n]),
                None => (&mut out_l[..], &mut out_r[..]),
            };
            for i in 0..n {
                let k = (i + 1) as f32 / n as f32;
                let ml = prev[0] + (target[0] - prev[0]) * k;
                let mr = prev[1] + (target[1] - prev[1]) * k;
                let g = prev[2] + (target[2] - prev[2]) * k;
                let (l, r) = (left[i] * g, right[i] * g);
                let ol = mono[i] * ml + l * sl_l + r * sr_l;
                let or = mono[i] * mr + l * sl_r + r * sr_r;
                dl[i] += ol;
                dr[i] += or;
                let pk = &mut self.peaks[ti];
                pk[0] = pk[0].max(ol.abs());
                pk[1] = pk[1].max(or.abs());
            }
        }
        // De groepen: hun bus door fader en pan naar de master.
        for (ti, t) in arr.tracks.iter().enumerate().take(MAX_TRACKS) {
            let Some(b) = t.bus_slot else { continue };
            let (sl_l, sl_r) = pan_stereo(t.pan, 1.0, 0.0);
            let (sr_l, sr_r) = pan_stereo(t.pan, 0.0, 1.0);
            let target = [t.gain, 0.0, 0.0, 0.0];
            let prev = if self.last[ti][0].is_nan() { target } else { self.last[ti] };
            self.last[ti] = target;
            let (bl, br) = (&self.bus_l[b][..n], &self.bus_r[b][..n]);
            for i in 0..n {
                let k = (i + 1) as f32 / n as f32;
                let g = prev[0] + (target[0] - prev[0]) * k;
                let (l, r) = (bl[i] * g, br[i] * g);
                let ol = l * sl_l + r * sr_l;
                let or = l * sl_r + r * sr_r;
                out_l[i] += ol;
                out_r[i] += or;
                let pk = &mut self.peaks[ti];
                pk[0] = pk[0].max(ol.abs());
                pk[1] = pk[1].max(or.abs());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 1000; // een monster per milliseconde: makkelijk rekenen

    fn close(a: f32, b: f32) -> bool {
        (a - b).abs() < 1e-5
    }

    #[test]
    fn decibel_naar_versterking() {
        // Met de hand: 0 dB is 1, -6.0206 dB is de helft, +6.0206 dB het dubbele.
        assert!(close(db_to_gain(0.0), 1.0));
        assert!(close(db_to_gain(-6.020_6), 0.5));
        assert!(close(db_to_gain(6.020_6), 2.0));
        assert_eq!(db_to_gain(-100.0), 0.0);
        assert_eq!(db_to_gain(f64::NEG_INFINITY), 0.0);
    }

    #[test]
    fn pan_van_een_mono_spoor() {
        // Midden: cos(45°) = sin(45°) = 0.7071068 (3 dB zachter per kant).
        let (l, r) = pan_mono(0.0);
        assert!(close(l, 0.707_106_8) && close(r, 0.707_106_8));
        // Helemaal links of rechts.
        let (l, r) = pan_mono(-1.0);
        assert!(close(l, 1.0) && close(r, 0.0));
        let (l, r) = pan_mono(1.0);
        assert!(close(l, 0.0) && close(r, 1.0));
        // Half rechts: hoek 0.75 * 90° = 67.5°; cos = 0.3826834, sin = 0.9238795.
        let (l, r) = pan_mono(0.5);
        assert!(close(l, 0.382_683_4) && close(r, 0.923_879_5));
    }

    #[test]
    fn pan_van_een_stereo_spoor() {
        // Midden laat stereo zoals het is.
        let (l, r) = pan_stereo(0.0, 0.3, 0.6);
        assert!(close(l, 0.3) && close(r, 0.6));
        // Half rechts (45°): links wordt 0.7071 zachter en die 0.7071 schuift naar rechts.
        let (l, r) = pan_stereo(0.5, 1.0, 0.0);
        assert!(close(l, 0.707_106_8) && close(r, 0.707_106_8));
        let (l, r) = pan_stereo(0.5, 0.0, 1.0);
        assert!(close(l, 0.0) && close(r, 1.0));
        // Helemaal links: rechts gaat helemaal naar links.
        let (l, r) = pan_stereo(-1.0, 0.25, 0.5);
        assert!(close(l, 0.75) && close(r, 0.0));
    }

    #[test]
    fn fase_omgedraaid_is_min_de_fader() {
        let samples = HashMap::from([("t".to_string(), ramp(10))]);
        let mut spec = ArrangementSpec {
            tracks: vec![TrackSpec { id: "a".into(), volume_db: -6.0, pan: 0.0, audible: true, invert: true, is_bus: false, bus: None, regions: vec![region(0.0, 0.0, 0.01)] }],
            master_db: 0.0,
            click_db: 0.0,
            click_pan: 0.0,
            click_audible: true,
        };
        // -6 dB is 0,50119 (met de hand: 10^(-6/20)); omgedraaid wordt dat -0,50119.
        assert!(close(Arrangement::build(&spec, &samples, SR).tracks[0].gain, -0.501_187_2));
        spec.tracks[0].invert = false;
        assert!(close(Arrangement::build(&spec, &samples, SR).tracks[0].gain, 0.501_187_2));
        // Gedempt blijft stil, ook omgedraaid.
        spec.tracks[0].invert = true;
        spec.tracks[0].audible = false;
        assert_eq!(Arrangement::build(&spec, &samples, SR).tracks[0].gain, 0.0);
    }

    #[test]
    fn een_groep_is_de_som_van_zijn_leden_door_zijn_fader() {
        let samples = HashMap::from([("t".to_string(), ramp(100))]);
        let lid = |id: &str, bus: Option<&str>| TrackSpec {
            id: id.into(), volume_db: 0.0, pan: 0.0, audible: true, invert: false, is_bus: false,
            bus: bus.map(String::from), regions: vec![region(0.0, 0.0, 0.05)],
        };
        let groep = TrackSpec { id: "g".into(), volume_db: -6.0, pan: 0.0, audible: true, invert: false, is_bus: true, bus: None, regions: vec![] };
        let spec = |tracks: Vec<TrackSpec>| ArrangementSpec { tracks, master_db: 0.0, click_db: 0.0, click_pan: 0.0, click_audible: false };
        let mix = |a: &Arrangement| {
            let mut m = Mixdown::new(64);
            let (mut l, mut r) = (vec![0.0; 50], vec![0.0; 50]);
            m.mix(a, 0, 0, &mut l, &mut r);
            (l, r, m.peaks[2])
        };
        let mut a = Arrangement::build(&spec(vec![lid("a", Some("g")), lid("b", Some("g")), groep]), &samples, SR);
        a.edge = 0.0;
        let (l, r, groep_piek) = mix(&a);
        // Twee leden in het midden (cos 45° = 0,70711) door -6 dB (0,50119): monster 40
        // wordt 2 * 40 * 0,70711 * 0,50119 = 28,350, links en rechts.
        assert!((l[40] - 28.350).abs() < 0.01 && (r[40] - 28.350).abs() < 0.01, "{} {}", l[40], r[40]);
        assert!((groep_piek[0] - 2.0 * 49.0 * 0.707_106_8 * 0.501_187_2).abs() < 0.01, "{:?}", groep_piek);
        // Gedempte groep: niets van de leden.
        let mut stil = spec(vec![lid("a", Some("g")), TrackSpec { audible: false, ..groep_kopie() }]);
        stil.tracks[1].id = "g".into();
        let mut a = Arrangement::build(&stil, &samples, SR);
        a.edge = 0.0;
        assert!(mix(&a).0.iter().all(|v| *v == 0.0));
        // Een lid van een groep die er niet is speelt gewoon op de master.
        let mut a = Arrangement::build(&spec(vec![lid("a", Some("weg"))]), &samples, SR);
        a.edge = 0.0;
        assert!((mix(&a).0[40] - 40.0 * 0.707_106_8).abs() < 0.01);
    }

    fn groep_kopie() -> TrackSpec {
        TrackSpec { id: "g".into(), volume_db: -6.0, pan: 0.0, audible: true, invert: false, is_bus: true, bus: None, regions: vec![] }
    }

    fn ramp(frames: usize) -> Arc<Sample> {
        Arc::new(Sample { channels: vec![(0..frames).map(|i| i as f32).collect()] })
    }

    fn one(region: RegionSpec, samples: &HashMap<String, Arc<Sample>>) -> Arrangement {
        let spec = ArrangementSpec {
            tracks: vec![TrackSpec { id: "a".into(), volume_db: 0.0, pan: 0.0, audible: true, invert: false, is_bus: false, bus: None, regions: vec![region] }],
            master_db: 0.0,
            click_db: 0.0,
            click_pan: 0.0,
            click_audible: true,
        };
        let mut a = Arrangement::build(&spec, samples, SR);
        a.edge = 0.0; // de randen apart getest
        a
    }

    fn region(start: f64, offset: f64, length: f64) -> RegionSpec {
        RegionSpec { take_id: "t".into(), start, offset, length, fade_in: 0.0, fade_out: 0.0, gain_db: 0.0, raw: false, rate: None }
    }

    #[test]
    fn een_region_klinkt_op_zijn_plek_met_zijn_stuk_uit_het_bestand() {
        let samples = HashMap::from([("t".to_string(), ramp(1000))]);
        // Begint op 0,1 s (monster 100), vanaf 0,01 s in het bestand (monster 10), 0,05 s lang.
        let a = one(region(0.1, 0.01, 0.05), &samples);
        let (mut m, mut l, mut r) = (vec![0.0; 200], vec![0.0; 200], vec![0.0; 200]);
        a.render_track(0, 0, 0, &mut m, &mut l, &mut r);
        assert_eq!(m[99], 0.0);
        assert_eq!(m[100], 10.0);
        assert_eq!(m[149], 59.0);
        assert_eq!(m[150], 0.0);
        assert!(l.iter().chain(r.iter()).all(|v| *v == 0.0));
    }

    #[test]
    fn fades_als_rechte_lijnen() {
        let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![vec![1.0; 2000]] }))]);
        // 1 s lang, fade in 0,1 s, fade out 0,2 s.
        let mut spec = region(0.0, 0.0, 1.0);
        spec.fade_in = 0.1;
        spec.fade_out = 0.2;
        let a = one(spec, &samples);
        let (mut m, mut l, mut r) = (vec![0.0; 1000], vec![0.0; 1000], vec![0.0; 1000]);
        a.render_track(0, 0, 0, &mut m, &mut l, &mut r);
        // Met de hand: halverwege de fade in 0,5; midden 1; halverwege de fade out 0,5.
        assert!(close(m[50], 0.5));
        assert!(close(m[500], 1.0));
        assert!(close(m[900], 0.5));
        assert!(close(m[0], 0.0));
    }

    #[test]
    fn fade_in_begint_na_de_afronding_zoals_in_de_browser() {
        let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![vec![1.0; 2000]] }))]);
        let mut spec = region(0.0, 0.0, 1.0);
        spec.fade_in = 0.104;
        let mut a = one(spec, &samples);
        a.edge = 4.0;
        let (mut m, mut l, mut r) = (vec![0.0; 1000], vec![0.0; 1000], vec![0.0; 1000]);
        a.render_track(0, 0, 0, &mut m, &mut l, &mut r);
        // Punten: (0, 0), (4, env(0) = 0), (104, 1). Op monster 54 dus 50/100 = 0,5.
        assert!(close(m[4], 0.0));
        assert!(close(m[54], 0.5));
        assert!(close(m[104], 1.0));
    }

    #[test]
    fn instappen_midden_in_een_region() {
        let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![vec![1.0; 2000]] }))]);
        let mut a = one(region(0.0, 0.0, 1.0), &samples);
        a.edge = 4.0;
        let (mut m, mut l, mut r) = (vec![0.0; 10], vec![0.0; 10], vec![0.0; 10]);
        // Afspelen begint op monster 500: daar van 0 naar vol in 4 monsters.
        a.render_track(0, 500, 500, &mut m, &mut l, &mut r);
        assert!(close(m[0], 0.0) && close(m[2], 0.5) && close(m[4], 1.0));
    }

    #[test]
    fn eigen_volume_van_een_region() {
        let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![vec![1.0; 100]] }))]);
        let mut spec = region(0.0, 0.0, 0.1);
        spec.gain_db = -6.020_6;
        let a = one(spec, &samples);
        let (mut m, mut l, mut r) = (vec![0.0; 100], vec![0.0; 100], vec![0.0; 100]);
        a.render_track(0, 0, 0, &mut m, &mut l, &mut r);
        assert!(close(m[50], 0.5));
    }

    #[test]
    fn niet_voorbij_het_eind_van_het_bestand() {
        let samples = HashMap::from([("t".to_string(), ramp(100))]);
        // Vraagt 0,5 s vanaf 0,08 s, maar het bestand is maar 0,1 s.
        let a = one(region(0.0, 0.08, 0.5), &samples);
        let (mut m, mut l, mut r) = (vec![0.0; 100], vec![0.0; 100], vec![0.0; 100]);
        a.render_track(0, 0, 0, &mut m, &mut l, &mut r);
        assert_eq!(m[19], 99.0);
        assert_eq!(m[20], 0.0);
    }

    #[test]
    fn randen_worden_afgerond() {
        let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![vec![1.0; 1000]] }))]);
        let mut a = one(region(0.0, 0.0, 0.1), &samples);
        a.edge = 4.0;
        let (mut m, mut l, mut r) = (vec![0.0; 100], vec![0.0; 100], vec![0.0; 100]);
        a.render_track(0, 0, 0, &mut m, &mut l, &mut r);
        // Met de hand, zoals de browser: van 0 op monster 0 naar vol op monster 4,
        // en van vol op monster 96 naar 0 op monster 100.
        assert!(close(m[0], 0.0));
        assert!(close(m[1], 0.25));
        assert!(close(m[4], 1.0));
        assert!(close(m[99], 0.25));
    }

    #[test]
    fn een_stem_wordt_niet_afgerond() {
        let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![vec![1.0; 1000]] }))]);
        let mut spec = region(0.0, 0.0, 0.1);
        spec.raw = true;
        let mut a = one(spec, &samples);
        a.edge = 4.0;
        let (mut m, mut l, mut r) = (vec![0.0; 100], vec![0.0; 100], vec![0.0; 100]);
        a.render_track(0, 0, 0, &mut m, &mut l, &mut r);
        assert_eq!((m[0], m[99]), (1.0, 1.0));
    }

    #[test]
    fn mengen_in_stukjes_is_hetzelfde_als_in_een_keer() {
        let samples = HashMap::from([
            ("t".to_string(), ramp(3000)),
            ("s".to_string(), Arc::new(Sample { channels: vec![vec![0.5; 3000], vec![-0.25; 3000]] })),
        ]);
        let spec = ArrangementSpec {
            tracks: vec![
                TrackSpec { id: "a".into(), volume_db: -3.0, pan: -0.3, audible: true, invert: false, is_bus: false, bus: None, regions: vec![region(0.2, 0.0, 1.5)] },
                TrackSpec {
                    id: "b".into(),
                    volume_db: 0.0,
                    pan: 0.6,
                    audible: true,
                    invert: false,
                    is_bus: false,
                    bus: None,
                    regions: vec![RegionSpec { take_id: "s".into(), start: 0.5, offset: 0.1, length: 2.0, fade_in: 0.3, fade_out: 0.4, gain_db: 2.0, raw: false, rate: None }],
                },
            ],
            master_db: 0.0,
            click_db: 0.0,
            click_pan: 0.0,
            click_audible: true,
        };
        let a = Arrangement::build(&spec, &samples, SR);
        let total = 3000;
        let (mut wl, mut wr) = (vec![0.0; total], vec![0.0; total]);
        Mixdown::new(total).mix(&a, 0, 0, &mut wl, &mut wr);
        for chunk in [128usize, 97] {
            let mut md = Mixdown::new(chunk);
            let (mut pl, mut pr) = (vec![0.0; total], vec![0.0; total]);
            let mut f = 0;
            while f < total {
                let n = chunk.min(total - f);
                md.mix(&a, f as u64, 0, &mut pl[f..f + n], &mut pr[f..f + n]);
                f += n;
            }
            assert_eq!(pl, wl, "links, buffer van {chunk}");
            assert_eq!(pr, wr, "rechts, buffer van {chunk}");
        }
    }

    fn sine(freq: f64, frames: usize) -> Arc<Sample> {
        Arc::new(Sample { channels: vec![(0..frames).map(|i| (2.0 * std::f64::consts::PI * freq * i as f64 / SR as f64).sin() as f32).collect()] })
    }

    /// Hoe vaak het signaal van onder naar boven door nul gaat.
    fn doorgangen(x: &[f32]) -> usize {
        x.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count()
    }

    #[test]
    fn tape_twee_keer_zo_snel_is_half_zo_lang_met_het_dubbele_aantal_doorgangen() {
        // Een toon van 10 Hz, 2 s lang (2000 monsters): 20 doorgangen in het bestand.
        let samples = HashMap::from([("t".to_string(), sine(10.0, 2000))]);
        let mut spec = region(0.0, 0.0, 2.0);
        let (mut m, mut l, mut r) = (vec![0.0; 2000], vec![0.0; 2000], vec![0.0; 2000]);
        one(spec.clone(), &samples).render_track(0, 0, 0, &mut m, &mut l, &mut r);
        let gewoon = doorgangen(&m[..2000]);
        // Met de hand: 10 Hz over 2 s, de eerste begint op nul (niet meegeteld): 19.
        assert_eq!(gewoon, 19);
        spec.rate = Some(2.0);
        one(spec.clone(), &samples).render_track(0, 0, 0, &mut m, &mut l, &mut r);
        // Op de tijdbalk 1 s (1000 monsters), daarna stil.
        assert!(m[1000..].iter().all(|v| *v == 0.0));
        assert!(m[990].abs() > 0.0 || m[995].abs() > 0.0);
        // 20 Hz over 1 s: weer 19 doorgangen, maar in de helft van de tijd. Per seconde
        // het dubbele: tot en met 0,5 s (een paar monsters speling rond nul) 10 tegen 5.
        assert_eq!(doorgangen(&m[..1000]), 19);
        assert_eq!(doorgangen(&m[..511]), 10);
        // De golf klopt: monster 250 is sin(2 pi 20 * 0,25) = 0 en 262 is sin(2 pi 20 * 0,2625) = 1.
        assert!(m[262] > 0.99 && m[262] < 1.01, "{}", m[262]);
        // Half zo snel: twee keer zo lang (4000 monsters) en een octaaf lager.
        spec.rate = Some(0.5);
        let (mut m, mut l, mut r) = (vec![0.0; 5000], vec![0.0; 5000], vec![0.0; 5000]);
        one(spec, &samples).render_track(0, 0, 0, &mut m, &mut l, &mut r);
        assert!(m[3990].abs() > 0.0 || m[3980].abs() > 0.0);
        assert!(m[4000..].iter().all(|v| *v == 0.0));
        // 5 Hz: tot en met 1 s doorgangen op 0,2, 0,4, 0,6, 0,8 en 1 s.
        assert_eq!(doorgangen(&m[..1011]), 5);
        assert_eq!(doorgangen(&m[..4000]), 19);
    }

    #[test]
    fn tape_fades_en_offset_rekenen_in_het_bestand() {
        // Constant 1, 1 s fade in in het bestand: twee keer zo snel is dat 0,5 s op de tijdbalk.
        let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![vec![1.0; 4000]] }))]);
        let mut spec = region(0.0, 0.5, 2.0);
        spec.fade_in = 1.0;
        spec.rate = Some(2.0);
        let (mut m, mut l, mut r) = (vec![0.0; 1200], vec![0.0; 1200], vec![0.0; 1200]);
        one(spec, &samples).render_track(0, 0, 0, &mut m, &mut l, &mut r);
        // Halverwege de fade (monster 250) de helft, daarna vol, na 1000 monsters stil.
        assert!((m[250] - 0.5).abs() < 2e-3, "{}", m[250]);
        assert!((m[700] - 1.0).abs() < 2e-3, "{}", m[700]);
        assert_eq!(m[1000], 0.0);
    }

    #[test]
    fn tape_in_stukjes_is_hetzelfde_als_in_een_keer() {
        let samples = HashMap::from([
            ("t".to_string(), sine(37.0, 3000)),
            ("s".to_string(), Arc::new(Sample { channels: vec![(0..3000).map(|i| ((i as f32) * 0.01).sin()).collect(), (0..3000).map(|i| ((i as f32) * 0.023).cos()).collect()] })),
        ]);
        let mut ra = region(0.2, 0.1, 1.5);
        ra.rate = Some(1.37);
        let spec = ArrangementSpec {
            tracks: vec![
                TrackSpec { id: "a".into(), volume_db: -3.0, pan: -0.3, audible: true, invert: false, is_bus: false, bus: None, regions: vec![ra] },
                TrackSpec {
                    id: "b".into(),
                    volume_db: 0.0,
                    pan: 0.6,
                    audible: true,
                    invert: false,
                    is_bus: false,
                    bus: None,
                    regions: vec![RegionSpec { take_id: "s".into(), start: 0.5, offset: 0.1, length: 1.0, fade_in: 0.3, fade_out: 0.4, gain_db: 2.0, raw: false, rate: Some(0.6) }],
                },
            ],
            master_db: 0.0,
            click_db: 0.0,
            click_pan: 0.0,
            click_audible: true,
        };
        let a = Arrangement::build(&spec, &samples, SR);
        let total = 3000;
        let (mut wl, mut wr) = (vec![0.0; total], vec![0.0; total]);
        Mixdown::new(total).mix(&a, 0, 0, &mut wl, &mut wr);
        assert!(wl.iter().any(|v| v.abs() > 0.1));
        for chunk in [128usize, 97, 1] {
            let mut md = Mixdown::new(chunk);
            let (mut pl, mut pr) = (vec![0.0; total], vec![0.0; total]);
            let mut f = 0;
            while f < total {
                let n = chunk.min(total - f);
                md.mix(&a, f as u64, 0, &mut pl[f..f + n], &mut pr[f..f + n]);
                f += n;
            }
            assert_eq!(pl, wl, "links, buffer van {chunk}");
            assert_eq!(pr, wr, "rechts, buffer van {chunk}");
        }
    }

    #[test]
    fn gedempt_spoor_is_stil() {
        let samples = HashMap::from([("t".to_string(), ramp(1000))]);
        let spec = ArrangementSpec {
            tracks: vec![TrackSpec { id: "a".into(), volume_db: 0.0, pan: 0.0, audible: false, invert: false, is_bus: false, bus: None, regions: vec![region(0.0, 0.0, 1.0)] }],
            master_db: 0.0,
            click_db: 0.0,
            click_pan: 0.0,
            click_audible: true,
        };
        let a = Arrangement::build(&spec, &samples, SR);
        let (mut l, mut r) = (vec![0.0; 1000], vec![0.0; 1000]);
        Mixdown::new(1000).mix(&a, 0, 0, &mut l, &mut r);
        assert!(l.iter().chain(r.iter()).all(|v| *v == 0.0));
    }
}
