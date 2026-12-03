//! OhMyDAW op telefoon en tablet (docs/remote.md). Een kleine server op het eigen
//! netwerk: de pagina voor de telefoon, koppelen met een code, en een WebSocket die
//! de stand van de app naar gekoppelde apparaten brengt en hun handelingen terug.
//! De app (of de studio in de app) is de baas; de server geeft alleen door.
//!
//! Gewone threads, geen async: een handvol apparaten, en niets hiervan raakt de
//! audiothreads.

pub mod ws;

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

/// Standaardpoort; bezet, dan een vrije.
pub const DEFAULT_PORT: u16 = 4848;
/// Zo lang staat koppelen open na `pair_open(true)`.
pub const PAIR_WINDOW: Duration = Duration::from_secs(600);
/// Na zoveel foute codes geldt de code niet meer.
pub const PAIR_TRIES: u32 = 5;
/// Berichten die de server onthoudt voor wie later binnenkomt.
const STICKY: [&str; 4] = ["state", "tx", "cmds", "none"];

/// De bestanden van de telefoonpagina (in de app: uit de app zelf).
pub trait Files: Send + Sync {
    /// Pad zonder `/` vooraan, bijvoorbeeld `remote/index.html`. Geeft bytes en mime-type.
    fn get(&self, path: &str) -> Option<(Vec<u8>, String)>;
}

/// Wat de server aan de app geeft.
pub trait Host: Send + Sync {
    /// Een bericht van een gekoppeld apparaat.
    fn message(&self, from: &str, msg: Value);
    /// De lijst apparaten veranderde (koppelen, verbinden, weg, intrekken).
    fn devices_changed(&self);
}

