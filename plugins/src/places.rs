//! Waar het venster van een plug-in het laatst stond en hoe groot het was, per
//! plug-in-id, bewaard in een klein JSON-bestand van deze computer. Zo komt een
//! venster na een herstart van de host (crash, nieuwe motor, app opnieuw open) op
//! dezelfde plek terug. Plek in fysieke pixels (zoals winit hem geeft), maat in
//! punten (logisch), zodat hij op een ander scherm met een andere schaal klopt.
//!
//! Bestand: `OHMYDAW_PLUGWIN_FILE`, anders de map met instellingen van het systeem
//! (`~/Library/Application Support/OhMyDAW`, `$XDG_CONFIG_HOME/ohmydaw` of
//! `~/.config/ohmydaw`, `%APPDATA%\OhMyDAW`) met `plugin-windows.json`.

use std::collections::HashMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    /// Binnenmaat in punten; alleen gebruikt als de plug-in van maat mag veranderen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub w: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub h: Option<f64>,
}

/// Hoogstens zoveel plug-ins onthouden (de oudste gaan eruit).
const MAX: usize = 500;

pub fn file() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("OHMYDAW_PLUGWIN_FILE") {
        return Some(PathBuf::from(p));
    }
    #[cfg(unix)]
    let home = std::env::var_os("HOME").map(PathBuf::from);
    #[cfg(target_os = "macos")]
    let dir = home.map(|h| h.join("Library/Application Support/OhMyDAW"));
    #[cfg(target_os = "windows")]
    let dir = std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("OhMyDAW"));
    #[cfg(all(unix, not(target_os = "macos")))]
    let dir = std::env::var_os("XDG_CONFIG_HOME").map(|x| PathBuf::from(x).join("ohmydaw")).or_else(|| home.map(|h| h.join(".config/ohmydaw")));
    dir.map(|d| d.join("plugin-windows.json"))
}

#[derive(Default, Serialize, Deserialize)]
struct Stored {
    /// Op volgorde van gebruik, laatst gebruikt achteraan.
    places: Vec<(String, Place)>,
}

/// Alle bewaarde plekken (leeg als er geen bestand is of het niet te lezen is).
pub fn load() -> HashMap<String, Place> {
    let Some(f) = file() else { return HashMap::new() };
    let Ok(bytes) = std::fs::read(&f) else { return HashMap::new() };
    serde_json::from_slice::<Stored>(&bytes).map(|s| s.places.into_iter().collect()).unwrap_or_default()
}

/// Bewaren via een tijdelijk bestand en hernoemen: een crash halverwege laat het oude heel.
pub fn save(places: &HashMap<String, Place>, order: &[String]) {
    let Some(f) = file() else { return };
    if let Some(d) = f.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    let stored = Stored { places: ordered(places, order) };
    let Ok(bytes) = serde_json::to_vec(&stored) else { return };
    let tmp = f.with_extension(format!("json.{}", std::process::id()));
    if std::fs::write(&tmp, bytes).is_ok() && std::fs::rename(&tmp, &f).is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
}

/// De plekken in volgorde van gebruik (`order`: laatst gebruikt achteraan), hoogstens `MAX`.
fn ordered(places: &HashMap<String, Place>, order: &[String]) -> Vec<(String, Place)> {
    let mut out: Vec<(String, Place)> = vec![];
    let mut seen = std::collections::HashSet::new();
    // Eerst wat niet in `order` staat (ouder), dan `order`.
    let mut rest: Vec<&String> = places.keys().filter(|k| !order.contains(k)).collect();
    rest.sort();
    for k in rest.into_iter().chain(order.iter()) {
        if seen.insert(k.clone()) {
            if let Some(p) = places.get(k) {
                out.push((k.clone(), *p));
            }
        }
    }
    let skip = out.len().saturating_sub(MAX);
    out.drain(..skip);
    out
}

/// Ligt de linkerbovenhoek (met een randje van het venster) op een van deze schermen?
/// Schermen als (x, y, breedte, hoogte) in fysieke pixels. Zo niet, dan laat de host
/// het systeem een plek kiezen ("altijd binnen beeld").
pub fn on_screen(p: &Place, screens: &[(i32, i32, u32, u32)]) -> bool {
    // Minstens 40 px van de titelbalk moet te pakken zijn.
    let (x, y) = (p.x + 40, p.y + 10);
    screens.iter().any(|&(sx, sy, w, h)| x >= sx && y >= sy && x < sx + w as i32 && y < sy + h as i32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bewaren_en_terug() {
        let dir = std::env::temp_dir().join(format!("omd-places-{}", std::process::id()));
        let f = dir.join("p.json");
        std::env::set_var("OHMYDAW_PLUGWIN_FILE", &f);
        let mut m = HashMap::new();
        m.insert("a".to_string(), Place { x: 10, y: 20, w: Some(640.0), h: Some(400.5) });
        m.insert("b".to_string(), Place { x: -1200, y: 30, w: None, h: None });
        save(&m, &["b".into(), "a".into()]);
        assert_eq!(load(), m);
        let _ = std::fs::remove_dir_all(&dir);
        std::env::remove_var("OHMYDAW_PLUGWIN_FILE");
    }

    #[test]
    fn oudste_eruit() {
        let mut m = HashMap::new();
        let mut order = vec![];
        for i in 0..(MAX + 3) {
            m.insert(format!("p{i}"), Place::default());
            order.push(format!("p{i}"));
        }
        let o = ordered(&m, &order);
        assert_eq!(o.len(), MAX);
        assert_eq!(o[0].0, "p3");
        assert_eq!(o.last().unwrap().0, format!("p{}", MAX + 2));
    }

    #[test]
    fn binnen_beeld() {
        let screens = [(0, 0, 1920, 1080), (1920, 0, 2560, 1440)];
        assert!(on_screen(&Place { x: 100, y: 100, ..Default::default() }, &screens));
        assert!(on_screen(&Place { x: 3000, y: 1200, ..Default::default() }, &screens));
        // Op een tweede scherm dat er niet meer is.
        assert!(!on_screen(&Place { x: -1800, y: 100, ..Default::default() }, &screens));
        assert!(!on_screen(&Place { x: 100, y: 1075, ..Default::default() }, &screens));
    }
}
