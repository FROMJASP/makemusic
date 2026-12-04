//! Projecten als map op schijf (docs/projectmappen.md, stap 1). Het rekenwerk
//! staat in de crate `ohmydaw-project`; hier alleen de commando's voor het scherm.
//!
//! Het scherm kwam tot en met 0.31 van ohmydaw.com en kan dat bij `pnpm desktop`
//! nog steeds (van de dev-server). Een pagina mag daarom nooit zelf een pad
//! verzinnen: het mag alleen in de standaardmap en in mappen die de gebruiker
//! zelf in een venster koos. Die vensters opent de app (hier, in Rust), niet de
//! pagina, en de lijst gekozen mappen staat in de app (`project-roots.json`).

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use ohmydaw_project::{self as project, Created, LockState, Roots};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

pub struct Projects {
    roots: Mutex<Roots>,
    roots_file: PathBuf,
    default_dir: PathBuf,
    /// Vaste id van deze installatie, voor het slot.
    me: String,
    computer: String,
}

impl Projects {
    pub fn new(app: &AppHandle) -> Result<Projects, String> {
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        let roots_file = data.join("project-roots.json");
        let mut roots = Roots::load(&roots_file);
        let default_dir = default_dir(app)?;
        let _ = std::fs::create_dir_all(&default_dir);
        roots.add(&default_dir);
        let _ = roots.save(&roots_file);
        Ok(Projects { roots: Mutex::new(roots), roots_file, default_dir, me: install_id(&data), computer: computer_name() })
    }

    fn check(&self, path: &Path) -> Result<(), String> {
        let ok = self.roots.lock().map_err(|_| "op slot")?.allows(path);
        if ok { Ok(()) } else { Err("you didn't choose that folder".into()) }
    }

    fn add(&self, dir: &Path) -> Result<(), String> {
        let mut r = self.roots.lock().map_err(|_| "op slot")?;
        r.add(dir);
        r.save(&self.roots_file)
    }
}

/// Muziek/OhMyDAW op de Mac (zoals Logic), Documenten\OhMyDAW op Windows en Linux
/// (zoals Pro Tools). Zie de open vraag in docs/projectmappen.md.
fn default_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let p = app.path();
    let base = if cfg!(target_os = "macos") { p.audio_dir() } else { p.document_dir() };
    Ok(base.or_else(|_| p.home_dir()).map_err(|e| e.to_string())?.join("OhMyDAW"))
}

fn install_id(data: &Path) -> String {
    let file = data.join("install-id");
    if let Ok(s) = std::fs::read_to_string(&file) {
        let s = s.trim().to_string();
        if !s.is_empty() {
            return s;
        }
    }
    let nanos = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let id = format!("{:x}-{:x}", nanos, std::process::id());
    let _ = std::fs::write(&file, &id);
    id
}

/// De naam van de computer zoals de gebruiker hem kent.
fn computer_name() -> String {
    #[cfg(target_os = "macos")]
    if let Ok(o) = std::process::Command::new("scutil").args(["--get", "ComputerName"]).output() {
        let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
        if !s.is_empty() {
            return s;
        }
    }
    if let Ok(s) = std::env::var("COMPUTERNAME") {
        return s;
    }
    std::fs::read_to_string("/etc/hostname").map(|s| s.trim().to_string()).ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "another computer".into())
}

fn path_of(f: tauri_plugin_dialog::FilePath) -> Option<PathBuf> {
    f.into_path().ok()
}

#[tauri::command(async)]
pub fn project_default_dir(p: State<Projects>) -> String {
    p.default_dir.to_string_lossy().into_owned()
}

/// Een map kiezen (waar een nieuw project komt). Die map mag daarna.
#[tauri::command]
pub async fn project_pick_folder(app: AppHandle, p: State<'_, Projects>, title: String) -> Result<Option<String>, String> {
    let dir = app.dialog().file().set_title(title).set_directory(&p.default_dir).set_can_create_directories(true).blocking_pick_folder().and_then(path_of);
    let Some(dir) = dir else { return Ok(None) };
    p.add(&dir)?;
    Ok(Some(dir.to_string_lossy().into_owned()))
}

/// Een project openen. De map van het project mag daarna.
#[tauri::command]
pub async fn project_pick_file(app: AppHandle, p: State<'_, Projects>, title: String) -> Result<Option<String>, String> {
    let file = app
        .dialog()
        .file()
        .set_title(title)
        .set_directory(&p.default_dir)
        .add_filter("OhMyDAW project", &[project::EXT])
        .blocking_pick_file()
        .and_then(path_of);
    let Some(file) = file else { return Ok(None) };
    if file.extension().is_none_or(|x| x != project::EXT) {
        return Err("not a project file".into());
    }
    p.add(file.parent().ok_or("no folder")?)?;
    Ok(Some(file.to_string_lossy().into_owned()))
}

#[tauri::command(async)]
pub fn project_create(p: State<Projects>, parent: String, name: String, json: String) -> Result<Created, String> {
    let parent = PathBuf::from(parent);
    p.check(&parent)?;
    project::create(&parent, &name, &json)
}

