//! Ableton Link: tempo, maat (phase) en start/stop delen met andere apps op hetzelfde
//! netwerk (Ableton Live, Logic, Bitwig, iOS-apps). Uitleg en metingen in `docs/link.md`.
//!
//! Eén Link-sessie per proces (`session`), zodat hij een herstart van de motor (andere
//! kaart, Low Latency Mode) overleeft. De SDK van Ableton (GPL-2.0-or-later) komt via de
//! crate `rusty_link` (zie THIRD-PARTY-LICENSES.md).
//!
//! Hoe de motor meeloopt:
//! - De callback van de uitgang zet bij elke buffer neer wanneer zijn eerste monster te
//!   horen is, op de klok van Link (`Shared::publish_heard`): nu plus de vertraging van de
//!   uitgang. De rekenthread weet zo van elk monster dat hij uitrekent wanneer het klinkt,
//!   ook al rekent hij vooruit (anticipate.rs).
//! - Bij een start wacht de rekenthread in stilte tot de phase van Link op de maat van het
//!   stuk uitkomt (`wait_frames`), zoals Live bij Link op de volgende maat begint.
//! - Tijdens het spelen vergelijkt hij per blok de plek van het stuk (kwartnoten in de maat)
//!   met de phase van Link op het moment dat dat blok klinkt (`phase_error`). Kleine
//!   afwijkingen (de klok van de kaart loopt nooit precies gelijk met die van de computer)
//!   worden per blok met een paar monsters bijgeschoven (`nudge`), grote in één keer.
//! - Het tempo komt van het scherm: zolang Link aan staat rekent het stuk in het tempo van
//!   de sessie (`Engine::set_tempo_live` houdt de plek in kwartnoten vast).
//!
//! In de audiothread: geen slot en geen allocatie. `capture_audio_session_state` en
//! `commit_audio_session_state` van Link zijn daarvoor gemaakt; de `SessionState` wordt
//! vooraf aangemaakt (`Follow::new`).

use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::OnceLock;

use rusty_link::{AblLink, SessionState};
use serde::Serialize;

static LINK: OnceLock<AblLink> = OnceLock::new();
/// Volgt de motor de sessie (Link aan). Los van `AblLink::is_enabled`, dat een slot neemt.
static ON: AtomicBool = AtomicBool::new(false);
static START_STOP: AtomicBool = AtomicBool::new(false);
/// Laatst gemeten afwijking van de motor tegen Link, in microseconden (positief: de motor
/// loopt voor), en hoe vaak er in één keer gesprongen werd.
static ERROR_US: AtomicI64 = AtomicI64::new(0);
static JUMPS: AtomicU64 = AtomicU64::new(0);

/// De sessie van dit proces (wordt bij de eerste vraag gemaakt, nog niet aangezet).
pub fn session() -> &'static AblLink {
    LINK.get_or_init(|| AblLink::new(120.0))
}

/// Staat Link aan? Goedkoop, ook in de audiothread.
pub fn on() -> bool {
    ON.load(Ordering::Acquire)
}

/// De klok van Link in microseconden, als de sessie bestaat. Goedkoop, ook in de audiothread.
pub fn now_us() -> Option<i64> {
    if !on() {
        return None;
    }
    LINK.get().map(|l| l.clock_micros())
}

/// Aan of uit, en start/stop delen.
pub fn set(on: bool, start_stop: bool) {
    let l = session();
    l.enable_start_stop_sync(start_stop);
    START_STOP.store(start_stop, Ordering::Release);
    if on != l.is_enabled() {
        l.enable(on);
    }
    ON.store(on, Ordering::Release);
}

