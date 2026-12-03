//! De server los, zonder app (docs/remote.md, "Ontwikkelen en testen zonder app").
//! `cargo run -p ohmydaw-remote --example serve -- <map> <poort> <hostsleutel>`
//! De map is een studio-build (.studio-out); de studio speelt de app via `/host?key=`.

use std::path::PathBuf;
use std::sync::Arc;

use ohmydaw_remote::{Config, Files, Host, Server};

struct Dir(PathBuf);
impl Files for Dir {
    fn get(&self, p: &str) -> Option<(Vec<u8>, String)> {
        let body = std::fs::read(self.0.join(p)).ok()?;
        let mime = match p.rsplit('.').next().unwrap_or("") {
            "html" => "text/html; charset=utf-8",
            "js" => "text/javascript",
            "css" => "text/css",
            "svg" => "image/svg+xml",
            "png" => "image/png",
            "woff2" => "font/woff2",
            "json" => "application/json",
            "txt" => "text/plain",
            _ => "application/octet-stream",
        };
        Some((body, mime.into()))
    }
}
struct Quiet;
impl Host for Quiet {
    fn message(&self, from: &str, msg: serde_json::Value) {
        eprintln!("{from}: {msg}");
    }
    fn devices_changed(&self) {}
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let dir = PathBuf::from(a.get(1).cloned().unwrap_or_else(|| ".studio-out".into()));
    let port: u16 = a.get(2).and_then(|p| p.parse().ok()).unwrap_or(4848);
    let key = a.get(3).cloned().unwrap_or_else(|| "dev".into());
    let store = std::env::temp_dir().join(format!("ohmydaw-remote-{port}.json"));
    let _ = std::fs::remove_file(&store);
    let srv = Server::start(Config { port, store, host_key: Some(key) }, Arc::new(Dir(dir)), Arc::new(Quiet)).expect("start");
    println!("listening {}", srv.port());
    loop {
        std::thread::park();
    }
}
