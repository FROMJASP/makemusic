//! Sidechain van plug-ins van anderen zonder app: zoekt plug-ins, laadt elk effect en meldt
//! of het een sidechain-ingang heeft. Met een naam: stuurt een toon door die plug-in, met en
//! zonder sleutel op de tweede ingangsbus, en meldt het verschil.
//!
//! cargo build -p ohmydaw-plugins && cargo run -p ohmydaw-plugins --example sidechain [-- <naamdeel>]

use std::time::Duration;

use ohmydaw_plugins::bridge::{scan, Bridge, LoadSpec};

fn main() {
    let exe = std::env::current_exe().unwrap().parent().unwrap().parent().unwrap().join("ohmydaw-plughost");
    let (list, _) = scan(&exe, &[]);
    let want = std::env::args().nth(1);
    let sr = 48000;
    let b = Bridge::start(&exe, sr, 512).unwrap();
    for p in list.iter().filter(|p| p.features.iter().any(|f| f == "audio-effect")) {
        if want.as_ref().is_some_and(|w| !p.name.to_lowercase().contains(&w.to_lowercase())) {
            continue;
        }
        // STATE_IN=<bestand>: met deze toestand beginnen (bv. Surge XT Effects op de vocoder).
        let state = std::env::var("STATE_IN").ok().and_then(|f| std::fs::read(f).ok()).map(|b| ohmydaw_plugins::proto::b64::encode(&b));
        let loaded = match b.load(LoadSpec { format: p.format.clone(), path: p.path.clone(), id: p.id.clone(), state, ara: None }) {
            Ok(l) => l,
            Err(e) => {
                println!("{} [{}]: laadt niet ({e})", p.name, p.format);
                continue;
            }
        };
        println!("{} [{}]: {} in, sidechain {}", p.name, p.format, loaded.inputs, loaded.sidechain);
        if std::env::var_os("STATE").is_some() {
            if let Some(st) = b.get_state(loaded.slot) {
                let bytes = ohmydaw_plugins::proto::b64::decode(&st).unwrap_or_default();
                std::fs::write(format!("/tmp/omd-state-{}.bin", p.format), &bytes).unwrap();
                println!("  toestand: {} bytes", bytes.len());
            }
        }
        if want.is_none() || loaded.sidechain == 0 {
            b.unload(loaded.slot);
            continue;
        }
        // Een toon door de plug-in, de sleutel een harde ruis: zonder en met.
        let run = |key: bool| {
            b.reset(loaded.slot);
            let mut energy = 0.0f64;
            let mut seed = 1u32;
            for k in 0..200 {
                let mut l: Vec<f32> = (0..512).map(|i| ((k * 512 + i) as f32 * 220.0 * 2.0 * std::f32::consts::PI / sr as f32).sin() * 0.3).collect();
                let mut r = l.clone();
                let kl: Vec<f32> = (0..512)
                    .map(|_| {
                        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                        (seed >> 8) as f32 / (1 << 24) as f32 * 2.0 - 1.0
                    })
                    .collect();
                let got = if key { b.process_keyed(loaded.slot, &mut l, &mut r, true, (&kl, &kl), Duration::from_millis(200)) } else { b.process(loaded.slot, &mut l, &mut r, true, Duration::from_millis(200)) };
                assert!(got.is_some(), "host gaf niets terug");
                if k >= 100 {
                    energy += l.iter().map(|v| (*v as f64).powi(2)).sum::<f64>();
                }
            }
            energy
        };
        let (zonder, met, weer) = (run(false), run(true), run(false));
        println!("  energie zonder sleutel {zonder:.4}, met sleutel {met:.4} ({:+.2} dB), weer zonder {weer:.4}", 10.0 * (met / zonder.max(1e-12)).log10());
        b.unload(loaded.slot);
    }
}
