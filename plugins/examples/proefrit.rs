//! Proefrit van de plug-in-host zonder app: zoekt plug-ins, laadt er een (of de
//! eerste effect-plug-in), stuurt een toon erdoor, haalt de toestand op, laat de
//! host crashen en kijkt of hij terugkomt.
//!
//! cargo build -p ohmydaw-plugins && cargo run -p ohmydaw-plugins --example proefrit [-- <naamdeel>]

use std::time::{Duration, Instant};

use ohmydaw_plugins::bridge::{scan, Bridge, LoadSpec};

fn main() {
    let exe = std::env::current_exe().unwrap().parent().unwrap().parent().unwrap().join("ohmydaw-plughost");
    let (list, failed) = scan(&exe, &[]);
    println!("{} plug-ins gevonden, {} mislukt", list.len(), failed.len());
    for p in &list {
        println!("  {} [{}] ({}) {}", p.name, p.format, p.vendor, p.features.join(","));
    }
    let want = std::env::args().nth(1);
    let p = list
        .iter()
        .filter(|p| std::env::var("FORMAT").map(|f| f == p.format).unwrap_or(true))
        .find(|p| match &want {
            Some(w) => p.name.to_lowercase().contains(&w.to_lowercase()),
            None => p.features.iter().any(|f| f == "audio-effect"),
        })
        .expect("geen plug-in om te proberen");
    let sr = 48000;
    let b = Bridge::start(&exe, sr, 512).unwrap();
    let t = Instant::now();
    let loaded = b.load(LoadSpec { format: p.format.clone(), path: p.path.clone(), id: p.id.clone(), state: None }).unwrap();
    println!("geladen: {} in {:?}, {} in, {} uit, vertraging {}", loaded.name, t.elapsed(), loaded.inputs, loaded.outputs, loaded.latency);
    let run = |b: &Bridge| {
        let mut worst = Duration::ZERO;
        let mut energy = 0.0f64;
        let mut missed = 0;
        for k in 0..400 {
            let mut l: Vec<f32> = (0..512).map(|i| ((k * 512 + i) as f32 * 440.0 * 2.0 * std::f32::consts::PI / sr as f32).sin() * 0.3).collect();
            let mut r = l.clone();
            let t = Instant::now();
            if b.process(loaded.slot, &mut l, &mut r, true, Duration::from_millis(50)).is_none() {
                missed += 1;
            }
            worst = worst.max(t.elapsed());
            energy += l.iter().map(|v| (*v as f64).powi(2)).sum::<f64>();
        }
        println!("  400 buffers: zwaarste {:?} (budget bij 512 is 10,7 ms), {} gemist, energie {:.1}", worst, missed, energy);
    };
    run(&b);
    // Het eigen venster: open, even laten staan (met geluid erdoor), schermafdruk, dicht.
    match b.open_editor(loaded.slot, &format!("Proefrit: {}", loaded.name)) {
        Ok(()) => {
            println!("venster open");
            std::thread::sleep(Duration::from_millis(std::env::var("HOLD_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(1500)));
            if let Some(shot) = std::env::var_os("SHOT") {
                let _ = std::process::Command::new("screencapture").args(["-x"]).arg(shot).status();
            }
            run(&b);
            b.close_editor(loaded.slot);
            println!("venster dicht");
        }
        Err(e) => println!("venster: {e}"),
    }
    let st = b.get_state(loaded.slot);
    println!("toestand: {} bytes base64", st.as_ref().map(|s| s.len()).unwrap_or(0));
    // Crash: de host hard doodmaken.
    let pid_kill = std::process::Command::new("pkill").args(["-9", "-f", "ohmydaw-plughost --plughost"]).status();
    println!("host doodgemaakt: {:?}", pid_kill.map(|s| s.success()));
    let t = Instant::now();
    let mut back = false;
    while t.elapsed() < Duration::from_secs(20) {
        let mut l = vec![0.1f32; 512];
        let mut r = l.clone();
        // Ondertussen gaat het geluid ongemoeid door.
        if b.process(loaded.slot, &mut l, &mut r, true, Duration::from_millis(20)).is_some() {
            back = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    println!("terug na crash: {} in {:?} ({:?})", back, t.elapsed(), b.take_events());
    run(&b);
}
