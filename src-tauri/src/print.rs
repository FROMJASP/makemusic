//! Afdrukken (stap 8 van docs/notatie.md): het printvenster van het systeem voor dit venster. Op de Mac zit daar ook
//! "Bewaar als PDF" in. Wat er op papier komt bepaalt de pagina zelf (`@media print` in score.css, ScorePrint.tsx).

/// Opent het printvenster van het systeem voor het venster dat het vraagt.
#[tauri::command]
pub async fn print_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}
