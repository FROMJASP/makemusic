//! Het hostproces: hier draaien de plug-ins van anderen, los van de app. Crasht
//! er een, dan gaat alleen dit proces neer; de motor merkt het en start het
//! opnieuw.
//!
//! - De hoofdthread leest opdrachten (JSON-regels op de standaardinvoer),
//!   laadt plug-ins, haalt hun toestand op en handelt hun verzoeken af.
//! - Een eigen audiothread wacht op een seintje van de motor, rekent het vak
//!   uit het verzoek door de plug-in en zet `done`.
//!
//! Starten: `<app> --plughost <gedeeld-geheugen> <seinnaam>`, scannen:
//! `<app> --plugscan <map>...` (elk bestand een regel, zodat een crash bij het
//! scannen aanwijst welk bestand het was).

use std::collections::HashMap;
use std::ffi::CString;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use clack_extensions::audio_ports::{AudioPortInfoBuffer, PluginAudioPorts};
use clack_extensions::latency::{HostLatency, HostLatencyImpl, PluginLatency};
use clack_extensions::log::{HostLog, HostLogImpl, LogSeverity};
use clack_extensions::state::{HostState, HostStateImpl, PluginState};
use clack_host::prelude::*;

use crate::proto::{b64, Command, PluginInfo, Reply};
use crate::shm::{unpack, Shm, MAX_FRAMES, MAX_SLOTS};
use crate::signal::Signal;

// ------------------------------------------------------------ de host-kant van CLAP

#[derive(Default)]
struct Shared {
    callback: AtomicBool,
    dirty: AtomicBool,
    latency_changed: AtomicBool,
    state: OnceLock<Option<PluginState>>,
    latency: OnceLock<Option<PluginLatency>>,
    ports: OnceLock<Option<PluginAudioPorts>>,
}

impl<'a> SharedHandler<'a> for Shared {
    fn initializing(&self, instance: InitializingPluginHandle<'a>) {
        let _ = self.state.set(instance.get_extension());
        let _ = self.latency.set(instance.get_extension());
        let _ = self.ports.set(instance.get_extension());
    }
    fn request_restart(&self) {}
    fn request_process(&self) {}
    fn request_callback(&self) {
        self.callback.store(true, Ordering::Release);
    }
}

impl HostLogImpl for Shared {
    fn log(&self, _severity: LogSeverity, _message: &str) {}
}

struct Main<'a> {
    shared: &'a Shared,
}

impl<'a> MainThreadHandler<'a> for Main<'a> {}

impl HostStateImpl for Main<'_> {
    fn mark_dirty(&self) {
        self.shared.dirty.store(true, Ordering::Release);
    }
}

impl HostLatencyImpl for Main<'_> {
    fn changed(&self) {
        self.shared.latency_changed.store(true, Ordering::Release);
    }
}

struct Omd;

impl HostHandlers for Omd {
    type Shared<'a> = Shared;
    type MainThread<'a> = Main<'a>;
    type AudioProcessor<'a> = ();

    fn declare_extensions(builder: &mut HostExtensions<Self>, _shared: &Self::Shared<'_>) {
        builder.register::<HostLog>().register::<HostState>().register::<HostLatency>();
    }
}

fn host_info() -> HostInfo {
    HostInfo::new("OhMyDAW", "OhMyDAW", "https://ohmydaw.com", env!("CARGO_PKG_VERSION")).expect("host-info")
}

// ------------------------------------------------------------ één plug-in

/// Wat de audiothread van een plug-in heeft.
struct AudioUnit {
    proc: StartedPluginAudioProcessor<Omd>,
    in_ports: AudioPorts,
    out_ports: AudioPorts,
    in_ch: usize,
    out_ch: usize,
    ev_in: EventBuffer,
    ev_out: EventBuffer,
    /// Stilte als ingang voor een plug-in zonder geluid in (een instrument).
    silence: Vec<f32>,
}