pub fn start_stop() -> bool {
    START_STOP.load(Ordering::Acquire)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkStatus {
    pub enabled: bool,
    pub start_stop: bool,
    pub peers: u64,
    pub bpm: f64,
    /// De sessie speelt (alleen zinvol met start/stop delen).
    pub playing: bool,
    /// Laatst gemeten afwijking van de motor tegen de sessie (ms, positief: voor).
    pub error_ms: f64,
    pub jumps: u64,
}

/// Hoe de sessie er nu voor staat (niet in de audiothread).
pub fn status() -> LinkStatus {
    let Some(l) = LINK.get() else {
        return LinkStatus { enabled: false, start_stop: start_stop(), peers: 0, bpm: 0.0, playing: false, error_ms: 0.0, jumps: 0 };
    };
    let mut st = SessionState::new();
    l.capture_app_session_state(&mut st);
    LinkStatus {
        enabled: on(),
        start_stop: start_stop(),
        peers: if on() { l.num_peers() } else { 0 },
        bpm: st.tempo(),
        playing: st.is_playing(),
        error_ms: ERROR_US.load(Ordering::Relaxed) as f64 / 1000.0,
        jumps: JUMPS.load(Ordering::Relaxed),
    }
}

/// Een nieuw tempo naar de sessie (wie in OhMyDAW het tempo verzet).
pub fn set_tempo(bpm: f64) {
    if !on() || !(20.0..=999.0).contains(&bpm) {
        return;
    }
    let l = session();
    let mut st = SessionState::new();
    l.capture_app_session_state(&mut st);
    st.set_tempo(bpm, l.clock_micros());
    l.commit_app_session_state(&st);
}

/// Spelen of stoppen naar de sessie (alleen met start/stop delen).
pub fn set_playing(playing: bool) {
    if !on() || !start_stop() {
        return;
    }
    let l = session();
    let mut st = SessionState::new();
    l.capture_app_session_state(&mut st);
    if st.is_playing() != playing {
        st.set_is_playing(playing, l.clock_micros());
        l.commit_app_session_state(&st);
    }
}

/// Waar `sec` in zijn maat valt: kwartnoten sinds het begin van de maat, en hoe lang die
/// maat is in kwartnoten (het quantum voor Link: 4 in 4/4, 3 in 6/8).
pub fn bar_phase(map: &crate::tempo::TempoMap, sec: f64) -> (f64, f64) {
    let q = map.q_of_sec(sec.max(0.0));
    let bar = map.bar_of_q(q).floor().max(0.0);
    let q0 = map.q_of_bar(bar);
    let quantum = map.q_of_bar(bar + 1.0) - q0;
    (q - q0, quantum)
}

/// `x` naar het bereik [-q/2, q/2).
pub fn wrap(x: f64, q: f64) -> f64 {
    if q <= 0.0 {
        return 0.0;
    }
    (x + q / 2.0).rem_euclid(q) - q / 2.0
}

/// Hoeveel tellen (kwartnoten) de motor voorloopt op de sessie: de plek in de maat van het
/// stuk min de phase van Link, binnen een halve maat. `quantum` is de maat in kwartnoten.
pub fn phase_error(engine_phase: f64, link_phase: f64, quantum: f64) -> f64 {
    wrap(engine_phase - link_phase, quantum)
}

/// Kleiner dan dit (in seconden) wordt bijgeschoven, groter in één keer gesprongen.
pub const JUMP_SEC: f64 = 0.020;
/// Hooguit zoveel monsters per blok bijschuiven.
pub const NUDGE_MAX: i64 = 4;

/// Hoeveel monsters de plek terug moet (positief) om de afwijking `err` (in monsters)
/// weg te werken: bijschuiven met hooguit `NUDGE_MAX` per blok, een kwart per keer,
/// binnen een monster niets; boven `jump` alles in één keer.
pub fn nudge(err: f64, jump: f64) -> i64 {
    if err.abs() >= jump {
        return err.round() as i64;
    }
    if err.abs() < 1.0 {
        return 0;
    }
    let n = (err / 4.0).round() as i64;
    let n = if n == 0 { err.signum() as i64 } else { n };
    n.clamp(-NUDGE_MAX, NUDGE_MAX)
}

/// Hoeveel tellen er nog gewacht moet worden tot de phase van Link `link_phase` bij
/// `want` uitkomt (beide in kwartnoten binnen een maat van `quantum`): 0 tot een maat.
pub fn wait_beats(want: f64, link_phase: f64, quantum: f64) -> f64 {
    if quantum <= 0.0 {
        return 0.0;
    }
    let w = (want - link_phase).rem_euclid(quantum);
    // Afrondingsfout net onder een hele maat: niet een hele maat wachten.
    if quantum - w < 1e-9 {
        0.0
    } else {
        w
    }
}

/// De kant van de rekenthread: de vooraf gemaakte `SessionState` en wat er gemeten is.
pub struct Follow {
    state: SessionState,
}

impl Default for Follow {
    fn default() -> Self {
        Self::new()
    }
}

/// Wat de rekenthread doet met een blok.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    /// Niets (Link uit of de klok onbekend).
    None,
    /// Zoveel monsters terug (negatief: vooruit).
    Shift(i64),
}

impl Follow {
    pub fn new() -> Follow {
        Follow { state: SessionState::new() }
    }

