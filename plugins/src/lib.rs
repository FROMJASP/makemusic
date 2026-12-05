//! Plug-ins van anderen (CLAP; later VST3 en AU) voor OhMyDAW. Ze draaien in
//! een eigen proces (`host`), zodat een plug-in die crasht de app niet
//! meeneemt. De motor praat ermee via gedeeld geheugen (`shm`), een seintje
//! (`signal`) en JSON-regels (`proto`); `bridge` is de kant van de motor.
//! Zie docs/plugins.md.

pub mod ara;
pub mod bridge;
pub mod host;
pub mod places;
pub mod proto;
pub mod rack;
pub mod shm;
pub mod rt;
pub mod signal;
pub mod vst3host;
pub mod auhost;

/// Als dit proces als host of scanner gestart is: dat doen en de exitcode geven.
/// De app roept dit aan het begin van `main` aan.
pub fn run_from_args() -> Option<i32> {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("--plughost") if args.len() >= 4 => Some(host::run(std::path::Path::new(&args[2]), &args[3])),
        Some("--plugscan") => Some(host::run_scan(&args[2..])),
        _ => None,
    }
}