impl AudioUnit {
    fn process(&mut self, shm: &Shm, slot: usize, frames: usize) {
        if shm.reset(slot).swap(0, Ordering::AcqRel) == 1 {
            self.proc.reset();
        }
        let given = shm.in_channels(slot).load(Ordering::Acquire).clamp(1, 2) as usize;
        // SAFETY: tijdens een verzoek is de host aan de beurt voor dit vak.
        let (il, ir, ol, or) = unsafe { (shm.audio(slot, 0), shm.audio(slot, 1), shm.audio(slot, 2), shm.audio(slot, 3)) };
        if given == 1 && self.in_ch == 2 {
            ir[..frames].copy_from_slice(&il[..frames]);
        }
        let ins: Vec<&mut [f32]> = match self.in_ch {
            0 => vec![],
            1 => vec![&mut il[..frames]],
            _ => vec![&mut il[..frames], &mut ir[..frames]],
        };
        let _ = &self.silence;
        let input = self.in_ports.with_input_buffers([AudioPortBuffer {
            latency: 0,
            channels: AudioPortBufferType::f32_input_only(ins.into_iter().map(InputChannel::variable)),
        }]);
        let outs: Vec<&mut [f32]> = if self.out_ch >= 2 { vec![&mut ol[..frames], &mut or[..frames]] } else { vec![&mut ol[..frames]] };
        let mut output = self.out_ports.with_output_buffers([AudioPortBuffer { latency: 0, channels: AudioPortBufferType::f32_output_only(outs.into_iter()) }]);
        self.ev_in.clear();
        self.ev_out.clear();
        let ok = self
            .proc
            .process(&input, &mut output, &InputEvents::from_buffer(&self.ev_in), &mut OutputEvents::from_buffer(&mut self.ev_out), None, None)
            .is_ok();
        if !ok {
            // Een plug-in die weigert: het geluid ongemoeid door.
            let (il, ir, ol, or) = unsafe { (shm.audio(slot, 0), shm.audio(slot, 1), shm.audio(slot, 2), shm.audio(slot, 3)) };
            ol[..frames].copy_from_slice(&il[..frames]);
            or[..frames].copy_from_slice(&ir[..frames]);
            shm.out_channels(slot).store(given as u32, Ordering::Release);
        } else {
            shm.out_channels(slot).store(self.out_ch.clamp(1, 2) as u32, Ordering::Release);
        }
    }
}

struct Inst {
    instance: PluginInstance<Omd>,
    /// Ligt de processor in de audiothread (dan is hij hier None).
    stopped: Option<StoppedPluginAudioProcessor<Omd>>,
}

/// Het hoofdkanaal in en uit (aantal kanalen), uit de audio-ports-uitbreiding.
fn main_ports(instance: &mut PluginInstance<Omd>) -> (usize, usize) {
    let ext = instance.access_shared_handler(|s| s.ports.get().copied().flatten());
    let Some(ext) = ext else { return (2, 2) };
    let mut h = instance.plugin_handle();
    let mut buf = AudioPortInfoBuffer::new();
    let mut ch = |input: bool| {
        if ext.count(&mut h, input) == 0 {
            return 0usize;
        }
        ext.get(&mut h, 0, input, &mut buf).map(|p| p.channel_count as usize).unwrap_or(2)
    };
    let i = ch(true);
    let o = ch(false);
    (i.min(2), o.clamp(1, 2))
}

fn latency_of(instance: &mut PluginInstance<Omd>) -> u32 {
    let ext = instance.access_shared_handler(|s| s.latency.get().copied().flatten());
    match ext {
        Some(l) => l.get(&mut instance.plugin_handle()),
        None => 0,
    }
}

fn save_state(instance: &mut PluginInstance<Omd>) -> Option<Vec<u8>> {
    let ext = instance.access_shared_handler(|s| s.state.get().copied().flatten())?;
    let mut out = vec![];
    ext.save(&mut instance.plugin_handle(), &mut out).ok()?;
    Some(out)
}

fn load_state(instance: &mut PluginInstance<Omd>, bytes: &[u8]) -> bool {
    let Some(ext) = instance.access_shared_handler(|s| s.state.get().copied().flatten()) else { return false };
    let mut r = bytes;
    ext.load(&mut instance.plugin_handle(), &mut r).is_ok()
}

// ------------------------------------------------------------ het proces

fn send(r: &Reply) {
    let mut out = std::io::stdout().lock();
    let _ = serde_json::to_writer(&mut out, r);
    let _ = out.write_all(b"\n");
    let _ = out.flush();
}

enum ToAudio {
    Put(usize, Box<AudioUnit>),
    Take(usize),
}