    /// Zoveel monsters stilte voor een start: tot de phase van Link op `phase` (kwartnoten in
    /// de maat van het stuk, maat van `quantum`) uitkomt, gezien wanneer het eerste monster
    /// klinkt (`heard_us`). Met start/stop delen zegt de sessie dat er gespeeld wordt.
    pub fn wait_frames(&mut self, heard_us: i64, phase: f64, quantum: f64, sample_rate: f64) -> u64 {
        let Some(l) = LINK.get() else { return 0 };
        l.capture_audio_session_state(&mut self.state);
        let lp = self.state.phase_at_time(heard_us, quantum);
        let beats = wait_beats(phase, lp, quantum);
        let start_us = self.state.time_at_beat(self.state.beat_at_time(heard_us, quantum) + beats, quantum);
        let frames = ((start_us - heard_us).max(0) as f64 / 1e6 * sample_rate).round() as u64;
        if start_stop() && !self.state.is_playing() {
            self.state.set_is_playing(true, start_us);
            l.commit_audio_session_state(&self.state);
        }
        frames
    }

    /// De afwijking op het moment `heard_us` waarop het blok dat begint op `phase` (kwartnoten
    /// in de maat van het stuk) te horen is, en wat eraan te doen.
    pub fn step(&mut self, heard_us: i64, phase: f64, quantum: f64, sample_rate: f64) -> Step {
        let Some(l) = LINK.get() else { return Step::None };
        l.capture_audio_session_state(&mut self.state);
        let bpm = self.state.tempo();
        if !(bpm > 0.0) {
            return Step::None;
        }
        let lp = self.state.phase_at_time(heard_us, quantum);
        let beats = phase_error(phase, lp, quantum);
        let sec = beats * 60.0 / bpm;
        ERROR_US.store((sec * 1e6) as i64, Ordering::Relaxed);
        let n = nudge(sec * sample_rate, JUMP_SEC * sample_rate);
        if n.abs() as f64 >= JUMP_SEC * sample_rate {
            JUMPS.fetch_add(1, Ordering::Relaxed);
        }
        Step::Shift(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn afwijking_binnen_een_halve_maat() {
        // Met de hand: de motor staat op tel 0,1, Link op 3,9 in een maat van 4: de motor
        // is 0,2 tel voor (over de maatgrens heen), niet 3,8 achter.
        assert!((phase_error(0.1, 3.9, 4.0) - 0.2).abs() < 1e-12);
        assert!((phase_error(3.9, 0.1, 4.0) + 0.2).abs() < 1e-12);
        assert!((phase_error(1.5, 1.25, 4.0) - 0.25).abs() < 1e-12);
        // 6/8: een maat van 3 kwartnoten.
        assert!((phase_error(2.9, 0.0, 3.0) + 0.1).abs() < 1e-12);
    }

    #[test]
    fn wachten_tot_de_volgende_maat() {
        // Link op tel 1 van 4, het stuk begint op de maat (0): nog 3 tellen.
        assert!((wait_beats(0.0, 1.0, 4.0) - 3.0).abs() < 1e-12);
        // Precies op de maat: niet wachten.
        assert_eq!(wait_beats(0.0, 0.0, 4.0), 0.0);
        assert!(wait_beats(0.0, 4.0 - 1e-12, 4.0) < 1e-9);
        assert_eq!(wait_beats(0.0, 1e-12, 4.0), 0.0);
        // Begin midden in een maat (tel 2): wachten tot Link op tel 2 staat.
        assert!((wait_beats(2.0, 3.0, 4.0) - 3.0).abs() < 1e-12);
    }

    #[test]
    fn bijschuiven_in_kleine_stapjes_springen_bij_veel() {
        let jump = 0.020 * 48000.0;
        assert_eq!(nudge(0.4, jump), 0);
        assert_eq!(nudge(1.2, jump), 1);
        assert_eq!(nudge(-2.0, jump), -1);
        assert_eq!(nudge(10.0, jump), 3);
        assert_eq!(nudge(200.0, jump), NUDGE_MAX);
        assert_eq!(nudge(-200.0, jump), -NUDGE_MAX);
        assert_eq!(nudge(2000.0, jump), 2000);
    }

    #[test]
    fn een_sessie_die_niemand_aanzette_zegt_dat() {
        // Zonder `set` staat Link uit en is er geen klok.
        assert!(!on());
        assert_eq!(now_us(), None);
    }
}
