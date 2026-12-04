//! ARA-proef (docs/ara.md) met de ARATestPlugIn uit de Celemony SDK als CLAP: een document met twee bronnen en drie
//! regions, analyse en noten lezen, een instantie binden, renderen op de tijdlijn en monster voor monster tegen de
//! bronnen houden; daarna een region verplaatsen (model bijwerken, met de plug-in gedeactiveerd) en opnieuw; tenslotte
//! het archief bewaren en in een nieuw document terugzetten.
//!
//! cargo run -p ohmydaw-plugins --example ara [-- <pad naar ARATestPlugIn.clap>]
//! (bouwen: sh plugins/ci/ara-testplugin.sh; zonder plug-in slaat de proef over)

use clack_host::prelude::*;
use ohmydaw_plugins::ara::{self, Document, Model, RegionSpec, SourceSpec};
use std::ffi::{c_char, c_void};
use std::path::{Path, PathBuf};

const SR: u32 = 48000;
const BLOCK: usize = 256;

struct H;
struct S;
impl SharedHandler<'_> for S {
    fn request_restart(&self) {}
    fn request_process(&self) {}
    fn request_callback(&self) {}
}
impl HostHandlers for H {
    type Shared<'a> = S;
    type MainThread<'a> = ();
    type AudioProcessor<'a> = ();
}

/// Een float-wav met deze kanalen (elk een functie van het monsternummer).
fn write_wav(path: &Path, frames: usize, chans: &[fn(usize) -> f32]) {
    let n = chans.len();
    let mut b = Vec::new();
    let data = frames * n * 4;
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&((36 + data) as u32).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&3u16.to_le_bytes());
    b.extend_from_slice(&(n as u16).to_le_bytes());
    b.extend_from_slice(&SR.to_le_bytes());
    b.extend_from_slice(&(SR * 4 * n as u32).to_le_bytes());
    b.extend_from_slice(&((4 * n) as u16).to_le_bytes());
    b.extend_from_slice(&32u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&(data as u32).to_le_bytes());
    for i in 0..frames {
        for c in chans {
            b.extend_from_slice(&c(i).to_le_bytes());
        }
    }
    std::fs::write(path, b).unwrap();
}

fn a_left(i: usize) -> f32 {
    (i as f32 * 0.013).sin() * 0.5
}
fn a_right(i: usize) -> f32 {
    ((i * 7919 % 1000) as f32 / 1000.0 - 0.5) * 0.4
}
fn b_mono(i: usize) -> f32 {
    if i % 4800 < 2400 { (i as f32 * 0.05).sin() * 0.8 } else { 0.0 }
}

/// Wat de test-plug-in op deze plek hoort te maken: de bron op de plek van de region (mono op beide kanalen).
fn expected(model: &Model, frame: usize, ch: usize) -> f32 {
    let mut v = 0.0;
    for r in &model.regions {
        let (s, e) = ((r.start * SR as f64).round() as i64, ((r.start + r.duration) * SR as f64).round() as i64);
        if (frame as i64) < s || (frame as i64) >= e {
            continue;
        }
        let pos = frame as i64 - s + (r.offset * SR as f64).round() as i64;
        v += match (r.source.as_str(), ch) {
            ("A", 0) => a_left(pos as usize),
            ("A", _) => a_right(pos as usize),
            _ => b_mono(pos as usize),
        };
    }
    v
}