/// Het hostproces. Komt terug als de motor stopt (of weg is).
pub fn run(shm_path: &Path, signal_name: &str) -> i32 {
    let shm = match Shm::open(shm_path) {
        Ok(s) => Arc::new(s),
        Err(e) => {
            eprintln!("plughost: {e}");
            return 2;
        }
    };
    let signal = match Signal::open(signal_name) {
        Ok(s) => Arc::new(s),
        Err(e) => {
            eprintln!("plughost: {e}");
            return 2;
        }
    };

    // De audiothread.
    let (to_audio, from_main) = mpsc::channel::<ToAudio>();
    let (to_main, back) = mpsc::channel::<(usize, Box<AudioUnit>)>();
    {
        let shm = shm.clone();
        let signal = signal.clone();
        std::thread::Builder::new()
            .name("ohmydaw-plughost-audio".into())
            .spawn(move || {
                let mut units: Vec<Option<Box<AudioUnit>>> = (0..MAX_SLOTS).map(|_| None).collect();
                let mut last = shm.done().load(Ordering::Acquire);
                loop {
                    signal.wait();
                    if shm.quit().load(Ordering::Acquire) == 1 {
                        break;
                    }
                    while let Ok(m) = from_main.try_recv() {
                        match m {
                            ToAudio::Put(s, u) => units[s] = Some(u),
                            ToAudio::Take(s) => {
                                if let Some(u) = units[s].take() {
                                    let _ = to_main.send((s, u));
                                }
                            }
                        }
                    }
                    let (gen, slot, frames) = unpack(shm.request().load(Ordering::Acquire));
                    if gen == last {
                        continue;
                    }
                    last = gen;
                    let (slot, frames) = (slot as usize, (frames as usize).min(MAX_FRAMES));
                    match units.get_mut(slot).and_then(|u| u.as_mut()) {
                        Some(u) => u.process(&shm, slot, frames),
                        None => {
                            // Nog niet geladen: ongemoeid door.
                            let (il, ir, ol, or) = unsafe { (shm.audio(slot, 0), shm.audio(slot, 1), shm.audio(slot, 2), shm.audio(slot, 3)) };
                            ol[..frames].copy_from_slice(&il[..frames]);
                            or[..frames].copy_from_slice(&ir[..frames]);
                            shm.out_channels(slot).store(shm.in_channels(slot).load(Ordering::Acquire), Ordering::Release);
                        }
                    }
                    shm.done().store(gen, Ordering::Release);
                }
            })
            .expect("audiothread");
    }

    // Opdrachten lezen in een eigen thread, zodat de hoofdthread ook de plug-ins kan bedienen.
    let (cmd_tx, cmds) = mpsc::channel::<Option<Command>>();
    std::thread::spawn(move || {
        let stdin = std::io::stdin();
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            match serde_json::from_str::<Command>(&line) {
                Ok(c) => {
                    if cmd_tx.send(Some(c)).is_err() {
                        break;
                    }
                }
                Err(e) => send(&Reply::Log { message: format!("onbekende opdracht: {e}") }),
            }
        }
        let _ = cmd_tx.send(None);
    });

    let entries: std::cell::RefCell<HashMap<String, PluginEntry>> = Default::default();
    let mut insts: HashMap<usize, Inst> = HashMap::new();
    loop {
        shm.alive().fetch_add(1, Ordering::Relaxed);
        if shm.quit().load(Ordering::Acquire) == 1 {
            break;
        }
        // Teruggekomen processors (na Unload): stoppen en uitzetten.
        while let Ok((slot, u)) = back.try_recv() {
            if let Some(mut inst) = insts.remove(&slot) {
                let stopped = u.proc.stop_processing();
                inst.instance.deactivate(stopped);
            }
        }
        for (slot, inst) in insts.iter_mut() {
            let (cb, dirty, lat) = inst.instance.access_shared_handler(|s| {
                (s.callback.swap(false, Ordering::AcqRel), s.dirty.swap(false, Ordering::AcqRel), s.latency_changed.swap(false, Ordering::AcqRel))
            });
            if cb {
                inst.instance.call_on_main_thread_callback();
            }
            if dirty {
                send(&Reply::Dirty { slot: *slot as u32 });
            }
            if lat {
                let frames = latency_of(&mut inst.instance);
                shm.latency(*slot).store(frames, Ordering::Release);
                send(&Reply::Latency { slot: *slot as u32, frames });
            }
            let _ = &inst.stopped;
        }
        let cmd = match cmds.recv_timeout(Duration::from_millis(15)) {
            Ok(Some(c)) => c,
            Ok(None) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        };
        match cmd {
            Command::Quit => break,
            Command::Ping { req } => send(&Reply::Done { req }),
            Command::Scan { req, paths } => {
                let mut plugins = vec![];
                let mut failed = vec![];
                for f in clap_files(&paths) {
                    match describe(&f) {
                        Ok(mut list) => plugins.append(&mut list),
                        Err(_) => failed.push(f.to_string_lossy().into_owned()),
                    }
                }
                send(&Reply::Plugins { req, plugins, failed });
            }
            Command::Load { req, slot, format, path, id, sample_rate, max_frames, state } => {
                let slot = slot as usize;
                if slot >= MAX_SLOTS || insts.contains_key(&slot) {
                    send(&Reply::Error { req, message: format!("vak {slot} is bezet") });
                    continue;
                }
                if format != "clap" {
                    send(&Reply::Error { req, message: format!("{format} kan nog niet") });
                    continue;
                }
                match load(&entries, &path, &id, sample_rate, max_frames, state.as_deref()) {
                    Ok((mut instance, unit, name)) => {
                        let (ins, outs, latency) = (unit.in_ch as u32, unit.out_ch as u32, latency_of(&mut instance));
                        shm.latency(slot).store(latency, Ordering::Release);
                        shm.ready(slot).store(1, Ordering::Release);
                        let _ = to_audio.send(ToAudio::Put(slot, unit));
                        signal.post();
                        insts.insert(slot, Inst { instance, stopped: None });
                        send(&Reply::Loaded { req, slot: slot as u32, name, inputs: ins, outputs: outs, latency });
                    }
                    Err(message) => send(&Reply::Error { req, message }),
                }
            }
            Command::Unload { req, slot } => {
                let slot = slot as usize;
                if slot < MAX_SLOTS {
                    shm.ready(slot).store(0, Ordering::Release);
                    let _ = to_audio.send(ToAudio::Take(slot));
                    signal.post();
                }
                send(&Reply::Done { req });
            }
            Command::GetState { req, slot } => match insts.get_mut(&(slot as usize)).and_then(|i| save_state(&mut i.instance)) {
                Some(bytes) => send(&Reply::State { req, state: b64::encode(&bytes) }),
                None => send(&Reply::Error { req, message: "geen toestand".into() }),
            },
            Command::SetState { req, slot, state } => {
                let ok = match (insts.get_mut(&(slot as usize)), b64::decode(&state)) {
                    (Some(i), Some(bytes)) => load_state(&mut i.instance, &bytes),
                    _ => false,
                };
                send(&if ok { Reply::Done { req } } else { Reply::Error { req, message: "toestand niet gezet".into() } });
            }
        }
    }
    shm.quit().store(1, Ordering::Release);
    signal.post();
    0
}