#[tauri::command(async)]
pub fn project_read(p: State<Projects>, file: String) -> Result<String, String> {
    let f = PathBuf::from(file);
    p.check(&f)?;
    project::read(&f)
}

#[tauri::command(async)]
pub fn project_write(p: State<Projects>, file: String, json: String, stamp: String) -> Result<(), String> {
    let f = PathBuf::from(file);
    p.check(&f)?;
    project::write(&f, &json, &stamp)
}

/// De eerdere versies van een project (docs/versions.md), nieuwste eerst.
#[tauri::command(async)]
pub fn project_versions(p: State<Projects>, file: String) -> Result<Vec<project::Version>, String> {
    let f = PathBuf::from(file);
    p.check(&f)?;
    project::versions(&f)
}

/// Een eerdere versie lezen (de json); `name` uit `project_versions`.
#[tauri::command(async)]
pub fn project_version_read(p: State<Projects>, file: String, name: String) -> Result<String, String> {
    let f = PathBuf::from(file);
    p.check(&f)?;
    project::read_version(&f, &name)
}

/// Meteen een versie van wat er nu staat, vlak voor een oude teruggezet wordt.
#[tauri::command(async)]
pub fn project_backup_now(p: State<Projects>, file: String, stamp: String) -> Result<(), String> {
    let f = PathBuf::from(file);
    p.check(&f)?;
    project::backup_now(&f, &stamp)
}

/// Video-export (docs/videoexport.md): de mix als ruwe wav-bytes, project, video en naam in headers (`x-dir`,
/// `x-video`, `x-name`). Schrijft `Bounces/<naam>.mov` met het beeld ongewijzigd; geeft het pad binnen het project.
#[tauri::command(async)]
pub fn project_video_export(p: State<Projects>, request: Request) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("verwacht ruwe bytes".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(|s| percent_decode(s));
    let dir = PathBuf::from(h("x-dir").ok_or("x-dir ontbreekt")?);
    p.check(&dir)?;
    project::video_export(&dir, &h("x-video").ok_or("x-video ontbreekt")?, &h("x-name").unwrap_or_default(), bytes)
}

/// Het project opslaan als ruwe bytes (vanaf 0.45.0): pad en tijd in headers (`x-file`,
/// `x-stamp`). Scheelt bij een groot project het inpakken van de json als string in json
/// (aanhalingstekens escapen en weer terug). Zelfde atomische regel als `project_write`.
#[tauri::command(async)]
pub fn project_write_raw(p: State<Projects>, request: Request) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("verwacht ruwe bytes".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(|s| percent_decode(s));
    let f = PathBuf::from(h("x-file").ok_or("x-file ontbreekt")?);
    p.check(&f)?;
    let json = std::str::from_utf8(bytes).map_err(|_| "geen utf-8".to_string())?;
    project::write(&f, json, &h("x-stamp").unwrap_or_default())
}

/// Geluid in het project. Ruwe bytes; map, submap, naam en extensie in headers
/// (`x-dir`, `x-sub`, `x-name`, `x-ext`). Geeft het pad binnen het project terug.
#[tauri::command(async)]
pub fn project_audio_write(p: State<Projects>, request: Request) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("verwacht ruwe bytes".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(|s| percent_decode(s));
    let dir = PathBuf::from(h("x-dir").ok_or("x-dir ontbreekt")?);
    p.check(&dir)?;
    project::audio_write(&dir, &h("x-sub").unwrap_or_else(|| project::AUDIO.into()), &h("x-name").unwrap_or_default(), &h("x-ext").unwrap_or_else(|| "wav".into()), bytes)
}

/// Een map kiezen voor een export (systeemvenster). Die map mag daarna.
#[tauri::command]
pub async fn export_pick_folder(app: AppHandle, p: State<'_, Projects>, title: String, from: Option<String>) -> Result<Option<String>, String> {
    let start = from.map(PathBuf::from).filter(|d| d.is_dir()).unwrap_or_else(|| p.default_dir.clone());
    let dir = app.dialog().file().set_title(title).set_directory(start).set_can_create_directories(true).blocking_pick_folder().and_then(path_of);
    let Some(dir) = dir else { return Ok(None) };
    p.add(&dir)?;
    Ok(Some(dir.to_string_lossy().into_owned()))
}

/// Venster: een `.dawproject` kiezen en lezen, voor importeren (docs/dawproject.md, vanaf 0.73.0).
/// Antwoord: lengte van de naam (u32, little endian), de naam in utf-8, dan het bestand. Leeg bij annuleren.
#[tauri::command]
pub async fn dawproject_open(app: AppHandle, p: State<'_, Projects>, title: String) -> Result<Response, String> {
    let file = app.dialog().file().set_title(title).set_directory(&p.default_dir).add_filter("DAWproject", &["dawproject"]).blocking_pick_file().and_then(path_of);
    let Some(file) = file else { return Ok(Response::new(Vec::new())) };
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    let name = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let mut out = Vec::with_capacity(4 + name.len() + bytes.len());
    out.extend((name.len() as u32).to_le_bytes());
    out.extend(name.as_bytes());
    out.extend(bytes);
    Ok(Response::new(out))
}

