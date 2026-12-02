// Geen extra consolevenster op Windows in de uitgebrachte versie.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // De app start zichzelf ook als plug-in-host (`--plughost`) en scanner (`--plugscan`):
    // plug-ins van anderen draaien zo in een eigen proces, zonder los programma.
    if let Some(code) = ohmydaw_engine::fx::host_from_args() {
        std::process::exit(code);
    }
    ohmydaw_desktop_lib::run()
}
