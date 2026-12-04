//! Freeze nagerekend (docs/offline.md): klinkt een project met bevroren sporen precies als live?
//!
//! cargo run -p ohmydaw-engine --example freeze -- <map>
//!
//! Dezelfde map als `render` (scripts/parity.mjs). Elk spoor met inserts of een instrument (geen
//! bus, geen sidechain) wordt bevroren zoals de app het doet: alleen dat spoor door de motor, de tap
//! na zijn inserts (`BounceJob::run_tap`), en dan speelt die take als één ruwe region zonder keten.
//! Daarna het hele stuk live en bevroren door de rekenthread, monster voor monster vergeleken.
//! Faalt boven -100 dB (verschil ten opzichte van het signaal).

use std::collections::HashMap;
use std::sync::Arc;

use ohmydaw_engine::arrange::{Arrangement, ArrangementSpec, RegionSpec, Sample};
use ohmydaw_engine::engine::{BounceJob, Simulated};
use ohmydaw_engine::fx::FxBuilder;
use ohmydaw_engine::tempo::TempoMap;

fn floats(path: &std::path::Path) -> Vec<f32> {
    let b = std::fs::read(path).expect("sample lezen");
    b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
}

fn render(spec: &ArrangementSpec, samples: &HashMap<String, Arc<Sample>>, sr: u32, frames: usize) -> [Vec<f32>; 2] {
    let mut fx = FxBuilder::new(sr);
    fx.realtime = false;
    let mut pass = fx.pass();
    let mut arr = Arrangement::build_fx(spec, samples, sr, &mut pass);
    arr.sync_disk = true;
    let mut sim = Simulated::start(sr, arr, TempoMap::new(120.0, 4, 4), pass.finish(), true);
    sim.play_from(0);
    let (mut l, mut r) = (vec![0f32; frames], vec![0f32; frames]);
    let mut f = 0;
    while f < frames {
        let n = 97.min(frames - f);
        while sim.available() < n {
            std::thread::yield_now();
        }
        sim.callback(&mut l[f..f + n], &mut r[f..f + n]);
        f += n;
    }
    [l, r]
}

fn main() {
    if let Some(code) = ohmydaw_engine::fx::host_from_args() {
        std::process::exit(code);
    }
    let dir = std::path::PathBuf::from(std::env::args().nth(1).expect("map"));
    let meta: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.join("meta.json")).unwrap()).unwrap();
    let spec: ArrangementSpec = serde_json::from_slice(&std::fs::read(dir.join("spec.json")).unwrap()).unwrap();
    let sr = meta["sampleRate"].as_u64().unwrap() as u32;
    let frames = meta["frames"].as_u64().unwrap() as usize;
    let mut samples = HashMap::new();
    for (i, s) in meta["samples"].as_array().unwrap().iter().enumerate() {
        let n = s["channels"].as_u64().unwrap() as usize;
        let channels: Vec<Vec<f32>> = (0..n).map(|c| floats(&dir.join(format!("{i}-{c}.f32")))).collect();
        samples.insert(s["id"].as_str().unwrap().to_string(), Arc::new(Sample::mem(channels)));
    }
    // Wie iets ontvangt (groep of send-doel) is een bus; een sleutel van een sidechain bevriezen we niet.
    let receives: Vec<String> = spec.tracks.iter().filter_map(|t| t.bus.clone()).chain(spec.tracks.iter().flat_map(|t| t.sends.iter().map(|x| x.to.clone()))).collect();
    let keyed = |t: &ohmydaw_engine::arrange::TrackSpec| t.inserts.iter().any(|e| e.key.is_some());
    let mut frozen = spec.clone();
    let mut n = 0;
    for t in frozen.tracks.iter_mut() {
        if t.is_bus || receives.contains(&t.id) || keyed(t) || (t.inserts.is_empty() && t.instrument.is_none()) {
            continue;
        }
        // Zoals tapSpec in src/lib/nativeSpec.ts: alleen dit spoor, 0 dB, midden, zonder sends en groep.
        let mut solo = t.clone();
        solo.volume_db = 0.0;
        solo.pan = 0.0;
        solo.audible = true;
        solo.invert = false;
        solo.bus = None;
        solo.sends = vec![];
        solo.volume_auto = vec![];
        solo.pan_auto = vec![];
        let tap = ArrangementSpec { tracks: vec![solo], master_db: 0.0, master_auto: vec![], master_inserts: vec![], click_db: -100.0, click_pan: 0.0, click_audible: false };
        let data = BounceJob::new(tap, samples.clone(), sr, TempoMap::new(120.0, 4, 4), 0, frames as u64, false).run_tap(&t.id).expect("tap");
        let id = format!("freeze-{}", t.id);
        let len = data[0].len() as f64 / sr as f64;
        println!("bevroren: {} ({} {})", t.id, data.len(), if data.len() > 1 { "kanalen" } else { "kanaal" });
        samples.insert(id.clone(), Arc::new(Sample::mem(data)));
        t.inserts = vec![];
        t.instrument = None;
        t.notes = vec![];
        t.regions = vec![RegionSpec { take_id: id, start: 0.0, offset: 0.0, length: len, fade_in: 0.0, fade_out: 0.0, fade_in_shape: None, fade_out_shape: None, gain_line: vec![], gain_db: 0.0, raw: true, rate: None, elastic: None }];
        n += 1;
    }
    if n == 0 {
        println!("geen spoor om te bevriezen");
        return;
    }
    let live = render(&spec, &samples, sr, frames);
    let ice = render(&frozen, &samples, sr, frames);
    let mut fail = false;
    for c in 0..2 {
        let (mut sig, mut err, mut max) = (0f64, 0f64, 0f32);
        for (a, b) in live[c].iter().zip(&ice[c]) {
            sig += (*a as f64).powi(2);
            err += ((a - b) as f64).powi(2);
            max = max.max((a - b).abs());
        }
        let rel = 10.0 * (err.max(1e-30) / sig.max(1e-12)).log10();
        println!("{}: freeze tegen live {rel:.1} dB, grootste afwijking {max:.2e}", if c == 0 { "links" } else { "rechts" });
        if !(rel < -100.0) {
            fail = true;
        }
    }
    if fail {
        eprintln!("freeze klinkt niet als live");
        std::process::exit(1);
    }
}
