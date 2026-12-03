//! Wat kost het om een groot project op te slaan? (3-12-2026, opslaan met alleen de wijziging)
//! `cargo run --release -p ohmydaw-project --example writebench -- <project.json>`
//! Meet de onderdelen van `project::write`: de json nagaan, atomisch schrijven (met
//! fsync), de versiecontrole, en het geheel.
use std::path::PathBuf;
use std::time::Instant;

fn time(name: &str, n: u32, mut f: impl FnMut()) {
    f();
    let t = Instant::now();
    for _ in 0..n {
        f();
    }
    println!("{name:<28} {:>8.2} ms", t.elapsed().as_secs_f64() * 1000.0 / n as f64);
}

fn main() {
    let src = std::env::args().nth(1).expect("pad naar een json");
    let json = std::fs::read_to_string(&src).unwrap();
    println!("project: {} KB", json.len() / 1024);
    let dir = std::env::temp_dir().join(format!("ohmydaw-writebench-{}", std::process::id()));
    let made = ohmydaw_project::create(&dir, "Bench", "{\"format\":1}").unwrap();
    let file: PathBuf = made.file.into();
    time("json nagaan (Value)", 20, || {
        let _ = serde_json::from_str::<serde_json::Value>(&json).unwrap();
    });
    time("json nagaan (check_json)", 20, || ohmydaw_project::check_json(&json).unwrap());
    time("atomisch schrijven", 20, || ohmydaw_project::atomic_write(&file, json.as_bytes()).unwrap());
    time("versie (backup)", 20, || ohmydaw_project::backup(&file, "2026-12-03 1200", std::time::SystemTime::now()).unwrap());
    time("project::write (geheel)", 20, || ohmydaw_project::write(&file, &json, "2026-12-03 1200").unwrap());
    let _ = std::fs::remove_dir_all(&dir);
}
