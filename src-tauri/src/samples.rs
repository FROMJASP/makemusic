//! Samplemappen voor de browser (vanaf 0.69.0). In het venster van de Mac-app
//! bestaat de File System Access API niet, dus een map uit een gewoon venster gold
//! alleen tot je de app sloot. Hier kiest de app de map zelf (een venster in Rust),
//! onthoudt hem in `sample-roots.json` en leest alleen binnen gekozen mappen,
//! net als bij de projectmappen (`projects.rs`): de pagina verzint nooit een pad.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use ohmydaw_project::Roots;
use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// Geluid dat de browser toont; de rest van een map laat hij weg.
const AUDIO: &[&str] = &["wav", "wave", "aif", "aiff", "mp3", "flac", "ogg", "oga", "opus", "m4a", "aac", "caf", "mid", "midi"];
/// Groter dan dit leest de browser niet in één keer (voorluisteren en importeren gaan via het geheugen van het venster).
const MAX_READ: u64 = 2 << 30;

pub struct Samples {
    roots: Mutex<Roots>,
    file: PathBuf,
}

#[derive(Serialize)]
pub struct Entry {
    name: String,
    dir: bool,
}

impl Samples {
    pub fn new(app: &AppHandle) -> Result<Samples, String> {
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        let file = data.join("sample-roots.json");
        Ok(Samples { roots: Mutex::new(Roots::load(&file)), file })
    }

    fn check(&self, path: &Path) -> Result<(), String> {
        let ok = self.roots.lock().map_err(|_| "locked")?.allows(path);
        if ok { Ok(()) } else { Err("you didn't choose that folder".into()) }
    }

    fn save(&self, r: &Roots) -> Result<(), String> {
        r.save(&self.file).map_err(|e| e.to_string())
    }
}

/// De gekozen mappen, in de volgorde waarin ze erbij kwamen.
#[tauri::command(async)]
pub fn samples_roots(s: State<Samples>) -> Result<Vec<String>, String> {
    Ok(s.roots.lock().map_err(|_| "locked")?.roots.iter().map(|p| p.to_string_lossy().into_owned()).collect())
}

/// Een map kiezen in een venster van het systeem. Null als je annuleert.
#[tauri::command]
pub async fn samples_pick(app: AppHandle, s: State<'_, Samples>, title: String) -> Result<Option<String>, String> {
    let dir = app.dialog().file().set_title(title).blocking_pick_folder().and_then(|f| f.into_path().ok());
    let Some(dir) = dir else { return Ok(None) };
    let mut r = s.roots.lock().map_err(|_| "locked")?;
    r.add(&dir);
    s.save(&r)?;
    let real = dir.canonicalize().unwrap_or(dir);
    Ok(Some(real.to_string_lossy().into_owned()))
}

/// Een map uit de lijst halen (de map zelf blijft staan).
#[tauri::command(async)]
pub fn samples_forget(s: State<Samples>, path: String) -> Result<(), String> {
    let mut r = s.roots.lock().map_err(|_| "locked")?;
    let p = PathBuf::from(path);
    r.roots.retain(|x| x != &p);
    s.save(&r)
}

/// "Show in Finder" / "Show in Explorer" voor een gekozen map.
#[tauri::command(async)]
pub fn samples_reveal(app: AppHandle, s: State<Samples>, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let p = PathBuf::from(path);
    s.check(&p)?;
    app.opener().reveal_item_in_dir(&p).map_err(|e| e.to_string())
}

/// Wat er in een map staat: mappen en geluidsbestanden, zonder verborgen bestanden.
#[tauri::command(async)]
pub fn samples_list(s: State<Samples>, dir: String) -> Result<Vec<Entry>, String> {
    let d = PathBuf::from(dir);
    s.check(&d)?;
    let mut out = Vec::new();
    for e in std::fs::read_dir(&d).map_err(|e| e.to_string())?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        // Volgt symlinks, zoals Finder doet.
        let Ok(meta) = std::fs::metadata(e.path()) else { continue };
        if meta.is_dir() {
            out.push(Entry { name, dir: true });
        } else if Path::new(&name).extension().and_then(|x| x.to_str()).is_some_and(|x| AUDIO.contains(&x.to_ascii_lowercase().as_str())) {
            out.push(Entry { name, dir: false });
        }
    }
    Ok(out)
}

/// Een bestand als ruwe bytes, om voor te luisteren of in een project te zetten.
#[tauri::command(async)]
pub fn samples_read(s: State<Samples>, path: String) -> Result<Response, String> {
    let p = PathBuf::from(path);
    s.check(&p)?;
    let len = std::fs::metadata(&p).map_err(|e| e.to_string())?.len();
    if len > MAX_READ {
        return Err("file too large".into());
    }
    Ok(Response::new(std::fs::read(&p).map_err(|e| e.to_string())?))
}