fn render(proc: &mut StartedPluginAudioProcessor<H>, seconds: f64) -> [Vec<f32>; 2] {
    let total = (seconds * SR as f64) as usize;
    let mut out = [vec![0.0f32; total], vec![0.0f32; total]];
    let mut in_ports = AudioPorts::with_capacity(2, 1);
    let mut out_ports = AudioPorts::with_capacity(2, 1);
    let mut il = vec![0.0f32; BLOCK];
    let mut ir = vec![0.0f32; BLOCK];
    let mut ol = vec![0.0f32; BLOCK];
    let mut or = vec![0.0f32; BLOCK];
    let events = EventBuffer::new();
    let mut out_events = EventBuffer::new();
    let mut at = 0;
    while at < total {
        let n = BLOCK.min(total - at);
        il.fill(0.0);
        ir.fill(0.0);
        let input = in_ports.with_input_buffers([AudioPortBuffer { latency: 0, channels: AudioPortBufferType::f32_input_only([InputChannel::variable(&mut il[..n]), InputChannel::variable(&mut ir[..n])].into_iter()) }]);
        let mut output = out_ports.with_output_buffers([AudioPortBuffer { latency: 0, channels: AudioPortBufferType::f32_output_only([&mut ol[..n], &mut or[..n]].into_iter()) }]);
        let sec = at as f64 / SR as f64;
        let tr = ara::clap_transport(sec, sec * 2.0, 120.0, (4, 4), true);
        proc.process(&input, &mut output, &InputEvents::from_buffer(&events), &mut OutputEvents::from_buffer(&mut out_events), Some(at as u64), Some(&tr)).expect("process");
        out[0][at..at + n].copy_from_slice(&ol[..n]);
        out[1][at..at + n].copy_from_slice(&or[..n]);
        at += n;
    }
    out
}

fn compare(name: &str, out: &[Vec<f32>; 2], model: &Model) -> bool {
    let mut worst = (0.0f32, 0usize, 0usize);
    let mut energy = 0.0f64;
    for ch in 0..2 {
        for (i, &v) in out[ch].iter().enumerate() {
            let e = expected(model, i, ch);
            energy += (e as f64).powi(2);
            let d = (v - e).abs();
            if d > worst.0 {
                worst = (d, i, ch);
            }
        }
    }
    let ok = worst.0 < 1e-6 && energy > 1.0;
    if std::env::var("ARA_DEBUG").is_ok() {
        for &i in &[24000usize, 30000, 47999, 48000, 60000, 72000, 95999, 96000, 100650, 120000, 143999, 144000, 150000, 167999, 168000] {
            if i < out[0].len() {
                println!("  {i}: uit {:.4} {:.4} verwacht {:.4} {:.4}", out[0][i], out[1][i], expected(model, i, 0), expected(model, i, 1));
            }
        }
    }
    println!("{} {name}: grootste afwijking {:.2e} op monster {} kanaal {} (signaal {:.0})", if ok { "OK  " } else { "FOUT" }, worst.0, worst.1, worst.2, energy);
    ok
}