type Loaded = (PluginInstance<Omd>, Box<AudioUnit>, String);

fn load(entries: &std::cell::RefCell<HashMap<String, PluginEntry>>, path: &str, id: &str, sample_rate: u32, max_frames: u32, state: Option<&str>) -> Result<Loaded, String> {
    let entry = {
        let mut map = entries.borrow_mut();
        if !map.contains_key(path) {
            let e = unsafe { PluginEntry::load(path) }.map_err(|e| format!("{path}: {e}"))?;
            map.insert(path.to_string(), e);
        }
        map[path].clone()
    };
    let factory = entry.get_plugin_factory().ok_or("geen plug-ins in dit bestand")?;
    let desc = factory.plugin_descriptors().find(|d| d.id().map(|x| x.to_bytes() == id.as_bytes()).unwrap_or(false)).ok_or(format!("{id} niet gevonden"))?;
    let name = desc.name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| id.to_string());
    let cid = CString::new(id).map_err(|e| e.to_string())?;
    let mut instance = PluginInstance::<Omd>::new(|_| Shared::default(), |shared| Main { shared }, &entry, &cid, &host_info()).map_err(|e| format!("{e}"))?;
    if let Some(s) = state.and_then(b64::decode) {
        load_state(&mut instance, &s);
    }
    let (in_ch, out_ch) = main_ports(&mut instance);
    let max = max_frames.clamp(1, MAX_FRAMES as u32);
    let cfg = PluginAudioConfiguration { sample_rate: sample_rate as f64, min_frames_count: 1, max_frames_count: max };
    let stopped = instance.activate(|_, _| (), cfg).map_err(|e| format!("{e}"))?;
    let proc = stopped.start_processing().map_err(|e| format!("{e:?}"))?;
    let unit = AudioUnit {
        proc,
        in_ports: AudioPorts::with_capacity(in_ch.max(1), 1),
        out_ports: AudioPorts::with_capacity(out_ch, 1),
        in_ch,
        out_ch,
        ev_in: EventBuffer::with_capacity(64),
        ev_out: EventBuffer::with_capacity(64),
        silence: vec![0.0; MAX_FRAMES],
    };
    Ok((instance, Box::new(unit), name))
}

