//! Hoe goed het zoeken naar aanslagen is (docs/quantize.md): zelfgemaakte drums en plukken
//! met bekende plekken, verschillende ruis, dynamiek en samplerates.
//! `cargo run --release -p ohmydaw-engine --example transients`

use ohmydaw_engine::transients::{detect, testsig::*, Onset};
use std::time::Instant;

fn keep(found: &[Onset], min: f32) -> Vec<Onset> {
    found.iter().copied().filter(|o| o.strength >= min).collect()
}

fn main() {
    println!("{:<34} {:>8} {:>6} {:>9} {:>9}", "signaal", "gevonden", "extra", "gem. ms", "max ms");
    let mut total_s = 0.0;
    let mut total_t = 0.0;
    for &sr in &[48000u32, 44100] {
        for (name, noise, dynamics) in [("drums", 0.0005f32, false), ("drums, dynamiek -20 dB", 0.0005, true), ("drums, ruis -40 dB", 0.01, false), ("drums, dynamiek + ruis -46 dB", 0.005, true)] {
            let (mut hit, mut n, mut extra, mut sum, mut max) = (0, 0, 0, 0.0, 0f64);
            for seed in 1..=10u64 {
                let (x, truth) = drums(sr, 10.0, seed, noise, dynamics);
                let t = Instant::now();
                let f = keep(&detect(&x, sr), 0.2);
                total_t += t.elapsed().as_secs_f64();
                total_s += 10.0;
                let (h, e, m, mx) = score(&f, &truth, sr, 10.0);
                hit += h;
                n += truth.len();
                extra += e;
                sum += m * h as f64;
                max = max.max(mx);
            }
            println!("{:<34} {:>8} {:>6} {:>9.3} {:>9.3}", format!("{name} ({} kHz)", sr as f64 / 1000.0), format!("{hit}/{n}"), extra, sum / hit.max(1) as f64, max);
        }
        let (mut hit, mut n, mut extra, mut sum, mut max) = (0, 0, 0, 0.0, 0f64);
        for seed in 1..=10u64 {
            let (x, truth) = plucks(sr, 10.0, seed);
            let t = Instant::now();
            let f = keep(&detect(&x, sr), 0.2);
            total_t += t.elapsed().as_secs_f64();
            total_s += 10.0;
            let (h, e, m, mx) = score(&f, &truth, sr, 10.0);
            hit += h;
            n += truth.len();
            extra += e;
            sum += m * h as f64;
            max = max.max(mx);
        }
        println!("{:<34} {:>8} {:>6} {:>9.3} {:>9.3}", format!("plukken legato ({} kHz)", sr as f64 / 1000.0), format!("{hit}/{n}"), extra, sum / hit.max(1) as f64, max);
    }
    println!("\nsnelheid: {:.0} x realtime (mono, één kern)", total_s / total_t);
}