pub struct Config {
    pub port: u16,
    /// Waar de gekoppelde apparaten staan (`remote-devices.json`).
    pub store: PathBuf,
    /// Alleen om te ontwikkelen en testen: de studio als host via `/host?key=`.
    pub host_key: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct Device {
    id: String,
    name: String,
    /// sha256 van het token, hex. Het token zelf staat alleen op het apparaat.
    hash: String,
    created: u64,
    seen: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub created: u64,
    pub seen: u64,
    pub online: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct Pairing {
    pub code: String,
    /// Tot wanneer (ms sinds 1970).
    pub until: u64,
}

enum Out {
    Text(String),
    Bin(Arc<Vec<u8>>),
    Close(u16),
}

struct Conn {
    /// Apparaat-id; leeg voor de host.
    device: String,
    tx: SyncSender<Out>,
}

struct Pair {
    code: String,
    until: Instant,
    until_ms: u64,
    fails: u32,
}

#[derive(Default)]
struct State {
    devices: Vec<Device>,
    conns: HashMap<u64, Conn>,
    pair: Option<Pair>,
    sticky: BTreeMap<String, String>,
}

struct Shared {
    st: Mutex<State>,
    files: Arc<dyn Files>,
    host: Arc<dyn Host>,
    store: PathBuf,
    host_key: Option<String>,
    next: AtomicU64,
    stop: AtomicBool,
}

pub struct Server {
    sh: Arc<Shared>,
    port: u16,
    thread: Option<JoinHandle<()>>,
}

impl Server {
    /// Start op `cfg.port` (0 of bezet: een vrije poort). Luistert op alle adressen.
    pub fn start(cfg: Config, files: Arc<dyn Files>, host: Arc<dyn Host>) -> io::Result<Server> {
        let listener = TcpListener::bind(("0.0.0.0", cfg.port)).or_else(|e| if cfg.port != 0 { TcpListener::bind(("0.0.0.0", 0)) } else { Err(e) })?;
        let port = listener.local_addr()?.port();
        let devices: Vec<Device> = fs::read(&cfg.store).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let sh = Arc::new(Shared {
            st: Mutex::new(State { devices, ..Default::default() }),
            files,
            host,
            store: cfg.store,
            host_key: cfg.host_key,
            next: AtomicU64::new(1),
            stop: AtomicBool::new(false),
        });
        let s2 = sh.clone();
        let thread = thread::Builder::new().name("ohmydaw-remote".into()).spawn(move || {
            for stream in listener.incoming() {
                if s2.stop.load(Ordering::Acquire) {
                    break;
                }
                let Ok(stream) = stream else { continue };
                let s3 = s2.clone();
                let _ = thread::Builder::new().name("ohmydaw-remote-conn".into()).spawn(move || {
                    let _ = handle(&s3, stream);
                });
            }
        })?;
        Ok(Server { sh, port, thread: Some(thread) })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    /// Stoppen: de poort dicht en elke verbinding weg.
    pub fn stop(&mut self) {
        if self.sh.stop.swap(true, Ordering::AcqRel) {
            return;
        }
        // De accept-lus wakker maken.
        let _ = TcpStream::connect_timeout(&([127, 0, 0, 1], self.port).into(), Duration::from_millis(300));
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
        let mut st = self.sh.st.lock().unwrap();
        for c in st.conns.values() {
            let _ = c.tx.try_send(Out::Close(1001));
        }
        st.conns.clear();
        st.pair = None;
    }

    /// JSON naar alle apparaten (of één). `state`, `tx`, `cmds` en `none` onthoudt hij voor wie later komt.
    pub fn send_text(&self, to: Option<&str>, text: String) {
        send_text(&self.sh, to, text);
    }

    /// Een binair frame (meters) naar alle apparaten; een apparaat dat achterloopt slaat er een over.
    pub fn send_bin(&self, data: Vec<u8>) {
        let data = Arc::new(data);
        let st = self.sh.st.lock().unwrap();
        for c in st.conns.values().filter(|c| !c.device.is_empty()) {
            let _ = c.tx.try_send(Out::Bin(data.clone()));
        }
    }

    pub fn devices(&self) -> Vec<DeviceInfo> {
        let st = self.sh.st.lock().unwrap();
        device_list(&st)
    }

    /// Koppelen openen (dezelfde code zolang hij geldt) of dicht.
    pub fn pair_open(&self, open: bool) -> Option<Pairing> {
        pair_open(&self.sh, open)
    }

    pub fn pairing(&self) -> Option<Pairing> {
        let st = self.sh.st.lock().unwrap();
        st.pair.as_ref().filter(|p| p.until > Instant::now() && p.fails < PAIR_TRIES).map(|p| Pairing { code: p.code.clone(), until: p.until_ms })
    }

    /// Intrekken: weg uit de lijst en de verbinding meteen dicht.
    pub fn revoke(&self, id: &str) -> bool {
        revoke(&self.sh, id)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

/// De gekoppelde apparaten zonder server (Setup > Remote met de server uit).
pub fn stored_devices(store: &std::path::Path) -> Vec<DeviceInfo> {
    let devices: Vec<Device> = fs::read(store).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    devices.into_iter().map(|d| DeviceInfo { id: d.id, name: d.name, created: d.created, seen: d.seen, online: false }).collect()
}

/// Intrekken zonder server.
pub fn revoke_stored(store: &std::path::Path, id: &str) {
    let mut devices: Vec<Device> = fs::read(store).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    devices.retain(|d| d.id != id);
    save(store, &devices);
}

/// De adressen van deze computer op het eigen netwerk (voor de QR-code). Er gaat niets
/// over de lijn: een UDP-socket "verbinden" kiest alleen de uitgang.
pub fn lan_addresses() -> Vec<String> {
    let mut out = Vec::new();
    for target in ["192.168.1.1:9", "10.255.255.255:9", "8.8.8.8:9"] {
        if let Ok(s) = UdpSocket::bind("0.0.0.0:0") {
            if s.connect(target).is_ok() {
                if let Ok(a) = s.local_addr() {
                    let ip = a.ip();
                    if !ip.is_loopback() && !ip.is_unspecified() && !out.contains(&ip.to_string()) {
                        out.push(ip.to_string());
                    }
                }
            }
        }
    }
    out
}

/// Een QR-code als SVG (zwart op wit, met rand).
pub fn qr_svg(text: &str) -> Option<String> {
    let code = qrcode::QrCode::new(text.as_bytes()).ok()?;
    let w = code.width();
    let colors = code.to_colors();
    let q = 2;
    let size = w + 2 * q;
    let mut path = String::new();
    for y in 0..w {
        for x in 0..w {
            if colors[y * w + x] == qrcode::Color::Dark {
                path.push_str(&format!("M{},{}h1v1h-1z", x + q, y + q));
            }
        }
    }
    Some(format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" shape-rendering="crispEdges"><rect width="{size}" height="{size}" fill="#fff"/><path d="{path}" fill="#000"/></svg>"##
    ))
}

// ------------------------------------------------------------------ intern

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn random_hex(n: usize) -> String {
    let mut b = vec![0u8; n];
    getrandom::getrandom(&mut b).expect("random");
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn hash_hex(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|x| format!("{x:02x}")).collect()
}

/// Vergelijken zonder vroeg te stoppen (de tijd verraadt niets).
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn save(store: &std::path::Path, devices: &[Device]) {
    if let Some(dir) = store.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let tmp = store.with_extension("tmp");
    if fs::write(&tmp, serde_json::to_vec_pretty(devices).unwrap_or_default()).is_ok() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
        }
        let _ = fs::rename(&tmp, store);
    }
}

fn revoke(sh: &Shared, id: &str) -> bool {
    let found = {
        let mut st = sh.st.lock().unwrap();
        let before = st.devices.len();
        st.devices.retain(|d| d.id != id);
        let found = st.devices.len() != before;
        for c in st.conns.values().filter(|c| c.device == id) {
            let _ = c.tx.try_send(Out::Close(4401));
        }
        st.conns.retain(|_, c| c.device != id);
        if found {
            save(&sh.store, &st.devices);
        }
        found
    };
    sh.host.devices_changed();
    found
}

fn device_list(st: &State) -> Vec<DeviceInfo> {
    st.devices
        .iter()
        .map(|d| DeviceInfo { id: d.id.clone(), name: d.name.clone(), created: d.created, seen: d.seen, online: st.conns.values().any(|c| c.device == d.id) })
        .collect()
}

fn pair_open(sh: &Shared, open: bool) -> Option<Pairing> {
    let mut st = sh.st.lock().unwrap();
    if !open {
        st.pair = None;
        return None;
    }
    let valid = st.pair.as_ref().is_some_and(|p| p.until > Instant::now() && p.fails < PAIR_TRIES);
    if !valid {
        let mut b = [0u8; 4];
        getrandom::getrandom(&mut b).expect("random");
        let code = format!("{:06}", u32::from_le_bytes(b) % 1_000_000);
        st.pair = Some(Pair { code, until: Instant::now() + PAIR_WINDOW, until_ms: now_ms() + PAIR_WINDOW.as_millis() as u64, fails: 0 });
    }
    st.pair.as_ref().map(|p| Pairing { code: p.code.clone(), until: p.until_ms })
}

fn send_text(sh: &Shared, to: Option<&str>, text: String) {
    let mut st = sh.st.lock().unwrap();
    if to.is_none() {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            if let Some(t) = v.get("t").and_then(|t| t.as_str()) {
                if STICKY.contains(&t) {
                    if t == "none" {
                        st.sticky.remove("state");
                        st.sticky.remove("tx");
                    } else if t == "state" {
                        st.sticky.remove("none");
                    }
                    st.sticky.insert(t.to_string(), text.clone());
                }
            }
        }
    }
    let mut stuck = Vec::new();
    for (id, c) in st.conns.iter().filter(|(_, c)| !c.device.is_empty() && to.is_none_or(|to| c.device == to)) {
        if let Err(TrySendError::Full(_)) = c.tx.try_send(Out::Text(text.clone())) {
            stuck.push(*id);
        }
    }
    // Wie zoveel tekst achterloopt hangt: weg ermee, hij verbindt opnieuw en krijgt alles.
    for id in stuck {
        if let Some(c) = st.conns.remove(&id) {
            let _ = c.tx.try_send(Out::Close(1008));
        }
    }
}

/// Een bericht van een apparaat: naar de app, en (ontwikkelen) naar de host-verbindingen.
fn from_device(sh: &Shared, device: &str, msg: Value) {
    if sh.host_key.is_some() {
        let env = serde_json::json!({ "from": device, "msg": msg }).to_string();
        let st = sh.st.lock().unwrap();
        for c in st.conns.values().filter(|c| c.device.is_empty()) {
            let _ = c.tx.try_send(Out::Text(env.clone()));
        }
    }
    sh.host.message(device, msg);
}

struct Request {
    method: String,
    path: String,
    query: String,
    headers: HashMap<String, String>,
    rest: Vec<u8>,
}

fn read_request(s: &mut TcpStream) -> io::Result<Request> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 2048];
    let end = loop {
        let n = s.read(&mut chunk)?;
        if n == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        if buf.len() > 16 * 1024 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "header too big"));
        }
    };
    let head = String::from_utf8_lossy(&buf[..end]).to_string();
    let rest = buf[end + 4..].to_vec();
    let mut lines = head.split("\r\n");
    let first = lines.next().unwrap_or("");
    let mut parts = first.split(' ');
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("/").to_string();
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target, String::new()),
    };
    let headers = lines.filter_map(|l| l.split_once(':')).map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string())).collect();
    Ok(Request { method, path, query, headers, rest })
}

