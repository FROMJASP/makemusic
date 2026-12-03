//! Meeluisteren: een of meer ingangen naar de uitgang, elk met de fader, pan en
//! demp van zijn spoor, en de master erover. De ingangsthread mengt alles naar
//! een stereopaar; de uitgang telt dat paar bij het afspelen op.
//!
//! De bronnen staan in vaste plekken van atomics, zodat de audiothread niets
//! hoeft te alloceren of te vergrendelen.

use std::sync::atomic::{AtomicU32, Ordering};

use serde::{Deserialize, Serialize};

use crate::arrange::{db_to_gain, pan_mono};

/// Zoveel sporen kunnen tegelijk meeluisteren.
pub const MAX_MONITORS: usize = 256;

/// Een spoor waarnaar je meeluistert.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorSpec {
    /// Ingangskanaal vanaf nul.
    pub channel: u16,
    /// Het rechterkanaal van een stereospoor; leeg is mono.
    #[serde(default)]
    pub right: Option<u16>,
    #[serde(default)]
    pub volume_db: f64,
    #[serde(default)]
    pub pan: f32,
    /// Vals als het spoor gedempt is (of een ander solo staat).
    #[serde(default = "yes")]
    pub audible: bool,
    /// Fase omgedraaid, zoals het spoor.
    #[serde(default)]
    pub invert: bool,
}

fn yes() -> bool {
    true
}

/// Uit links en rechts van de ingang wordt (a*l + b*r, c*l + d*r).
/// Voor een mono-bron zijn l en r hetzelfde kanaal.
pub fn coeffs(spec: &MonitorSpec, master_db: f64) -> [f32; 4] {
    if !spec.audible {
        return [0.0; 4];
    }
    let g = db_to_gain(spec.volume_db) * db_to_gain(master_db) * if spec.invert { -1.0 } else { 1.0 };
    let p = spec.pan.clamp(-1.0, 1.0);
    if spec.right.is_none() {
        let (l, r) = pan_mono(p);
        return [g * l, 0.0, 0.0, g * r];
    }
    // De wet van pan_stereo, als matrix.
    if p <= 0.0 {
        let a = (p + 1.0) * std::f32::consts::FRAC_PI_2;
        [g, g * a.cos(), 0.0, g * a.sin()]
    } else {
        let a = p * std::f32::consts::FRAC_PI_2;
        [g * a.cos(), 0.0, g * a.sin(), g]
    }
}

pub struct Slot {
    left: AtomicU32,
    right: AtomicU32,
    k: [AtomicU32; 4],
}

/// De bronnen van het meeluisteren, te lezen vanuit de audiothread.
pub struct Monitors {
    count: AtomicU32,
    slots: Vec<Slot>,
}

impl Default for Monitors {
    fn default() -> Self {
        Self::new()
    }
}

impl Monitors {
    pub fn new() -> Self {
        Self {
            count: AtomicU32::new(0),
            slots: (0..MAX_MONITORS)
                .map(|_| Slot {
                    left: AtomicU32::new(0),
                    right: AtomicU32::new(0),
                    k: std::array::from_fn(|_| AtomicU32::new(0)),
                })
                .collect(),
        }
    }

    /// Nieuwe bronnen. Eerst op nul, dan invullen, dan het aantal: een buffer
    /// ertussen hoort hooguit even niets.
    pub fn set(&self, list: &[MonitorSpec], master_db: f64) {
        self.count.store(0, Ordering::Release);
        let n = list.len().min(MAX_MONITORS);
        for (slot, spec) in self.slots.iter().zip(list.iter().take(n)) {
            slot.left.store(spec.channel as u32, Ordering::Relaxed);
            slot.right.store(spec.right.unwrap_or(spec.channel) as u32, Ordering::Relaxed);
            for (d, v) in slot.k.iter().zip(coeffs(spec, master_db)) {
                d.store(v.to_bits(), Ordering::Relaxed);
            }
        }
        self.count.store(n as u32, Ordering::Release);
    }

    pub fn active(&self) -> bool {
        self.count.load(Ordering::Acquire) > 0
    }

