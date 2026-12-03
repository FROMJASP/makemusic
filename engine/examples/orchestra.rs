//! De meetlat voor zware sessies (docs/zware-sessies.md, stap 0), zonder geluidskaart.
//!
//! 1. Opnemen: 128 ingangen door dezelfde schrijver als de motor (per kanaal een
//!    bestand), zo snel als het kan. Zegt hoeveel keer sneller dan realtime.
//! 2. Knippen: van elke ingang een take uit de opname, zoals na het stoppen.
//! 3. Afspelen: 150 sporen met EQ en compressor en 16 groepen, offline in buffers
//!    van 128. Zegt hoeveel procent van één kern dat kost en de zwaarste buffer.
//!
//! cargo run --release -p ohmydaw-engine --example orchestra [-- <seconden opnemen> <sporen>]

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

use ohmydaw_engine::arrange::{Arrangement, ArrangementSpec, RegionSpec, Sample, TrackSpec};
use ohmydaw_engine::engine::{extract, OfflineRecorder};
use ohmydaw_engine::fx::{FxBuilder, FxSpec};
use ohmydaw_engine::playback::{Controls, Player, NONE};
use ohmydaw_engine::tempo::TempoMap;

const SR: u32 = 48000;

fn noise(seed: u64) -> impl FnMut() -> f32 {
    let mut x = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
    move || {
        x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((x >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * 0.4
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let secs: usize = args.get(1).and_then(|v| v.parse().ok()).unwrap_or(60);
    let n_tracks: usize = args.get(2).and_then(|v| v.parse().ok()).unwrap_or(150);
    let inputs = 128usize;

    // ---------------------------------------------------------------- 1. opnemen
    let dir = std::env::temp_dir().join(format!("ohmydaw-orchestra-{}", std::process::id())).join("take-1");
    let _ = std::fs::remove_dir_all(dir.parent().unwrap());
    let rec = OfflineRecorder::start(dir.clone(), (0..inputs as u16).collect(), inputs, SR).unwrap();
    let block = 256usize;
    let mut buf = vec![0f32; block * inputs];
    let mut gen = noise(1);
    let frames = secs * SR as usize;
    let t = Instant::now();
    let mut gen_time = 0f64;
    for _ in 0..frames / block {
        let g = Instant::now();
        for v in buf.iter_mut() {
            *v = gen();
        }
        gen_time += g.elapsed().as_secs_f64();
        rec.write(&buf);
    }
    let got = rec.finish().unwrap();
    let write = t.elapsed().as_secs_f64() - gen_time;
    let bytes = got as f64 * inputs as f64 * 4.0;
    println!("Opnemen: {inputs} ingangen x {secs} s ({:.1} GB) in {:.2} s: {:.0}x realtime, {:.0} MB/s", bytes / 1e9, write, secs as f64 / write, bytes / 1e6 / write);

    // ---------------------------------------------------------------- 2. knippen
    let t = Instant::now();
    let mut total = 0usize;
    for k in 0..inputs {
        let take = extract(&dir, &[k], 0, got as i64).unwrap();
        total += take[0].len();
    }
    let cut = t.elapsed().as_secs_f64();
    println!("Knippen: {inputs} takes van {secs} s in {cut:.2} s ({:.0} ms per take, {} monsters)", cut * 1000.0 / inputs as f64, total);
    let _ = std::fs::remove_dir_all(dir.parent().unwrap());

    // ---------------------------------------------------------------- 3. afspelen
    // Eén gedeelde take van 20 s in het geheugen (zoals nu: alles in RAM), elk spoor zijn eigen region.
    let len = 20usize;
    let mut g = noise(2);
    let sample: Vec<f32> = (0..SR as usize * len).map(|_| g()).collect();
    let samples = HashMap::from([("t".to_string(), Arc::new(Sample { channels: vec![sample] }))]);
    let fx = |id: String, kind: &str, params: &[(&str, f64)]| FxSpec {
        id,
        kind: kind.into(),
        bypass: false,
        params: params.iter().map(|(k, v)| (k.to_string(), *v)).collect(),
        auto: HashMap::new(),
        plugin: None,
    };
    let groups = 16usize;
    let mut tracks: Vec<TrackSpec> = (0..n_tracks)
        .map(|i| TrackSpec {
            id: format!("s{i}"),
            volume_db: -12.0,
            pan: (i as f64 / n_tracks as f64) * 2.0 - 1.0,
            audible: true,
            invert: false,
            is_bus: false,
            bus: Some(format!("g{}", i % groups)),
            volume_auto: vec![],
            pan_auto: vec![],
            inserts: vec![fx(format!("eq{i}"), "eq", &[("low", 2.0), ("high", -1.5)]), fx(format!("c{i}"), "comp", &[])],
            regions: vec![RegionSpec { take_id: "t".into(), start: 0.0, offset: (i % 7) as f64 * 0.1, length: len as f64 - 1.0, fade_in: 0.01, fade_out: 0.01, gain_db: 0.0, raw: false, rate: None }],
        })
        .collect();
    tracks.extend((0..groups).map(|k| TrackSpec {
        id: format!("g{k}"),
        volume_db: 0.0,
        pan: 0.0,
        audible: true,
        invert: false,
        is_bus: true,
        bus: None,
        volume_auto: vec![],
        pan_auto: vec![],
        inserts: vec![fx(format!("geq{k}"), "eq", &[("mid", 1.0)])],
        regions: vec![],
    }));
    let spec = ArrangementSpec {
        tracks,
        master_db: -6.0,
        master_auto: vec![],
        master_inserts: vec![fx("ml".into(), "limiter", &[])],
        click_db: 0.0,
        click_pan: 0.0,
        click_audible: false,
    };
    let mut b = FxBuilder::new(SR);
    b.realtime = false;
    let mut pass = b.pass();
    let arr = Arrangement::build_fx(&spec, &samples, SR, &mut pass);
    let buffer = 128usize;
    let mut pl = Player::new(SR, buffer);
    for (slot, u) in pass.finish() {
        pl.install(slot, u);
    }
    pl.restart(0);
    let ctl = Controls { click_on: false, loop_start: 0, loop_end: NONE, end: NONE, stopping: false };
    let map = TempoMap::new(120.0, 4, 4);
    let play = 10usize;
    let n = SR as usize * play;
    let (mut l, mut r) = (vec![0f32; buffer], vec![0f32; buffer]);
    let mut times = Vec::with_capacity(n / buffer);
    let t = Instant::now();
    for f in (0..n).step_by(buffer) {
        let b0 = Instant::now();
        pl.render(&arr, &map, ctl, f as u64, &mut l, &mut r);
        times.push(b0.elapsed().as_secs_f64());
    }
    let used = t.elapsed().as_secs_f64() / play as f64 * 100.0;
    let budget = buffer as f64 / SR as f64;
    times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let pct = |q: f64| times[((times.len() - 1) as f64 * q) as usize] / budget * 100.0;
    println!(
        "Afspelen: {n_tracks} sporen met EQ en compressor, {groups} groepen, buffer {buffer}: {used:.0}% van één kern; buffer mediaan {:.0}%, 99% {:.0}%, zwaarste {:.0}% van de beschikbare tijd",
        pct(0.5),
        pct(0.99),
        pct(1.0)
    );
    // Geheugen zoals nu (elke take helemaal als 32-bit float in RAM).
    let per_hour = SR as f64 * 3600.0 * 4.0 / 1e9;
    println!("Geheugen nu: {:.2} GB per mic per uur; 128 mics x 2 uur = {:.0} GB", per_hour, per_hour * 128.0 * 2.0);
}
