//! Hoe zwaar zijn de ingebouwde effecten? Rekent tien seconden stereo door elk
//! effect (de galm op zijn grootst) in buffers van 128 en zegt hoeveel procent
//! van de beschikbare tijd dat kost.
//!
//! cargo run --release -p ohmydaw-engine --example fxbench

use std::collections::HashMap;
use std::time::Instant;

use ohmydaw_engine::fx::{run_chain, FxBuilder, FxSpec, FxUnit};

fn main() {
    let sr = 48000u32;
    let secs = 10usize;
    let n = sr as usize * secs;
    let x: Vec<f32> = (0..n).map(|i| ((i * 7919 % 1009) as f32 / 1009.0 - 0.5) * 0.5).collect();
    let cases: &[(&str, &[(&str, f64)])] = &[
        ("eq", &[("low", 3.0), ("high", -2.0)]),
        ("comp", &[]),
        ("limiter", &[]),
        ("delay", &[("feedback", 60.0)]),
        ("reverb", &[("size", 2.2)]),
        ("reverb", &[("size", 6.0)]),
    ];
    for (kind, params) in cases {
        let spec = FxSpec {
            id: "x".into(),
            kind: kind.to_string(),
            bypass: false,
            params: params.iter().map(|(k, v)| (k.to_string(), *v)).collect(),
            auto: HashMap::new(),
            plugin: None,
            key: None,
        profile: None,
        };
        let mut b = FxBuilder::new(sr);
        let mut pass = b.pass();
        let plans = pass.chain(&[spec]);
        let mut rack: Vec<Option<Box<FxUnit>>> = (0..4).map(|_| None).collect();
        for (s, u) in pass.finish() {
            rack[s] = u;
        }
        let (mut l, mut r) = (x.clone(), x.clone());
        let t = Instant::now();
        let mut worst = 0f64;
        for f in (0..n).step_by(128) {
            let e = (f + 128).min(n);
            let b0 = Instant::now();
            run_chain(&plans, &mut rack, f as u64, &mut l[f..e], &mut r[f..e], true, None);
            worst = worst.max(b0.elapsed().as_secs_f64());
        }
        let used = t.elapsed().as_secs_f64() / secs as f64 * 100.0;
        let size = params.iter().find(|(k, _)| *k == "size").map(|(_, v)| format!(" {v} s")).unwrap_or_default();
        println!("{kind}{size}: {used:.2}% van één kern, zwaarste buffer {:.0}% van 128 monsters", worst / (128.0 / sr as f64) * 100.0);
    }
}
