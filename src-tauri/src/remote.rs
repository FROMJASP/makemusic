//! Remote in de app (docs/remote.md): de server van `ohmydaw-remote` aan en uit, de
//! bestanden van de telefoonpagina uit de app zelf, en de brug naar de studio
//! (events `remote://msg` en `remote://devices`, commando's `remote_*`).
//! Alleen als Remote aan staat is er een open poort.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use ohmydaw_remote::{Config, DeviceInfo, Files, Host, Pairing, Server, DEFAULT_PORT};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize, Deserialize, Default)]
struct Settings {
    enabled: bool,
    #[serde(default)]
    port: u16,
}

pub struct Remote {
    server: Mutex<Option<Server>>,
    error: Mutex<Option<String>>,
}

impl Remote {
    pub fn new() -> Self {
        Remote { server: Mutex::new(None), error: Mutex::new(None) }
    }
}

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn settings(app: &AppHandle) -> Settings {
    dir(app).ok().and_then(|d| std::fs::read(d.join("remote.json")).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn save_settings(app: &AppHandle, s: &Settings) {
    if let Ok(d) = dir(app) {
        let _ = std::fs::write(d.join("remote.json"), serde_json::to_vec(s).unwrap_or_default());
    }
}

struct AppFiles(AppHandle);
impl Files for AppFiles {
    fn get(&self, path: &str) -> Option<(Vec<u8>, String)> {
        let a = self.0.asset_resolver().get(path.to_string())?;
        Some((a.bytes().to_vec(), a.mime_type().to_string()))
    }
}

struct AppHost(AppHandle);
impl Host for AppHost {
    fn message(&self, from: &str, msg: serde_json::Value) {
        let _ = self.0.emit_to("main", "remote://msg", serde_json::json!({ "from": from, "msg": msg }));
    }
    fn devices_changed(&self) {
        let _ = self.0.emit("remote://devices", ());
    }
}

fn start(app: &AppHandle, r: &Remote) -> Result<(), String> {
    let mut slot = r.server.lock().unwrap();
    if slot.is_some() {
        return Ok(());
    }
    let mut s = settings(app);
    let cfg = Config { port: if s.port == 0 { DEFAULT_PORT } else { s.port }, store: dir(app)?.join("remote-devices.json"), host_key: None };
    match Server::start(cfg, Arc::new(AppFiles(app.clone())), Arc::new(AppHost(app.clone()))) {
        Ok(srv) => {
            // Een andere poort gekregen: die onthouden, dan blijft de QR-code op de telefoon geldig.
            if s.port != srv.port() {
                s.port = srv.port();
                save_settings(app, &s);
            }
            *slot = Some(srv);
            *r.error.lock().unwrap() = None;
            Ok(())
        }
        Err(e) => {
            *r.error.lock().unwrap() = Some(e.to_string());
            Err(e.to_string())
        }
    }
}

/// Bij het starten van de app: stond Remote aan, dan weer aan.
pub fn boot(app: &AppHandle) {
    if settings(app).enabled {
        if let Some(r) = app.try_state::<Remote>() {
            let _ = start(app, &r);
        }
    }
}

#[derive(Serialize)]
pub struct RemoteInfo {
    enabled: bool,
    running: bool,
    port: u16,
    urls: Vec<String>,
    error: Option<String>,
    pairing: Option<PairView>,
    devices: Vec<DeviceInfo>,
}

#[derive(Serialize)]
pub struct PairView {
    code: String,
    until: u64,
    url: String,
    qr: Option<String>,
}

fn info(app: &AppHandle, r: &Remote) -> RemoteInfo {
    let s = settings(app);
    let slot = r.server.lock().unwrap();
    let port = slot.as_ref().map(|x| x.port()).unwrap_or(s.port);
    let urls: Vec<String> = ohmydaw_remote::lan_addresses().into_iter().map(|ip| format!("http://{ip}:{port}/")).collect();
    let pairing = slot.as_ref().and_then(|x| x.pairing()).map(|p: Pairing| {
        let url = format!("{}#c={}", urls.first().cloned().unwrap_or_else(|| format!("http://localhost:{port}/")), p.code);
        PairView { qr: ohmydaw_remote::qr_svg(&url), code: p.code, until: p.until, url }
    });
    let store = dir(app).map(|d| d.join("remote-devices.json"));
    let devices = match slot.as_ref() {
        Some(x) => x.devices(),
        None => store.map(|p| ohmydaw_remote::stored_devices(&p)).unwrap_or_default(),
    };
    RemoteInfo { enabled: s.enabled, running: slot.is_some(), port, urls, error: r.error.lock().unwrap().clone(), pairing, devices }
}

#[tauri::command(async)]
pub fn remote_get(app: AppHandle, r: tauri::State<'_, Remote>) -> RemoteInfo {
    info(&app, &r)
}

#[tauri::command(async)]
pub fn remote_set(app: AppHandle, r: tauri::State<'_, Remote>, enabled: bool) -> RemoteInfo {
    let mut s = settings(&app);
    s.enabled = enabled;
    save_settings(&app, &s);
    if enabled {
        let _ = start(&app, &r);
    } else if let Some(mut srv) = r.server.lock().unwrap().take() {
        srv.stop();
    }
    let _ = app.emit("remote://devices", ());
    info(&app, &r)
}

#[tauri::command(async)]
pub fn remote_pair(app: AppHandle, r: tauri::State<'_, Remote>, open: bool) -> RemoteInfo {
    if let Some(srv) = r.server.lock().unwrap().as_ref() {
        srv.pair_open(open);
    }
    info(&app, &r)
}

#[tauri::command(async)]
pub fn remote_revoke(app: AppHandle, r: tauri::State<'_, Remote>, id: String) -> RemoteInfo {
    match r.server.lock().unwrap().as_ref() {
        Some(srv) => {
            srv.revoke(&id);
        }
        None => {
            if let Ok(d) = dir(&app) {
                ohmydaw_remote::revoke_stored(&d.join("remote-devices.json"), &id);
            }
        }
    }
    let _ = app.emit("remote://devices", ());
    info(&app, &r)
}

#[tauri::command(async)]
pub fn remote_send(r: tauri::State<'_, Remote>, text: String, to: Option<String>) {
    if let Some(srv) = r.server.lock().unwrap().as_ref() {
        srv.send_text(to.as_deref(), text);
    }
}

/// Het meterframe, als ruwe bytes (geen JSON-lijst van getallen).
#[tauri::command(async)]
pub fn remote_send_bin(r: tauri::State<'_, Remote>, request: tauri::ipc::Request<'_>) {
    if let tauri::ipc::InvokeBody::Raw(b) = request.body() {
        if let Some(srv) = r.server.lock().unwrap().as_ref() {
            srv.send_bin(b.clone());
        }
    }
}
