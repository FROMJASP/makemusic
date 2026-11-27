// Geen extra consolevenster op Windows in de uitgebrachte versie.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    makemusic_desktop_lib::run()
}