/// Een exportbestand (ruwe bytes) in een gekozen map; headers x-dir, x-sub, x-name, x-ext.
#[tauri::command(async)]
pub fn export_write(p: State<Projects>, request: Request) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("verwacht ruwe bytes".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(|s| percent_decode(s));
    let dir = PathBuf::from(h("x-dir").ok_or("x-dir ontbreekt")?);
    p.check(&dir)?;
    let sub = h("x-sub");
    let to = project::export_write(&dir, sub.as_deref(), &h("x-name").unwrap_or_default(), &h("x-ext").unwrap_or_else(|| "wav".into()), bytes)?;
    Ok(to.to_string_lossy().into_owned())
}

/// Headers zijn ASCII: het scherm codeert namen met encodeURIComponent.
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command(async)]
pub fn project_audio_read(p: State<Projects>, dir: String, rel: String) -> Result<Response, String> {
    let d = PathBuf::from(dir);
    p.check(&d)?;
    Ok(Response::new(project::audio_read(&d, &rel)?))
}

/// Ongebruikt geluid echt weggooien; geeft de vrijgekomen bytes terug.
#[tauri::command(async)]
pub fn project_audio_delete(p: State<Projects>, dir: String, rels: Vec<String>) -> Result<u64, String> {
    let d = PathBuf::from(dir);
    p.check(&d)?;
    project::audio_delete(&d, &rels)
}

#[tauri::command(async)]
pub fn project_missing(p: State<Projects>, dir: String, rels: Vec<String>) -> Result<Vec<String>, String> {
    let d = PathBuf::from(dir);
    p.check(&d)?;
    Ok(project::missing(&d, &rels))
}

/// Welke recente projecten er nog zijn. Paden buiten de gekozen mappen: nee.
#[tauri::command(async)]
pub fn project_exists(p: State<Projects>, files: Vec<String>) -> Vec<bool> {
    files.iter().map(|f| PathBuf::from(f)).map(|f| p.check(&f).is_ok() && f.is_file()).collect()
}

#[tauri::command(async)]
pub fn project_lock_state(p: State<Projects>, dir: String) -> Result<LockState, String> {
    let d = PathBuf::from(dir);
    p.check(&d)?;
    Ok(project::lock_state(&d, &p.me, SystemTime::now()))
}

/// Het slot zetten of verversen (elke minuut zolang het project open is).
#[tauri::command(async)]
pub fn project_lock(p: State<Projects>, dir: String) -> Result<(), String> {
    let d = PathBuf::from(dir);
    p.check(&d)?;
    project::lock_take(&d, &p.me, &p.computer, SystemTime::now())
}

#[tauri::command(async)]
pub fn project_unlock(p: State<Projects>, dir: String) -> Result<(), String> {
    let d = PathBuf::from(dir);
    p.check(&d)?;
    project::lock_release(&d, &p.me)
}

/// "Show in Finder" / "Show in Explorer".
#[tauri::command(async)]
pub fn project_reveal(app: AppHandle, p: State<Projects>, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let f = PathBuf::from(path);
    p.check(&f)?;
    app.opener().reveal_item_in_dir(&f).map_err(|e| e.to_string())
}

pub fn check_dir(p: &State<Projects>, dir: &Path) -> Result<(), String> {
    p.check(dir)
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn namen_uit_headers() {
        assert_eq!(percent_decode("Guitar%20-%20Take%201"), "Guitar - Take 1");
        assert_eq!(percent_decode("Liedje%20%C3%A9"), "Liedje é");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
    }
}

/// Een projectbestand dat het systeem aan de app geeft (dubbelklik in Finder of
/// Verkenner, of erop slepen). De map wordt een gekozen map, en het hoofdvenster
/// gaat naar `/studio/file?path=`. De pagina kiest het pad dus nog steeds niet zelf.
pub fn open_from_system(app: &AppHandle, file: &Path) {
    if file.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("ohmydaw")) != Some(true) || !file.is_file() {
        return;
    }
    if let (Some(p), Some(dir)) = (app.try_state::<Projects>(), file.parent()) {
        let _ = p.add(dir);
    }
    let Some(w) = app.get_webview_window("main") else { return };
    let Ok(mut url) = w.url() else { return };
    url.set_path("/studio/file");
    url.query_pairs_mut().clear().append_pair("path", &file.to_string_lossy());
    url.set_fragment(None);
    let _ = w.navigate(url);
    let _ = w.unminimize();
    let _ = w.set_focus();
}

/// Projectbestanden in de argumenten van het programma (Windows en Linux).
pub fn open_from_args(app: &AppHandle, args: &[String]) {
    for a in args.iter().skip(1) {
        let path = Path::new(a);
        if path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("ohmydaw")) == Some(true) {
            open_from_system(app, path);
            break;
        }
    }
}
