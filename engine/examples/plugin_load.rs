//! De meetlat voor plug-ins van anderen (docs/zware-sessies.md, stap 6): N sporen met
//! elk K keer dezelfde effect-plug-in, live zoals de motor speelt (buffer 128, met
//! wachtgrens), zonder geluidskaart. Zegt hoeveel van de beschikbare tijd een buffer
//! kost en hoeveel buffers te laat waren.
//!
//! cargo run --release -p ohmydaw-engine --example plugin_load [-- <sporen> <per spoor> <naamdeel>]
//!
//! Vergelijken: `OFFLINE=1` (geen wachtgrens, dus nooit te laat) geeft een controlegetal dat
//! met en zonder bundels (`OHMYDAW_NO_BATCH=1`) en ketens (`OHMYDAW_NO_CHAIN=1`) gelijk moet
//! zijn. `OHMYDAW_PER_HOST=<n>` zet hoeveel plug-ins een host krijgt voor de volgende komt.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

use ohmydaw_engine::arrange::{Arrangement, ArrangementSpec, RegionSpec, Sample, TrackSpec};
use ohmydaw_engine::fx::{host_from_args, scan_plugins, FxBuilder, FxSpec, PluginRef};
use ohmydaw_engine::playback::{Controls, Player, NONE};
use ohmydaw_engine::tempo::TempoMap;

fn main() {
    if let Some(code) = host_from_args() {
        std::process::exit(code);
    }
    let args: Vec<String> = std::env::args().collect();
    let tracks: usize = args.get(1).and_then(|v| v.parse().ok()).unwrap_or(32);
    let per: usize = args.get(2).and_then(|v| v.parse().ok()).unwrap_or(2);
    let want = args.get(3).cloned().unwrap_or("AUBandpass".into());
    let (list, _) = scan_plugins(&[]);
    let p = list.iter().find(|p| p.name.to_lowercase().contains(&want.to_lowercase())).expect("plug-in niet gevonden");
    let sr = 48000u32;
    let buf = 128usize;
    let tone: Vec<f32> = (0..sr as usize * 4).map(|i| (i as f32 * 220.0 * 2.0 * std::f32::consts::PI / sr as f32).sin() * 0.3).collect();
    let samples = HashMap::from([("t".to_string(), Arc::new(Sample::mem(vec![tone])))]);
    let plug = |id: String| FxSpec {
        id,
        kind: "plugin".into(),
        bypass: false,
        params: HashMap::new(),
        auto: HashMap::new(),
        plugin: Some(PluginRef { format: p.format.clone(), path: p.path.clone(), id: p.id.clone(), state: None }),
    };
    let spec = ArrangementSpec {
        tracks: (0..tracks)
            .map(|i| TrackSpec {
                id: format!("t{i}"),
                volume_db: -12.0,
                pan: 0.0,
                audible: true,
                invert: false,
                is_bus: false,
                bus: None,
                volume_auto: vec![],
                pan_auto: vec![],
                inserts: (0..per).map(|k| plug(format!("p{i}-{k}"))).collect(),
                regions: vec![RegionSpec { take_id: "t".into(), start: 0.0, offset: 0.0, length: 4.0, fade_in: 0.0, fade_out: 0.0, gain_db: 0.0, raw: false, rate: None }],
            })
            .collect(),
        master_db: 0.0,
        master_auto: vec![],
        master_inserts: vec![],
        click_db: 0.0,
        click_pan: 0.0,
        click_audible: false,
    };
    let mut b = FxBuilder::new(sr);
    // OFFLINE=1: zoals de export (ruime wachtgrens), om de uitvoer bit voor bit te vergelijken.
    b.realtime = std::env::var_os("OFFLINE").is_none();
    let t = Instant::now();
    let mut pass = b.pass();
    let arr = Arrangement::build_fx(&spec, &samples, sr, &mut pass);
    let mut player = Player::new(sr, buf);
    for (slot, unit) in pass.finish() {
        player.install(slot, unit);
    }
    println!("{} x {} ({}), geladen in {:?}, fouten: {}", tracks, per, p.name, t.elapsed(), b.errors.len());
    player.restart(0);
    let ctl = Controls { click_on: false, loop_start: 0, loop_end: NONE, end: NONE, stopping: false };
    let map = TempoMap::new(120.0, 4, 4);
    let (mut l, mut r) = (vec![0f32; buf], vec![0f32; buf]);
    let budget = buf as f64 / sr as f64;
    let n = sr as usize * 3 / buf;
    let mut times = vec![];
    let mut sum = 0f64;
    for k in 0..n {
        // `render` telt op bij wat er staat (zoals de geluidskaart-callback na het wissen).
        l.fill(0.0);
        r.fill(0.0);
        let t = Instant::now();
        player.render(&arr, &map, ctl, (k * buf) as u64, &mut l, &mut r);
        times.push(t.elapsed().as_secs_f64() / budget * 100.0);
        let part = l.iter().chain(r.iter()).enumerate().map(|(i, v)| *v as f64 * (1.0 + (i % 7) as f64)).sum::<f64>();
        sum += part;
    }
    println!("controlegetal {sum:.9}");
    let late = times.iter().filter(|v| **v > 100.0).count();
    times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    println!(
        "{} plug-ins, buffer {buf}: mediaan {:.0}%, 99% {:.0}%, zwaarste {:.0}% van de beschikbare tijd; {late} van {n} buffers te laat",
        tracks * per,
        times[n / 2],
        times[n * 99 / 100],
        times[n - 1]
    );
    let (host_late, hosts) = b.plugin_late();
    println!("{hosts} hosts, {host_late} keer een host te laat (die buffer zonder zijn plug-ins)");
}
