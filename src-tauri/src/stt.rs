//! Spraak naar tekst (docs/stt.md): de commando's om het model op te halen en een stuk take uit te schrijven. Het
//! rekenwerk staat in de crate `stt/`. Voortgang en stoppen via statische atomics: er loopt hoogstens één tegelijk.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::{with, Audio};
use ohmydaw_stt::{download, to_16k, transcribe, Segment, MODEL_BYTES, MODEL_FILE, MODEL_URL};

static DONE: AtomicU64 = AtomicU64::new(0);
static TOTAL: AtomicU64 = AtomicU64::new(0);
static PCT: AtomicU32 = AtomicU32::new(0);
static CANCEL: AtomicBool = AtomicBool::new(false);
/// 0 niets, 1 ophalen, 2 uitschrijven, 3 klaar, 4 fout.
static PHASE: AtomicU8 = AtomicU8::new(0);
static ERROR: Mutex<String> = Mutex::new(String::new());

fn model_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("models").join(MODEL_FILE))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SttStatus {
    ready: bool,
    bytes: u64,
}

/// Of het model er is, en hoe groot het (ongeveer) is.
#[tauri::command(async)]
pub fn stt_status(app: AppHandle) -> Result<SttStatus, String> {
    let p = model_path(&app)?;
    let ready = std::fs::metadata(&p).map(|m| m.len() > 1_000_000).unwrap_or(false);
    Ok(SttStatus { ready, bytes: MODEL_BYTES })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SttProgress {
    phase: &'static str,
    done: u64,
    total: u64,
    percent: u32,
    error: String,
}

#[tauri::command(async)]
pub fn stt_progress() -> SttProgress {
    let phase = match PHASE.load(Ordering::Relaxed) {
        1 => "download",
        2 => "transcribe",
        3 => "done",
        4 => "error",
        _ => "idle",
    };
    SttProgress { phase, done: DONE.load(Ordering::Relaxed), total: TOTAL.load(Ordering::Relaxed), percent: PCT.load(Ordering::Relaxed), error: ERROR.lock().map(|e| e.clone()).unwrap_or_default() }
}

#[tauri::command(async)]
pub fn stt_cancel() {
    CANCEL.store(true, Ordering::Relaxed);
}

/// Het model ophalen (op een eigen thread); voortgang via `stt_progress`.
#[tauri::command(async)]
pub fn stt_download(app: AppHandle) -> Result<(), String> {
    let dest = model_path(&app)?;
    if PHASE.load(Ordering::Relaxed) == 1 {
        return Ok(());
    }
    CANCEL.store(false, Ordering::Relaxed);
    PHASE.store(1, Ordering::Relaxed);
    std::thread::Builder::new()
        .name("ohmydaw-stt-download".into())
        .spawn(move || match download(MODEL_URL, &dest, &DONE, &TOTAL, &CANCEL) {
            Ok(()) => PHASE.store(3, Ordering::Relaxed),
            Err(e) => {
                *ERROR.lock().unwrap() = e;
                PHASE.store(4, Ordering::Relaxed);
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Monster `from` tot `to` van een take uitschrijven; zinnen met seconden vanaf `from`.
#[tauri::command]
pub async fn stt_transcribe(app: AppHandle, audio: State<'_, Audio>, take: String, from: i64, to: i64, language: Option<String>) -> Result<Vec<Segment>, String> {
    let model = model_path(&app)?;
    if !model.exists() {
        return Err("the speech model is not downloaded yet".into());
    }
    let (sample, rate) = with(&audio, |e| Ok((e.sample(&take).ok_or_else(|| "the engine does not have that take".to_string())?, e.info().sample_rate)))?;
    if to <= from || to - from > rate as i64 * 3 * 3600 {
        return Err("that range is not valid".into());
    }
    CANCEL.store(false, Ordering::Relaxed);
    PHASE.store(2, Ordering::Relaxed);
    let res = tauri::async_runtime::spawn_blocking(move || {
        let pcm = to_16k(&ohmydaw_engine::edit::read(&sample, from, to), rate);
        transcribe(&model, &pcm, language.as_deref(), &PCT, &CANCEL)
    })
    .await
    .map_err(|e| e.to_string())?;
    PHASE.store(if res.is_ok() { 3 } else { 4 }, Ordering::Relaxed);
    if let Err(e) = &res {
        *ERROR.lock().unwrap() = e.clone();
    }
    res
}
