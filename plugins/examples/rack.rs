//! Proefrit van het gekoppelde rack (docs/rack.md) en meting van wat open vensters kosten.
//! Laadt een paar effect-plug-ins in één host, meet de rekentijd van de host zonder vensters,
//! met elk venster los, en met het hele rack open (naast elkaar, dan onder elkaar).
//!
//! cargo build -p ohmydaw-plugins && cargo run -p ohmydaw-plugins --example rack [-- <naamdeel> ...]
//! WINLIST=<programma> drukt de vensters af (plek en maat), HOLD_MS de meettijd (standaard 5000).

use std::time::Duration;

use ohmydaw_plugins::bridge::{scan, Bridge, LoadSpec};

/// Rekentijd (user + sys, in seconden) van alle hostprocessen samen.
fn host_cpu() -> f64 {
    let out = std::process::Command::new("sh").args(["-c", "ps -A -o time=,command= | grep 'plughost --plughost' | grep -v grep"]).output().unwrap();
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|l| l.split_whitespace().next())
        .map(|t| {
            // [[dd-]hh:]mm:ss.cc
            let parts: Vec<f64> = t.replace('-', ":").split(':').filter_map(|x| x.parse().ok()).collect();
            parts.iter().fold(0.0, |acc, v| acc * 60.0 + v)
        })
        .sum()
}

fn main() {
    let exe = std::env::current_exe().unwrap().parent().unwrap().parent().unwrap().join("ohmydaw-plughost");
    let (list, _) = scan(&exe, &[]);
    let want: Vec<String> = std::env::args().skip(1).map(|s| s.to_lowercase()).collect();
    let mut pick: Vec<_> = list
        .iter()
        .filter(|p| p.features.iter().any(|f| f == "audio-effect"))
        .filter(|p| if want.is_empty() { p.name.contains("Surge") || p.vendor == "Apple" } else { want.iter().any(|w| p.name.to_lowercase().contains(w)) })
        .collect();
    // Eerst Surge in elk formaat, dan een paar van Apple.
    pick.sort_by_key(|p| (!p.name.contains("Surge"), p.format.clone()));
    pick.truncate(5);
    let b = Bridge::start(&exe, 48000, 512).unwrap();
    let mut slots = vec![];
    for p in &pick {
        match b.load(LoadSpec { format: p.format.clone(), path: p.path.clone(), id: p.id.clone(), state: None, ara: None }) {
            Ok(l) => {
                println!("geladen: {} [{}]", l.name, p.format);
                slots.push((l.slot, format!("{} [{}]", p.name, p.format)));
            }
            Err(e) => println!("niet geladen: {} [{}]: {e}", p.name, p.format),
        }
    }
    let ms: u64 = std::env::var("HOLD_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(5000);
    let measure = |what: &str| {
        std::thread::sleep(Duration::from_millis(800));
        let a = host_cpu();
        std::thread::sleep(Duration::from_millis(ms));
        let c = host_cpu();
        println!("{what}: host {:.1}% van één kern", (c - a) / (ms as f64 / 1000.0) * 100.0);
    };
    let wins = || {
        if let Some(w) = std::env::var_os("WINLIST") {
            let _ = std::process::Command::new(w).status();
        }
    };
    measure("geen vensters");
    for (slot, name) in &slots {
        if b.open_editor(*slot, name).is_ok() {
            measure(&format!("alleen {name}"));
            b.close_editor(*slot);
        }
    }
    b.rack(&slots, false).unwrap();
    measure(&format!("rack naast elkaar ({} vensters)", slots.len()));
    wins();
    b.rack(&slots, true).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    println!("onder elkaar:");
    wins();
    b.rack(&[], false).unwrap();
    for (slot, _) in &slots {
        b.close_editor(*slot);
    }
    measure("weer dicht");
}
