//! Ableton Link voor het scherm (engine/src/link.rs, docs/link.md). De sessie hoort bij
//! het proces, niet bij de motor: aanzetten en het tempo werken ook zonder draaiende motor.

use ohmydaw_engine::link::{self, LinkStatus};
use ohmydaw_engine::tempo::TempoMap;
use tauri::State;

use crate::{with, Audio};

/// Link aan of uit, en start/stop delen met de anderen.
#[tauri::command(async)]
pub fn engine_link_set(on: bool, start_stop: bool) -> LinkStatus {
    link::set(on, start_stop);
    link::status()
}

/// Deelnemers, tempo en of de sessie speelt.
#[tauri::command(async)]
pub fn engine_link_status() -> LinkStatus {
    link::status()
}

/// Het tempo dat je in OhMyDAW zet gaat naar de sessie.
#[tauri::command(async)]
pub fn engine_link_tempo(bpm: f64) {
    link::set_tempo(bpm);
}

/// Een ander tempo terwijl er gespeeld wordt: de plek blijft dezelfde in kwartnoten.
#[tauri::command(async)]
pub fn engine_set_tempo_live(audio: State<Audio>, map: TempoMap, end: Option<u64>, looped: Option<(u64, u64)>) -> Result<(), String> {
    with(&audio, |e| e.set_tempo_live(map, end, looped))
}
