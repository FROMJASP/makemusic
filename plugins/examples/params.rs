//! Automation van plug-ins van anderen (docs/automation-modes.md), zonder app: laadt elke plug-in die op de naam past
//! (in elk formaat), leest zijn parameters, zet er een via automation op een vaste waarde, rekent een paar buffers
//! en vraagt de waarde terug. Daarna dezelfde parameter, maar "vastgehouden" mag niet: dat kan alleen een venster.
//!
//! cargo build -p ohmydaw-plugins && cargo run -p ohmydaw-plugins --example params [-- <naamdeel>]

use std::time::Duration;

use ohmydaw_plugins::bridge::{scan, Bridge, LoadSpec};

fn main() {
    let exe = std::env::current_exe().unwrap().parent().unwrap().parent().unwrap().join("ohmydaw-plughost");
    let want = std::env::args().nth(1).unwrap_or_else(|| "surge".into()).to_lowercase();
    let (list, _) = scan(&exe, &[]);
    let picks: Vec<_> = list.iter().filter(|p| p.name.to_lowercase().contains(&want)).collect();
    assert!(!picks.is_empty(), "geen plug-in met {want}");
    let mut fails = 0;
    for p in picks {
        let b = Bridge::start(&exe, 48000, 512).unwrap();
        let loaded = match b.load(LoadSpec { format: p.format.clone(), path: p.path.clone(), id: p.id.clone(), state: None, ara: None }) {
            Ok(l) => l,
            Err(e) => {
                println!("{} [{}]: laadt niet: {e}", p.name, p.format);
                continue;
            }
        };
        let params = b.params(loaded.slot).unwrap_or_default();
        println!("{} [{}]: {} parameters", p.name, p.format, params.len());
        for x in params.iter().take(4) {
            println!("    {:>10} {:<40} def {:.3} nu {:.3} stappen {}", x.id, x.name, x.def, x.value, x.steps);
        }
        // Een traploze parameter op 0,25 zetten (of 0,75 als hij daar al staat).
        let Some(target) = params.iter().find(|x| x.steps == 0) else {
            println!("    geen traploze parameter");
            continue;
        };
        let goal: f32 = if (target.value - 0.25).abs() < 0.05 { 0.75 } else { 0.25 };
        for _ in 0..8 {
            b.set_params(loaded.slot, &[(target.id, goal)]);
            let mut l = vec![0.0f32; 512];
            let mut r = vec![0.0f32; 512];
            b.process(loaded.slot, &mut l, &mut r, true, Duration::from_millis(200));
        }
        // VST3 en AU: de hoofdthread van de host geeft het aan de controller; even laten tikken.
        std::thread::sleep(Duration::from_millis(std::env::var("WAIT_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(300)));
        let after = b.params(loaded.slot).unwrap_or_default();
        let got = after.iter().find(|x| x.id == target.id).map(|x| x.value).unwrap_or(f64::NAN);
        let ok = (got - goal as f64).abs() < 0.02;
        if !ok {
            fails += 1;
        }
        println!("    {} \"{}\": {:.3} -> automation {:.3} -> nu {:.3} {}", target.id, target.name, target.value, goal, got, if ok { "OK" } else { "FOUT" });
        // Zonder automation blijft hij staan (het vak is leeg na één keer).
        let mut l = vec![0.0f32; 512];
        let mut r = vec![0.0f32; 512];
        b.process(loaded.slot, &mut l, &mut r, true, Duration::from_millis(200));
        // Wat de host meldde (geen venster open: niets verwacht).
        let t = b.take_touches();
        println!("    meldingen zonder venster: {}", t.len());
    }
    if fails > 0 {
        println!("{fails} FOUT");
        std::process::exit(1);
    }
    println!("alles goed");
}
