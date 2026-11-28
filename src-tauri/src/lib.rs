//! De desktop-app: hetzelfde scherm als de website, plus een geluidsmotor die
//! rechtstreeks met je geluidskaart praat. Het scherm roept de motor aan via
//! deze commando's; zie `src/lib/engine.ts` aan de webkant.

use std::path::PathBuf;
use std::sync::Mutex;

use makemusic_engine::devices::{self, DeviceInfo};
use makemusic_engine::tempo::TempoMap;
use makemusic_engine::{Engine, EngineConfig, Recording, RunningInfo, Status};
use tauri::{Manager, State};

#[derive(Default)]
struct Audio(Mutex<Option<Engine>>);

fn with<T>(audio: &State<Audio>, f: impl FnOnce(&Engine) -> Result<T, String>) -> Result<T, String> {
    let guard = audio.0.lock().map_err(|_| "motor op slot".to_string())?;
    let engine = guard.as_ref().ok_or("de motor staat uit")?;
    f(engine)
}

#[tauri::command]
fn engine_devices() -> Vec<DeviceInfo> {
    devices::list()
}

#[tauri::command]
fn engine_start(audio: State<Audio>, config: EngineConfig) -> Result<RunningInfo, String> {
    let mut guard = audio.0.lock().map_err(|_| "motor op slot".to_string())?;
    // Eerst de oude dicht, anders houdt hij de kaart vast.
    *guard = None;
    let engine = Engine::start(config)?;
    let info = engine.info().clone();
    *guard = Some(engine);
    Ok(info)
}

#[tauri::command]
fn engine_shutdown(audio: State<Audio>) -> Result<(), String> {
    *audio.0.lock().map_err(|_| "motor op slot".to_string())? = None;
    Ok(())
}

#[tauri::command]
fn engine_status(audio: State<Audio>) -> Result<Status, String> {
    with(&audio, |e| Ok(e.status()))
}

#[tauri::command]
fn engine_play(audio: State<Audio>) -> Result<(), String> {
    with(&audio, |e| {
        e.play();
        Ok(())
    })
}

#[tauri::command]
fn engine_stop(audio: State<Audio>) -> Result<Option<Recording>, String> {
    with(&audio, |e| Ok(e.stop()))
}

#[tauri::command]
fn engine_seek(audio: State<Audio>, frame: u64) -> Result<(), String> {
    with(&audio, |e| {
        e.seek(frame);
        Ok(())
    })
}

#[tauri::command]
fn engine_set_tempo(audio: State<Audio>, map: TempoMap) -> Result<(), String> {
    with(&audio, |e| e.set_tempo(map))
}

#[tauri::command]
fn engine_set_click(audio: State<Audio>, on: bool) -> Result<(), String> {
    with(&audio, |e| {
        e.set_click(on);
        Ok(())
    })
}

#[tauri::command]
fn engine_set_monitor(audio: State<Audio>, channel: Option<u16>, gain: f32) -> Result<(), String> {
    with(&audio, |e| {
        e.set_monitor(channel, gain);
        Ok(())
    })
}

#[tauri::command]
fn engine_set_extra_latency(audio: State<Audio>, frames: i64) -> Result<(), String> {
    with(&audio, |e| {
        e.set_extra_latency(frames);
        Ok(())
    })
}

/// Opnames gaan naar de app-map van de gebruiker, niet waar het scherm wil:
/// een webpagina hoort niet zelf paden op je schijf te kiezen.
#[tauri::command]
fn engine_record_start(app: tauri::AppHandle, audio: State<Audio>, channels: Vec<u16>) -> Result<String, String> {
    let dir: PathBuf = app.path().app_data_dir().map_err(|e| e.to_string())?.join("takes");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = dir.join(format!("take-{stamp}.wav"));
    with(&audio, |e| e.record_start(path.clone(), channels))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn engine_position(audio: State<Audio>, frame: f64) -> Result<makemusic_engine::tempo::Position, String> {
    with(&audio, |e| Ok(e.position_of(frame)))
}

#[tauri::command]
fn engine_record_stop(audio: State<Audio>) -> Result<Option<Recording>, String> {
    with(&audio, |e| e.record_stop())
}

pub fn run() {
    tauri::Builder::default()
        // Bijwerken: de app zoekt in de nieuwste GitHub-release naar latest.json en
        // neemt alleen een versie aan die met onze sleutel ondertekend is.
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Herstarten na het bijwerken.
        .plugin(tauri_plugin_process::init())
        .manage(Audio::default())
        .invoke_handler(tauri::generate_handler![
            engine_devices,
            engine_start,
            engine_shutdown,
            engine_status,
            engine_play,
            engine_stop,
            engine_seek,
            engine_set_tempo,
            engine_set_click,
            engine_set_monitor,
            engine_set_extra_latency,
            engine_record_start,
            engine_record_stop,
            engine_position,
        ])
        .run(tauri::generate_context!())
        .expect("makemusic kon niet starten");
}
