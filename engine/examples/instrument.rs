//! Proef: een instrument-plug-in (standaard Surge XT) speelt noten via de motor, in elk
//! formaat dat op deze computer staat (CLAP, VST3, AU). Buffers van 256 zoals live.
//! Zegt per formaat of er geluid uitkomt, waar het begint (de eerste noot ligt op
//! 0,5 s), of het na de laatste noot weer stil wordt, en hoe zwaar een buffer was.
//!
//! cargo run --release -p ohmydaw-engine --example instrument [-- <naamdeel>]

use std::collections::HashMap;
use std::time::{Duration, Instant};

use ohmydaw_engine::arrange::{Arrangement, ArrangementSpec, InstrumentSpec, TrackSpec};
use ohmydaw_engine::fx::{host_from_args, scan_plugins, FxBuilder, PluginRef};
use ohmydaw_engine::playback::{Controls, Player, NONE};
use ohmydaw_engine::synth::NoteSpec;
use ohmydaw_engine::tempo::TempoMap;

fn main() {
    if let Some(code) = host_from_args() {
        std::process::exit(code);
    }
    let want = std::env::args().nth(1).unwrap_or_else(|| "surge xt".into()).to_lowercase();
    let (list, _) = scan_plugins(&[]);
    let mut fails = 0;
    for format in ["clap", "vst3", "au"] {
        let Some(p) = list.iter().find(|p| p.format == format && p.features.iter().any(|f| f == "instrument") && p.name.to_lowercase() == want || (p.format == format && p.features.iter().any(|f| f == "instrument") && p.name.to_lowercase().contains(&want) && !p.name.to_lowercase().contains("effect"))) else {
            println!("{format}: geen instrument \"{want}\" gevonden");
            continue;
        };
        let sr = 48000u32;
        // Een akkoord op 0,5 s (een seconde lang) en een losse noot op 2 s.
        let mut notes: Vec<NoteSpec> = [60.0, 64.0, 67.0].iter().map(|&k| NoteSpec { start: 0.5, length: 1.0, pitch: k, vel: 110.0 }).collect();
        notes.push(NoteSpec { start: 2.0, length: 0.25, pitch: 72.0, vel: 90.0 });
        let spec = ArrangementSpec {
            tracks: vec![TrackSpec {
                notes,
                instrument: Some(InstrumentSpec::Plugin { plugin: PluginRef { format: p.format.clone(), path: p.path.clone(), id: p.id.clone(), state: None } }),
                sends: vec![],
                id: "a".into(),
                volume_db: 0.0,
                pan: 0.0,
                audible: true,
                invert: false,
                is_bus: false,
                bus: None,
                volume_auto: vec![],
                pan_auto: vec![],
                inserts: vec![],
                regions: vec![],
            }],
            master_db: 0.0,
            master_auto: vec![],
            master_inserts: vec![],
            click_db: 0.0,
            click_pan: 0.0,
            click_audible: false,
        };
        let mut b = FxBuilder::new(sr);
        let mut pass = b.pass();
        let arr = Arrangement::build_fx(&spec, &HashMap::new(), sr, &mut pass);
        let mut player = Player::new(sr, 256);
        for (slot, unit) in pass.finish() {
            player.install(slot, unit);
        }
        if !b.errors.is_empty() {
            println!("{format}: fouten bij laden: {:?}", b.errors);
        }
        player.restart(0);
        let ctl = Controls { click_on: false, loop_start: 0, loop_end: NONE, end: NONE, stopping: false };
        let map = TempoMap::new(120.0, 4, 4);
        let total = sr as usize * 5;
        let (mut l, mut r) = (vec![0f32; 256], vec![0f32; 256]);
        let mut out = vec![0f32; total];
        let mut worst = Duration::ZERO;
        for k in 0..total / 256 {
            l.fill(0.0);
            r.fill(0.0);
            let t = Instant::now();
            player.render(&arr, &map, ctl, (k * 256) as u64, &mut l, &mut r);
            worst = worst.max(t.elapsed());
            for i in 0..256 {
                out[k * 256 + i] = l[i].abs().max(r[i].abs());
            }
        }
        let first = out.iter().position(|v| *v > 1e-4);
        let peak = out.iter().fold(0f32, |m, v| m.max(*v));
        let before = out[..(sr as f64 * 0.49) as usize].iter().fold(0f32, |m, v| m.max(*v));
        let tail = out[total - sr as usize / 4..].iter().fold(0f32, |m, v| m.max(*v));
        let ok = peak > 0.01 && before < 1e-3 && first.is_some_and(|f| (f as f64 / sr as f64 - 0.5).abs() < 0.02) && tail < peak * 0.1;
        if !ok {
            fails += 1;
        }
        println!(
            "{format} {}: {} piek {:.3}, begint op {:.4} s, voor de noot {:.5}, eind {:.5}, zwaarste buffer {:?}",
            p.name,
            if ok { "OK  " } else { "FOUT" },
            peak,
            first.map(|f| f as f64 / sr as f64).unwrap_or(-1.0),
            before,
            tail,
            worst
        );
    }
    std::process::exit(if fails > 0 { 1 } else { 0 });
}
