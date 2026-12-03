//! Proef voor de tijdslimiet van het zoeken naar plug-ins: met `OHMYDAW_PLUGSCAN_MS`
//! klein (bijvoorbeeld 30) haalt geen enkel bestand het, en dan moet het zoeken toch
//! klaar zijn, met alles bij "mislukt", in plaats van te blijven hangen.
//!   OHMYDAW_PLUGSCAN_MS=30 cargo run -p ohmydaw-engine --example scantime
fn main() {
    if let Some(code) = ohmydaw_engine::fx::host_from_args() {
        std::process::exit(code);
    }
    let t = std::time::Instant::now();
    let (found, failed) = ohmydaw_engine::fx::scan_plugins(&[]);
    let (done, total, _) = ohmydaw_engine::fx::scan_progress();
    println!("klaar in {:.1} s: {} gevonden, {} overgeslagen, voortgang {done}/{total}", t.elapsed().as_secs_f32(), found.len(), failed.len());
    for f in failed.iter().take(5) {
        println!("  overgeslagen: {f}");
    }
}