// ------------------------------------------------------------ zoeken

/// De standaardmappen voor CLAP op dit systeem, plus `CLAP_PATH`.
pub fn clap_dirs() -> Vec<PathBuf> {
    let mut out = vec![];
    if let Some(p) = std::env::var_os("CLAP_PATH") {
        out.extend(std::env::split_paths(&p));
    }
    let home = std::env::var_os("HOME").map(PathBuf::from);
    #[cfg(target_os = "macos")]
    {
        if let Some(h) = &home {
            out.push(h.join("Library/Audio/Plug-Ins/CLAP"));
        }
        out.push(PathBuf::from("/Library/Audio/Plug-Ins/CLAP"));
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(c) = std::env::var_os("COMMONPROGRAMFILES") {
            out.push(PathBuf::from(c).join("CLAP"));
        }
        if let Some(l) = std::env::var_os("LOCALAPPDATA") {
            out.push(PathBuf::from(l).join("Programs").join("Common").join("CLAP"));
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(h) = &home {
            out.push(h.join(".clap"));
        }
        out.push(PathBuf::from("/usr/lib/clap"));
        out.push(PathBuf::from("/usr/local/lib/clap"));
    }
    let _ = home;
    out
}

/// Alle .clap-bestanden (of -bundels) in deze mappen, ook in submappen.
pub fn clap_files(extra: &[String]) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = clap_dirs();
    dirs.extend(extra.iter().map(PathBuf::from));
    let mut out = vec![];
    fn walk(d: &Path, out: &mut Vec<PathBuf>, depth: usize) {
        let Ok(rd) = std::fs::read_dir(d) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("clap")) {
                out.push(p);
            } else if p.is_dir() && depth < 6 {
                walk(&p, out, depth + 1);
            }
        }
    }
    for d in dirs {
        walk(&d, &mut out, 0);
    }
    out.sort();
    out.dedup();
    out
}

/// Wat er in één bestand zit.
pub fn describe(path: &Path) -> Result<Vec<PluginInfo>, String> {
    let p = path.to_string_lossy().into_owned();
    let entry = unsafe { PluginEntry::load(&p) }.map_err(|e| e.to_string())?;
    let factory = entry.get_plugin_factory().ok_or("geen fabriek")?;
    let s = |c: Option<&std::ffi::CStr>| c.map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(factory
        .plugin_descriptors()
        .map(|d| PluginInfo {
            format: "clap".into(),
            path: p.clone(),
            id: s(d.id()),
            name: s(d.name()),
            vendor: s(d.vendor()),
            version: s(d.version()),
            features: d.features().map(|f| f.to_string_lossy().into_owned()).collect(),
        })
        .collect())
}

/// Het scanproces: per bestand eerst "scanning", dan wat erin zat. Crasht een
/// plug-in, dan weet de motor welk bestand het was.
pub fn run_scan(args: &[String]) -> i32 {
    let skip: Vec<PathBuf> = args.iter().filter_map(|a| a.strip_prefix("--skip=")).map(PathBuf::from).collect();
    let extra: Vec<String> = args.iter().filter(|a| !a.starts_with("--")).cloned().collect();
    let mut out = std::io::stdout().lock();
    for f in clap_files(&extra).into_iter().filter(|f| !skip.contains(f)) {
        let _ = writeln!(out, "{}", serde_json::json!({ "scanning": f.to_string_lossy() }));
        let _ = out.flush();
        let line = match describe(&f) {
            Ok(list) => serde_json::json!({ "found": list }),
            Err(e) => serde_json::json!({ "failed": f.to_string_lossy(), "error": e }),
        };
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
    let _ = writeln!(out, "{}", serde_json::json!({ "end": true }));
    0
}
