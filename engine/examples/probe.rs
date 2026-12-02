//! Proefrit zonder geluid: apparaten tonen, de motor starten met de klik uit,
//! een seconde laten lopen en kijken of de tijdbalk meeloopt.
//!
//! cargo run -p ohmydaw-engine --example probe

use ohmydaw_engine::{devices, Engine, EngineConfig};
use std::time::{Duration, Instant};

fn main() {
    for d in devices::list() {
        println!(
            "{:<40} {} in / {} uit, {:?} Hz, buffer {:?}-{:?}{}{}",
            d.name, d.input_channels, d.output_channels, d.sample_rates, d.buffer_min, d.buffer_max,
            if d.default_input { ", standaard in" } else { "" },
            if d.default_output { ", standaard uit" } else { "" },
        );
    }
    for buffer in [None, Some(64), Some(128)] {
        let e = Engine::start(EngineConfig { buffer_frames: buffer, ..Default::default() }).expect("start");
        e.set_click(false); // stil
        e.play();
        let t = Instant::now();
        std::thread::sleep(Duration::from_millis(1000));
        let s = e.status();
        let secs = t.elapsed().as_secs_f64();
        let rate = s.frame as f64 / secs;
        println!(
            "buffer {:?}: {} Hz, tijdbalk {:.0} monsters/s, uitgang {:?} ms, uitvallers {}",
            buffer, e.info().sample_rate, rate, s.output_latency_ms, s.dropouts
        );
        e.stop();
    }
    // Low Latency Mode: welke buffer de kaart echt aanneemt.
    let e = Engine::start(EngineConfig { low_latency: true, ..Default::default() }).expect("start");
    e.set_click(false);
    e.play();
    std::thread::sleep(Duration::from_millis(500));
    let s = e.status();
    println!(
        "low latency: gevraagd {:?}, callback {} frames, geweigerd {}, uitgang {:?} ms, uitvallers {}",
        e.info().buffer_frames, s.buffer_frames, e.info().low_latency_refused, s.output_latency_ms, s.dropouts
    );
    e.stop();
}
