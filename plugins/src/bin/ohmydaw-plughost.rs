//! Het hostproces als los programma, voor tests en voorbeelden zonder de app.
//! De app zelf start zichzelf met `--plughost` (zie `run_from_args`).

fn main() {
    std::process::exit(ohmydaw_plugins::run_from_args().unwrap_or(2));
}