fn respond(s: &mut TcpStream, status: &str, mime: &str, extra: &str, body: &[u8]) -> io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n{extra}\r\n",
        body.len()
    );
    s.write_all(head.as_bytes())?;
    s.write_all(body)?;
    s.flush()
}

fn query_param<'a>(q: &'a str, key: &str) -> Option<&'a str> {
    q.split('&').filter_map(|kv| kv.split_once('=')).find(|(k, _)| *k == key).map(|(_, v)| v)
}

const MANIFEST: &str = r##"{"name":"OhMyDAW Remote","short_name":"OhMyDAW","start_url":"/","scope":"/","display":"standalone","orientation":"any","background_color":"#16181b","theme_color":"#16181b","icons":[{"src":"/icon.svg","sizes":"any","type":"image/svg+xml"},{"src":"/apple-icon.png","sizes":"180x180","type":"image/png"}]}"##;

fn handle(sh: &Arc<Shared>, mut s: TcpStream) -> io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(10)))?;
    s.set_nodelay(true)?;
    let req = read_request(&mut s)?;
    let upgrade = req.headers.get("upgrade").is_some_and(|u| u.eq_ignore_ascii_case("websocket"));
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/ws") if upgrade => ws_session(sh, s, &req, false),
        ("GET", "/host") if upgrade && host_ok(sh, &req) => ws_session(sh, s, &req, true),
        ("POST", "/host/pair") if host_ok(sh, &req) => {
            let p = pair_open(sh, true);
            respond(&mut s, "200 OK", "application/json", "", serde_json::to_string(&p).unwrap_or_default().as_bytes())
        }
        ("GET", "/host/devices") if host_ok(sh, &req) => {
            let list = device_list(&sh.st.lock().unwrap());
            respond(&mut s, "200 OK", "application/json", "", serde_json::to_string(&list).unwrap_or_default().as_bytes())
        }
        ("POST", "/host/revoke") if host_ok(sh, &req) => {
            let id = query_param(&req.query, "id").unwrap_or("").to_string();
            revoke(sh, &id);
            respond(&mut s, "200 OK", "text/plain", "", b"ok")
        }
        ("POST", "/pair") => pair(sh, s, req),
        ("GET", "/manifest.webmanifest") => respond(&mut s, "200 OK", "application/manifest+json", "Cache-Control: no-cache\r\n", MANIFEST.as_bytes()),
        ("GET", path) | ("HEAD", path) => {
            let p = path.trim_start_matches('/');
            let p = if p.is_empty() { "remote/index.html".to_string() } else if p.ends_with('/') { format!("{p}index.html") } else { p.to_string() };
            let allowed = !p.contains("..")
                && (p.starts_with("_next/") || p.starts_with("remote/") || p.starts_with("studio/tablet/") || p.starts_with("cursors/") || matches!(p.as_str(), "icon.svg" | "apple-icon.png" | "favicon.ico"));
            match allowed.then(|| sh.files.get(&p)).flatten() {
                Some((body, mime)) => {
                    let cache = if p.starts_with("_next/static/") { "Cache-Control: public, max-age=31536000, immutable\r\n" } else { "Cache-Control: no-cache\r\n" };
                    let body = if req.method == "HEAD" { Vec::new() } else { body };
                    respond(&mut s, "200 OK", &mime, cache, &body)
                }
                None if p == "remote" => respond(&mut s, "302 Found", "text/plain", "Location: /remote/\r\n", b""),
                None if p == "studio/tablet" => respond(&mut s, "302 Found", "text/plain", "Location: /studio/tablet/\r\n", b""),
                None => respond(&mut s, "404 Not Found", "text/plain", "", b"not found"),
            }
        }
        _ => respond(&mut s, "405 Method Not Allowed", "text/plain", "", b""),
    }
}

