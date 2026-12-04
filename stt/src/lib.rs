//! Spraak naar tekst (docs/stt.md): whisper.cpp in de app zelf (via `whisper-rs`), het model bij eerste gebruik naar de
//! cachemap van de app. Niets gaat het net op behalve het ophalen van het model. Rekent op de thread van wie het
//! aanroept (nooit de audiothread).

use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};

use serde::Serialize;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

/// Het model: whisper base, meertalig (ook Nederlands), MIT (OpenAI), in het formaat van whisper.cpp.
pub const MODEL_FILE: &str = "ggml-base.bin";
pub const MODEL_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin";
/// Ongeveer, voor de vraag vooraf en als de server geen lengte geeft.
pub const MODEL_BYTES: u64 = 147_951_465;

/// Eén zin: begin en eind in seconden vanaf het begin van het stuk, en de tekst.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Segment {
    pub t0: f64,
    pub t1: f64,
    pub text: String,
}

/// Het model ophalen naar `dest` (eerst `dest.part`, dan hernoemen). `done`/`total` voor de voortgang, `cancel` stopt.
pub fn download(url: &str, dest: &Path, done: &AtomicU64, total: &AtomicU64, cancel: &AtomicBool) -> Result<(), String> {
    if let Some(dir) = dest.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let part = dest.with_extension("part");
    let resp = ureq::get(url).call().map_err(|e| e.to_string())?;
    let len = resp.header("Content-Length").and_then(|v| v.parse::<u64>().ok()).unwrap_or(MODEL_BYTES);
    total.store(len, Ordering::Relaxed);
    done.store(0, Ordering::Relaxed);
    let mut r = resp.into_reader();
    let mut f = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 1 << 16];
    loop {
        if cancel.load(Ordering::Relaxed) {
            drop(f);
            let _ = std::fs::remove_file(&part);
            return Err("cancelled".into());
        }
        let n = r.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        f.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        done.fetch_add(n as u64, Ordering::Relaxed);
    }
    f.sync_all().map_err(|e| e.to_string())?;
    drop(f);
    if done.load(Ordering::Relaxed) < 1_000_000 {
        let _ = std::fs::remove_file(&part);
        return Err("the model download was incomplete".into());
    }
    std::fs::rename(&part, dest).map_err(|e| e.to_string())
}

/// Mono op 16 kHz (wat whisper wil): de kanalen gemiddeld, eerst een gemiddelde over een venster zo breed als de stap
/// (tegen vouwen), dan lineair tussen de monsters.
pub fn to_16k(chans: &[Vec<f32>], sr: u32) -> Vec<f32> {
    let n = chans.first().map(|c| c.len()).unwrap_or(0);
    if n == 0 || sr == 0 {
        return vec![];
    }
    let k = chans.len() as f32;
    let mono: Vec<f32> = (0..n).map(|i| chans.iter().map(|c| c[i]).sum::<f32>() / k).collect();
    let ratio = sr as f64 / 16000.0;
    let half = (ratio / 2.0).floor() as isize;
    let smooth: Vec<f32> = if half > 0 {
        let mut acc = vec![0f64; n + 1];
        for i in 0..n {
            acc[i + 1] = acc[i] + mono[i] as f64;
        }
        (0..n as isize)
            .map(|i| {
                let a = (i - half).max(0) as usize;
                let b = ((i + half + 1) as usize).min(n);
                ((acc[b] - acc[a]) / (b - a) as f64) as f32
            })
            .collect()
    } else {
        mono
    };
    let out = ((n as f64) / ratio).floor() as usize;
    (0..out)
        .map(|j| {
            let p = j as f64 * ratio;
            let i = p.floor() as usize;
            let f = (p - i as f64) as f32;
            let a = smooth[i.min(n - 1)];
            let b = smooth[(i + 1).min(n - 1)];
            a + (b - a) * f
        })
        .collect()
}

/// Uitschrijven met het model op `model`. `pct` krijgt de voortgang (0 tot 100), `cancel` stopt. Taal: `None` is
/// automatisch.
pub fn transcribe(model: &Path, pcm16k: &[f32], lang: Option<&str>, pct: &'static AtomicU32, cancel: &'static AtomicBool) -> Result<Vec<Segment>, String> {
    let ctx = WhisperContext::new_with_params(model, WhisperContextParameters::default()).map_err(|e| format!("model: {e}"))?;
    let mut state = ctx.create_state().map_err(|e| e.to_string())?;
    let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    p.set_language(Some(lang.unwrap_or("auto")));
    p.set_print_progress(false);
    p.set_print_realtime(false);
    p.set_print_timestamps(false);
    p.set_print_special(false);
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 8);
    p.set_n_threads(threads as i32);
    pct.store(0, Ordering::Relaxed);
    p.set_progress_callback_safe(move |v: i32| pct.store(v.clamp(0, 100) as u32, Ordering::Relaxed));
    // Stoppen: een eigen C-callback die de vlag leest (set_abort_callback_safe van whisper-rs 0.16 geeft de verkeerde
    // pointer door, waardoor whisper meteen stopt met "failed to encode").
    unsafe extern "C" fn stop(user: *mut std::ffi::c_void) -> bool {
        // SAFETY: `user` is het adres van een static AtomicBool (zie hieronder); die leeft het hele programma.
        unsafe { (*(user as *const AtomicBool)).load(Ordering::Relaxed) }
    }
    // SAFETY: de callback leest alleen de static `cancel`.
    unsafe {
        p.set_abort_callback(Some(stop));
        p.set_abort_callback_user_data(cancel as *const AtomicBool as *mut std::ffi::c_void);
    }
    state.full(p, pcm16k).map_err(|e| e.to_string())?;
    if cancel.load(Ordering::Relaxed) {
        return Err("cancelled".into());
    }
    let mut out = vec![];
    for seg in state.as_iter() {
        let text = seg.to_str_lossy().map_err(|e| e.to_string())?.trim().to_string();
        if text.is_empty() {
            continue;
        }
        out.push(Segment { t0: seg.start_timestamp() as f64 / 100.0, t1: seg.end_timestamp() as f64 / 100.0, text });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn naar_16k() {
        // Een seconde op 48 kHz is 16000 monsters; een toon van 440 Hz blijft 440 Hz (nuldoorgangen tellen).
        let x: Vec<f32> = (0..48000).map(|i| (2.0 * std::f64::consts::PI * 440.0 * i as f64 / 48000.0).sin() as f32).collect();
        let y = to_16k(&[x.clone(), x], 48000);
        assert_eq!(y.len(), 16000);
        let zc = y.windows(2).filter(|w| (w[0] < 0.0) != (w[1] < 0.0)).count();
        assert!((zc as i64 - 880).abs() <= 4, "{zc}");
        // 16 kHz blijft gelijk.
        let z: Vec<f32> = (0..100).map(|i| i as f32).collect();
        assert_eq!(to_16k(&[z.clone()], 16000), z);
        assert!(to_16k(&[], 48000).is_empty());
    }
}
