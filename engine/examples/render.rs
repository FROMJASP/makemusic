//! Een arrangement offline door de motor halen, zonder geluidskaart, voor de
//! vergelijking met de browser (scripts/parity.mjs).
//!
//! cargo run -p ohmydaw-engine --example render -- <map>
//!
//! In de map: meta.json ({ sampleRate, frames, samples: [{ id, channels }] }),
//! spec.json (het arrangement) en per sample <nummer>-<kanaal>.f32 (32-bit
//! float, little-endian). Schrijft engine-0.f32 en engine-1.f32 (links, rechts).
//!
//! Het stuk gaat zoals in de app door de rekenthread die vooruit rekent (stap 7) en
//! wordt per nagebootste kaartbuffer van 97 monsters opgehaald. `DIRECT=1`: rechtstreeks
//! door een speler in buffers van 437, zoals voor stap 7. `BOUNCE=1`: zoals de export van de
//! app (`BounceJob`), naar bounce-0.f32 en bounce-1.f32 (voor elastische regions, die alleen de
//! motor rekent: afspelen en export moeten gelijk zijn).

use std::collections::HashMap;
use std::sync::Arc;

use ohmydaw_engine::engine::Simulated;
use ohmydaw_engine::arrange::{Arrangement, ArrangementSpec, Sample};
use ohmydaw_engine::fx::FxBuilder;
use ohmydaw_engine::playback::{Controls, Player, NONE};
use ohmydaw_engine::tempo::TempoMap;

fn floats(path: &std::path::Path) -> Vec<f32> {
    let b = std::fs::read(path).expect("sample lezen");
    b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
}

fn main() {
    // Dit programma is ook de plug-in-host (zelfde aanpak als de app).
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
        // DISK=1: elke take als wav op schijf en van daar gelezen (stap 3), om te zien dat
        // het precies hetzelfde klinkt als uit het geheugen.
        let sample = if std::env::var("DISK").is_ok() {
            let p = dir.join(format!("{i}.wav"));
            let spec = hound::WavSpec { channels: n as u16, sample_rate: sr, bits_per_sample: 32, sample_format: hound::SampleFormat::Float };
            let mut w = hound::WavWriter::create(&p, spec).unwrap();
            for k in 0..channels[0].len() {
                for ch in &channels {
                    w.write_sample(ch[k]).unwrap();
                }
            }
            w.finalize().unwrap();
            Sample::from_disk(ohmydaw_engine::disk::DiskSource::open(&p, sr).unwrap())
        } else {
            Sample::mem(channels)
        };
        samples.insert(s["id"].as_str().unwrap().to_string(), Arc::new(sample));
    }
    if std::env::var_os("BOUNCE").is_some() {
        let job = ohmydaw_engine::engine::BounceJob::new(spec, samples, sr, TempoMap::new(120.0, 4, 4), 0, frames as u64, false);
        let out = job.run();
        for (i, ch) in out.chunks_exact(frames).enumerate() {
            let bytes: Vec<u8> = ch.iter().flat_map(|v| v.to_le_bytes()).collect();
            std::fs::write(dir.join(format!("bounce-{i}.f32")), bytes).unwrap();
        }
        println!("export: {frames} monsters op {sr} Hz");
        return;
    }
    // De inserts: effecten maken en in het rek van de speler zetten, zoals de motor doet.
    let mut fx = FxBuilder::new(sr);
    // Offline: op plug-ins wachten mag.
    fx.realtime = false;
    let mut pass = fx.pass();
    let mut arr = Arrangement::build_fx(&spec, &samples, sr, &mut pass);
    arr.sync_disk = true;
    let map = TempoMap::new(120.0, 4, 4);
    let (mut l, mut r) = (vec![0f32; frames], vec![0f32; frames]);
    if std::env::var_os("DIRECT").is_some() {
        let mut p = Player::new(sr, 512);
        for (slot, unit) in pass.finish() {
            p.install(slot, unit);
        }
        p.restart(0);
        let ctl = Controls { click_on: false, loop_start: 0, loop_end: NONE, end: NONE, stopping: false };
        let mut f = 0;
        while f < frames {
            // Rare buffergroottes, zoals een echte kaart.
            let n = std::env::var("DIRECT").ok().and_then(|v| v.parse().ok()).unwrap_or(437usize).min(frames - f);
            p.render(&arr, &map, ctl, f as u64, &mut l[f..f + n], &mut r[f..f + n]);
            f += n;
        }
    } else {
        let mut sim = Simulated::start(sr, arr, map, pass.finish(), true);
        sim.play_from(0);
        let mut f = 0;
        while f < frames {
            let n = 97.min(frames - f);
            // Offline: wachten tot de rekenthread zo ver is (in de app is hij vooruit).
            while sim.available() < n {
                std::thread::yield_now();
            }
            sim.callback(&mut l[f..f + n], &mut r[f..f + n]);
            f += n;
        }
        let st = sim.stats();
        assert_eq!(st.late, 0, "de ring was leeg");
    }
    for (i, ch) in [l, r].iter().enumerate() {
        let bytes: Vec<u8> = ch.iter().flat_map(|v| v.to_le_bytes()).collect();
        std::fs::write(dir.join(format!("engine-{i}.f32")), bytes).unwrap();
    }
    println!("{frames} monsters op {sr} Hz");
}