fn host_ok(sh: &Shared, req: &Request) -> bool {
    match (&sh.host_key, query_param(&req.query, "key")) {
        (Some(k), Some(q)) => same(k, q),
        _ => false,
    }
}

#[derive(Deserialize)]
struct PairReq {
    code: String,
    #[serde(default)]
    name: String,
}

fn pair(sh: &Arc<Shared>, mut s: TcpStream, req: Request) -> io::Result<()> {
    let len: usize = req.headers.get("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
    if len > 4096 {
        return respond(&mut s, "413 Payload Too Large", "text/plain", "", b"");
    }
    let mut body = req.rest;
    while body.len() < len {
        let mut chunk = vec![0u8; len - body.len()];
        let n = s.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    let Ok(p) = serde_json::from_slice::<PairReq>(&body) else {
        return respond(&mut s, "400 Bad Request", "text/plain", "", b"");
    };
    let result = {
        let mut st = sh.st.lock().unwrap();
        match st.pair.as_mut() {
            Some(pair) if pair.until > Instant::now() && pair.fails < PAIR_TRIES => {
                if same(&pair.code, p.code.trim()) {
                    st.pair = None;
                    let token = random_hex(32);
                    let name: String = p.name.trim().chars().filter(|c| !c.is_control()).take(40).collect();
                    let id = random_hex(8);
                    st.devices.push(Device {
                        id: id.clone(),
                        name: if name.is_empty() { "Phone".into() } else { name },
                        hash: hash_hex(&token),
                        created: now_ms(),
                        seen: now_ms(),
                    });
                    save(&sh.store, &st.devices);
                    Ok((id, token))
                } else {
                    pair.fails += 1;
                    Err(if pair.fails >= PAIR_TRIES { 429 } else { 403 })
                }
            }
            Some(pair) if pair.fails >= PAIR_TRIES => Err(429),
            _ => Err(403),
        }
    };
    match result {
        Ok((id, token)) => {
            sh.host.devices_changed();
            // Ontwikkelen: de pagina staat dan op de dev-server, een andere origin.
            let cors = if sh.host_key.is_some() { "Cache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\n" } else { "Cache-Control: no-store\r\n" };
            respond(&mut s, "200 OK", "application/json", cors, serde_json::json!({ "id": id, "token": token }).to_string().as_bytes())
        }
        Err(429) => respond(&mut s, "429 Too Many Requests", "text/plain", if sh.host_key.is_some() { "Access-Control-Allow-Origin: *\r\n" } else { "" }, b"too many tries"),
        Err(_) => {
            // Een beetje wachten bij een fout maakt raden nog trager.
            thread::sleep(Duration::from_millis(400));
            respond(&mut s, "403 Forbidden", "text/plain", if sh.host_key.is_some() { "Access-Control-Allow-Origin: *\r\n" } else { "" }, b"wrong code")
        }
    }
}

fn ws_session(sh: &Arc<Shared>, mut s: TcpStream, req: &Request, host: bool) -> io::Result<()> {
    let Some(key) = req.headers.get("sec-websocket-key") else {
        return respond(&mut s, "400 Bad Request", "text/plain", "", b"");
    };
    // Een pagina van een andere site mag niet verbinden (de host is de studio zelf, die heeft de sleutel).
    if !host && sh.host_key.is_none() {
        if let (Some(origin), Some(h)) = (req.headers.get("origin"), req.headers.get("host")) {
            let o = origin.trim_start_matches("http://").trim_start_matches("https://");
            if o != h {
                return respond(&mut s, "403 Forbidden", "text/plain", "", b"origin");
            }
        }
    }
    let head = format!("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n", ws::accept_key(key));
    s.write_all(head.as_bytes())?;
    if !req.rest.is_empty() {
        return Ok(()); // een browser stuurt niets voor de handdruk klaar is
    }

    // Het apparaat bewijst zich met zijn token, als eerste bericht.
    let device = if host {
        String::new()
    } else {
        s.set_read_timeout(Some(Duration::from_secs(5)))?;
        let token = match ws::read_msg(&mut s) {
            Ok(ws::Frame::Text(t)) => serde_json::from_str::<Value>(&t).ok().filter(|v| v["t"] == "auth").and_then(|v| v["token"].as_str().map(String::from)),
            _ => None,
        };
        let hash = token.map(|t| hash_hex(&t));
        let mut st = sh.st.lock().unwrap();
        let found = hash.and_then(|h| st.devices.iter_mut().find(|d| same(&d.hash, &h)));
        match found {
            Some(d) => {
                d.seen = now_ms();
                d.id.clone()
            }
            None => {
                drop(st);
                let _ = ws::write_close(&mut s, 4401);
                let _ = s.shutdown(Shutdown::Both);
                return Ok(());
            }
        }
    };

    let (tx, rx) = sync_channel::<Out>(256);
    let id = sh.next.fetch_add(1, Ordering::Relaxed);
    {
        let mut st = sh.st.lock().unwrap();
        if !device.is_empty() {
            let name = st.devices.iter().find(|d| d.id == device).map(|d| d.name.clone()).unwrap_or_default();
            let _ = tx.try_send(Out::Text(serde_json::json!({ "t": "ok", "id": device, "name": name }).to_string()));
            for text in st.sticky.values() {
                let _ = tx.try_send(Out::Text(text.clone()));
            }
            save(&sh.store, &st.devices);
        }
        st.conns.insert(id, Conn { device: device.clone(), tx: tx.clone() });
    }
    if !device.is_empty() {
        sh.host.devices_changed();
    }

    let mut w = s.try_clone()?;
    let writer = thread::Builder::new().name("ohmydaw-remote-out".into()).spawn(move || {
        while let Ok(o) = rx.recv() {
            let r = match o {
                Out::Text(t) => ws::write_frame(&mut w, 1, t.as_bytes()),
                Out::Bin(b) => ws::write_frame(&mut w, 2, &b),
                Out::Close(code) => {
                    let _ = ws::write_close(&mut w, code);
                    let _ = w.shutdown(Shutdown::Both);
                    break;
                }
            };
            if r.is_err() {
                let _ = w.shutdown(Shutdown::Both);
                break;
            }
        }
    })?;

    // Een telefoon die slaapt laat de verbinding half open; de pagina stuurt elke 10 s iets.
    s.set_read_timeout(Some(Duration::from_secs(if host { 3600 } else { 30 })))?;
    loop {
        if sh.stop.load(Ordering::Acquire) {
            break;
        }
        match ws::read_msg(&mut s) {
            Ok(ws::Frame::Text(t)) => {
                let Ok(v) = serde_json::from_str::<Value>(&t) else { continue };
                if host {
                    let to = v.get("to").and_then(|x| x.as_str()).map(String::from);
                    if let Some(msg) = v.get("msg") {
                        send_text(sh, to.as_deref(), msg.to_string());
                    }
                } else if v["t"] != "ping" {
                    from_device(sh, &device, v);
                }
            }
            Ok(ws::Frame::Binary(b)) => {
                if host {
                    let data = Arc::new(b);
                    let st = sh.st.lock().unwrap();
                    for c in st.conns.values().filter(|c| !c.device.is_empty()) {
                        let _ = c.tx.try_send(Out::Bin(data.clone()));
                    }
                }
            }
            Ok(ws::Frame::Ping(_)) | Ok(ws::Frame::Pong) => {}
            Ok(ws::Frame::Close) | Err(_) => break,
        }
    }
    let gone = sh.st.lock().unwrap().conns.remove(&id).is_some();
    let _ = tx.try_send(Out::Close(1000));
    drop(tx);
    let _ = writer.join();
    let _ = s.shutdown(Shutdown::Both);
    if gone && !device.is_empty() {
        sh.host.devices_changed();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct NoFiles;
    impl Files for NoFiles {
        fn get(&self, p: &str) -> Option<(Vec<u8>, String)> {
            (p == "remote/index.html").then(|| (b"<html>".to_vec(), "text/html".into()))
        }
    }
    struct Log(Mutex<Vec<String>>);
    impl Host for Log {
        fn message(&self, from: &str, msg: Value) {
            self.0.lock().unwrap().push(format!("{from}:{msg}"));
        }
        fn devices_changed(&self) {}
    }

    fn http(port: u16, req: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.write_all(req.as_bytes()).unwrap();
        let mut out = String::new();
        s.read_to_string(&mut out).unwrap();
        out
    }

    #[test]
    fn koppelen_en_intrekken() {
        let dir = std::env::temp_dir().join(format!("ohmydaw-remote-test-{}", random_hex(4)));
        let log = Arc::new(Log(Mutex::new(Vec::new())));
        let mut srv = Server::start(Config { port: 0, store: dir.join("devices.json"), host_key: None }, Arc::new(NoFiles), log.clone()).unwrap();
        let port = srv.port();
        assert!(http(port, "GET / HTTP/1.1\r\n\r\n").contains("<html>"));
        assert!(http(port, "GET /../secret HTTP/1.1\r\n\r\n").starts_with("HTTP/1.1 404"));
        // Koppelen staat dicht.
        let body = r#"{"code":"000000","name":"x"}"#;
        assert!(http(port, &format!("POST /pair HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len())).starts_with("HTTP/1.1 403"));
        let code = srv.pair_open(true).unwrap().code;
        let wrong = if code == "000000" { "111111" } else { "000000" };
        let body = format!(r#"{{"code":"{wrong}","name":"x"}}"#);
        assert!(http(port, &format!("POST /pair HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len())).starts_with("HTTP/1.1 403"));
        let body = format!(r#"{{"code":"{code}","name":"Telefoon"}}"#);
        let r = http(port, &format!("POST /pair HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
        assert!(r.starts_with("HTTP/1.1 200"), "{r}");
        let json: Value = serde_json::from_str(r.split("\r\n\r\n").nth(1).unwrap()).unwrap();
        let id = json["id"].as_str().unwrap().to_string();
        assert_eq!(srv.devices().len(), 1);
        assert_eq!(srv.devices()[0].name, "Telefoon");
        // Het bestand heeft geen token, alleen de hash.
        let stored = fs::read_to_string(dir.join("devices.json")).unwrap();
        assert!(!stored.contains(json["token"].as_str().unwrap()));
        // De code geldt maar één keer.
        assert!(http(port, &format!("POST /pair HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len())).starts_with("HTTP/1.1 403"));
        assert!(srv.revoke(&id));
        assert!(srv.devices().is_empty());
        srv.stop();
        assert!(TcpStream::connect(("127.0.0.1", port)).is_err(), "poort moet dicht zijn");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn qr_is_svg() {
        let s = qr_svg("http://192.168.1.20:4848/#c=123456").unwrap();
        assert!(s.starts_with("<svg") && s.contains("h1v1"));
    }
}