    /// Eén frame van de ingang naar een stereopaar.
    #[inline]
    pub fn mix(&self, frame: &[f32]) -> (f32, f32) {
        let n = self.count.load(Ordering::Acquire) as usize;
        let (mut ol, mut or) = (0f32, 0f32);
        for slot in &self.slots[..n] {
            let li = slot.left.load(Ordering::Relaxed) as usize;
            let ri = slot.right.load(Ordering::Relaxed) as usize;
            if li >= frame.len() {
                continue;
            }
            let l = frame[li];
            let r = if ri < frame.len() { frame[ri] } else { l };
            let k = |i: usize| f32::from_bits(slot.k[i].load(Ordering::Relaxed));
            ol += k(0) * l + k(1) * r;
            or += k(2) * l + k(3) * r;
        }
        (ol, or)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::arrange::pan_stereo;

    fn spec(channel: u16, right: Option<u16>, volume_db: f64, pan: f32) -> MonitorSpec {
        MonitorSpec { channel, right, volume_db, pan, audible: true, invert: false }
    }

    #[test]
    fn mono_in_het_midden_is_gelijk_vermogen() {
        let m = Monitors::new();
        m.set(&[spec(0, None, 0.0, 0.0)], 0.0);
        let (l, r) = m.mix(&[1.0, 0.0]);
        // cos(pi/4) met de hand: 0,70711
        assert!((l - 0.70711).abs() < 1e-4 && (r - 0.70711).abs() < 1e-4, "{l} {r}");
    }

    #[test]
    fn stereo_matrix_is_pan_stereo() {
        for p in [-1.0, -0.4, 0.0, 0.3, 1.0] {
            let k = coeffs(&spec(0, Some(1), 0.0, p), 0.0);
            let (l, r) = (0.3f32, -0.8f32);
            let (el, er) = pan_stereo(p, l, r);
            assert!((k[0] * l + k[1] * r - el).abs() < 1e-6, "pan {p}");
            assert!((k[2] * l + k[3] * r - er).abs() < 1e-6, "pan {p}");
        }
    }

    #[test]
    fn twee_sporen_tellen_op_met_fader_en_master() {
        let m = Monitors::new();
        // Spoor 1 helemaal links op kanaal 0, spoor 2 helemaal rechts op kanaal 2.
        m.set(&[spec(0, None, 0.0, -1.0), spec(2, None, -6.0, 1.0)], -6.0);
        let (l, r) = m.mix(&[0.5, 0.9, 1.0]);
        // links: 0,5 * 10^(-6/20) = 0,25059; rechts: 1,0 * 10^(-12/20) = 0,25119
        assert!((l - 0.25059).abs() < 1e-4, "{l}");
        assert!((r - 0.25119).abs() < 1e-4, "{r}");
    }

    #[test]
    fn fase_omgedraaid_meeluisteren() {
        let m = Monitors::new();
        let mut a = spec(0, None, 0.0, 0.0);
        a.invert = true;
        m.set(&[a], 0.0);
        let (l, r) = m.mix(&[1.0]);
        assert!((l + 0.70711).abs() < 1e-4 && (r + 0.70711).abs() < 1e-4, "{l} {r}");
    }

    /// Low Latency Mode: meeluisteren gaat nooit door effecten met vertraging
    /// (reverb, delay, limiter met lookahead, plug-ins). Het pad is alleen fader,
    /// pan en master: een tik in frame k klinkt in frame k, niet later.
    #[test]
    fn meeluisteren_voegt_geen_vertraging_toe() {
        let m = Monitors::new();
        m.set(&[spec(0, None, 0.0, 0.0), spec(1, Some(2), -3.0, 0.5)], 0.0);
        let mut out = vec![];
        for k in 0..64 {
            let x = if k == 10 { 1.0 } else { 0.0 };
            out.push(m.mix(&[x, x, x]));
        }
        for (k, (l, r)) in out.iter().enumerate() {
            if k == 10 {
                assert!(*l > 0.0 && *r > 0.0);
            } else {
                assert_eq!((*l, *r), (0.0, 0.0), "frame {k}");
            }
        }
    }

    #[test]
    fn gedempt_of_buiten_de_kaart_zwijgt() {
        let m = Monitors::new();
        let mut a = spec(0, None, 0.0, 0.0);
        a.audible = false;
        m.set(&[a, spec(9, None, 0.0, 0.0)], 0.0);
        assert_eq!(m.mix(&[1.0, 1.0]), (0.0, 0.0));
        m.set(&[], 0.0);
        assert!(!m.active());
    }
}
