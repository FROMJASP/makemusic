//! Proef: het model ophalen (als het er nog niet is) en een wav uitschrijven.
//! cargo run --release -p ohmydaw-stt --example try -- <wav (16-bit PCM)> [modelmap]
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64};

static PCT: AtomicU32 = AtomicU32::new(0);
static CANCEL: AtomicBool = AtomicBool::new(false);

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let wav = std::fs::read(&args[1]).expect("wav");
    let dir = std::path::PathBuf::from(args.get(2).cloned().unwrap_or_else(|| format!("{}/Library/Caches/com.ohmydaw.app/models", std::env::var("HOME").unwrap())));
    let model = dir.join(ohmydaw_stt::MODEL_FILE);
    if !model.exists() {
        let (done, total) = (AtomicU64::new(0), AtomicU64::new(0));
        let t = std::time::Instant::now();
        ohmydaw_stt::download(ohmydaw_stt::MODEL_URL, &model, &done, &total, &AtomicBool::new(false)).expect("download");
        println!("model opgehaald: {} bytes in {:.1} s", done.into_inner(), t.elapsed().as_secs_f64());
    }
    // Een eenvoudige wav: zoek "fmt " en "data".
    let find = |tag: &[u8]| wav.windows(4).position(|w| w == tag).unwrap();
    let f = find(b"fmt ");
    let chans = u16::from_le_bytes([wav[f + 10], wav[f + 11]]) as usize;
    let sr = u32::from_le_bytes([wav[f + 12], wav[f + 13], wav[f + 14], wav[f + 15]]);
    let d = find(b"data") + 8;
    let samples: Vec<f32> = wav[d..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
    let per: Vec<Vec<f32>> = (0..chans).map(|c| samples.iter().skip(c).step_by(chans).copied().collect()).collect();
    let pcm = ohmydaw_stt::to_16k(&per, sr);
    let t = std::time::Instant::now();
    let segs = ohmydaw_stt::transcribe(&model, &pcm, None, &PCT, &CANCEL).expect("transcribe");
    println!("{:.1} s geluid in {:.1} s", pcm.len() as f64 / 16000.0, t.elapsed().as_secs_f64());
    for s in segs {
        println!("[{:.2} - {:.2}] {}", s.t0, s.t1, s.text);
    }
}