fn main() {
    let path = std::env::args().nth(1).map(PathBuf::from).unwrap_or_else(|| {
        let t = std::env::var("CARGO_TARGET_DIR").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from("target"));
        t.join("ara/ARA_SDK/build/bin/Release/ARATestPlugIn.clap")
    });
    if !path.exists() {
        println!("overgeslagen: {} bestaat niet (sh plugins/ci/ara-testplugin.sh)", path.display());
        return;
    }
    let dir = std::env::temp_dir().join(format!("ohmydaw-ara-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let (pa, pb) = (dir.join("a.wav"), dir.join("b.wav"));
    write_wav(&pa, SR as usize * 2, &[a_left, a_right]);
    write_wav(&pb, SR as usize, &[b_mono]);
    let mut model = Model {
        name: "Vocal".into(),
        sources: vec![SourceSpec { id: "A".into(), name: "Take A".into(), path: pa.clone() }, SourceSpec { id: "B".into(), name: "Take B".into(), path: pb.clone() }],
        regions: vec![
            RegionSpec { id: "r1".into(), source: "A".into(), name: "one".into(), start: 0.5, duration: 1.0, offset: 0.25 },
            RegionSpec { id: "r2".into(), source: "B".into(), name: "two".into(), start: 2.0, duration: 0.75, offset: 0.125 },
            RegionSpec { id: "r3".into(), source: "A".into(), name: "three".into(), start: 3.0, duration: 0.5, offset: 1.375 },
        ],
        tempo: vec![(0.0, 0.0), (0.5, 1.0)],
        signatures: vec![(4, 4, 0.0)],
    };
    let mut fails = 0;
    let mut ok = |c: bool| {
        if !c {
            fails += 1;
        }
    };

    let entry = unsafe { PluginEntry::load(&path) }.expect("laden");
    let get_factory = entry.raw_entry().get_factory.expect("get_factory");
    let get_factory: unsafe extern "C" fn(*const c_char) -> *const c_void = unsafe { std::mem::transmute(get_factory) };
    let factory = unsafe { ara::clap_factory(get_factory, "") }.expect("geen ARA-factory");
    let f = unsafe { *factory };
    // Velden van een packed struct eerst kopiëren: println! neemt een verwijzing, en die mag niet
    // ongelijnd zijn (E0793 op nieuwere Rust, brak CI).
    let (lo, hi) = (f.lowestSupportedApiGeneration, f.highestSupportedApiGeneration);
    println!("ARA-factory: {} ({}), generatie {} tot {}", unsafe { std::ffi::CStr::from_ptr(f.plugInName) }.to_string_lossy(), unsafe { std::ffi::CStr::from_ptr(f.manufacturerName) }.to_string_lossy(), lo, hi);

    let mut doc = unsafe { Document::new(factory, &model, None) }.expect("document");
    let done = doc.analyze(10_000);
    let notes = doc.notes("A");
    println!("{} analyse klaar, {} noten in bron A", if done { "OK  " } else { "FOUT" }, notes.len());
    ok(done);

    // Een instantie, gebonden vóór activate.
    let plugin_id = {
        let pf = entry.get_plugin_factory().expect("plug-in-factory");
        pf.plugin_descriptors().next().and_then(|d| d.id().map(|x| x.to_owned())).expect("id")
    };
    let mut instance = PluginInstance::<H>::new(|_| S, |_| (), &entry, &plugin_id, &HostInfo::new("OhMyDAW", "OhMyDAW", "https://ohmydaw.com", "0").unwrap()).expect("instantie");
    let raw = instance.raw_instance() as *const _ as *const c_void;
    let get_ext = instance.raw_instance().get_extension.expect("get_extension");
    let get_ext: unsafe extern "C" fn(*const c_void, *const c_char) -> *const c_void = unsafe { std::mem::transmute(get_ext) };
    let ext = unsafe { ara::bind_clap(raw, get_ext, &doc, ara::api::ROLES_ALL) };
    ok(!ext.is_null());
    unsafe { doc.attach(ext) };
    let stereo = unsafe { ara::clap_configure_ports(raw, get_ext, 2) };
    println!("{} poorten op stereo", if stereo { "OK  " } else { "FOUT" });
    ok(stereo);

    let cfg = PluginAudioConfiguration { sample_rate: SR as f64, min_frames_count: 1, max_frames_count: BLOCK as u32 };
    let mut proc = instance.activate(|_, _| (), cfg).expect("activate").start_processing().expect("start");
    let out = render(&mut proc, 4.0);
    ok(compare("drie regions", &out, &model));

    // Verplaatsen en een region weg: eerst deactiveren (regions wisselen mag niet tijdens renderen).
    instance.deactivate(proc.stop_processing());
    model.regions[0].start = 0.75;
    model.regions[2].offset = 0.5;
    model.regions.remove(1);
    model.sources.remove(1);
    ok(doc.update(&model).is_ok());
    let mut proc = instance.activate(|_, _| (), cfg).expect("activate").start_processing().expect("start");
    let out = render(&mut proc, 4.0);
    ok(compare("na bijwerken", &out, &model));
    instance.deactivate(proc.stop_processing());

    // Archief: bewaren, en in een nieuw document met dezelfde id's terugzetten.
    let archive = doc.store();
    println!("{} archief {} bytes", if archive.is_ok() { "OK  " } else { "FOUT" }, archive.as_ref().map(|a| a.len()).unwrap_or(0));
    ok(archive.as_ref().is_ok_and(|a| !a.is_empty()));
    doc.detach(ext);
    drop(instance);
    drop(doc);
    let back = unsafe { Document::new(factory, &model, archive.as_deref().ok()) };
    println!("{} archief teruggezet", if back.is_ok() { "OK  " } else { "FOUT" });
    ok(back.is_ok());
    drop(back);

    let _ = std::fs::remove_dir_all(&dir);
    if fails > 0 {
        println!("\n{fails} FOUT");
        std::process::exit(1);
    }
    println!("\nalles OK");
}
