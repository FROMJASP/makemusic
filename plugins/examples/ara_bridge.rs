//! ARA via het echte hostproces (docs/ara.md stap 3): de ARATestPlugIn laden met een model, per buffer het transport in
//! het gedeelde geheugen, renderen via de bridge en tegen de bronnen houden; daarna het model bijwerken (de host zet de
//! plug-in even uit) en opnieuw; het archief ophalen en een region selecteren.
//!
//! cargo build -p ohmydaw-plugins && cargo run -p ohmydaw-plugins --example ara_bridge [-- <pad naar ARATestPlugIn.clap>]

use ohmydaw_plugins::ara::{Model, RegionSpec, SourceSpec};
use ohmydaw_plugins::bridge::{Bridge, LoadSpec};
use ohmydaw_plugins::proto::AraLoad;
use ohmydaw_plugins::shm::Transport;
use std::path::{Path, PathBuf};
use std::time::Duration;

const SR: u32 = 48000;
const BLOCK: usize = 512;

fn write_wav(path: &Path, frames: usize, chans: &[fn(usize) -> f32]) {
    let n = chans.len();
    let data = frames * n * 4;
    let mut b = Vec::new();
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
fn l(i: usize) -> f32 {
    (i as f32 * 0.011).sin() * 0.6
}
fn r(i: usize) -> f32 {
    ((i * 31 % 977) as f32 / 977.0 - 0.5) * 0.3
}

fn expected(m: &Model, frame: usize, ch: usize) -> f32 {
    let mut v = 0.0;
    for x in &m.regions {
        let s = (x.start * SR as f64).round() as i64;
        let e = ((x.start + x.duration) * SR as f64).round() as i64;
        if (frame as i64) >= s && (frame as i64) < e {
            let p = (frame as i64 - s + (x.offset * SR as f64).round() as i64) as usize;
            v += if ch == 0 { l(p) } else { r(p) };
        }
    }
    v
}

fn run(b: &Bridge, slot: usize, model: &Model, secs: f64) -> (f32, f64) {
    let total = (secs * SR as f64) as usize;
    let (mut worst, mut energy) = (0f32, 0f64);
    let mut at = 0;
    while at < total {
        let n = BLOCK.min(total - at);
        let sec = at as f64 / SR as f64;
        b.set_transport(Transport { seconds: sec, quarters: sec * 2.0, bpm: 120.0, num: 4, den: 4, playing: true });
        let mut bl = vec![0f32; n];
        let mut br = vec![0f32; n];
        b.process(slot, &mut bl, &mut br, true, Duration::from_millis(200)).expect("de host rekende niet");
        for i in 0..n {
            for (ch, v) in [(0, bl[i]), (1, br[i])] {
                let e = expected(model, at + i, ch);
                energy += (e as f64).powi(2);
                worst = worst.max((v - e).abs());
            }
        }
        at += n;
    }
    (worst, energy)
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
    let dir = std::env::temp_dir().join(format!("ohmydaw-ara-bridge-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let wav = dir.join("take.wav");
    write_wav(&wav, SR as usize * 3, &[l, r]);
    let mut model = Model {
        name: "Vocal".into(),
        sources: vec![SourceSpec { id: "t1".into(), name: "Take 1".into(), path: wav.clone() }],
        regions: vec![
            RegionSpec { id: "a".into(), source: "t1".into(), name: "a".into(), start: 0.25, duration: 1.0, offset: 0.5 },
            RegionSpec { id: "b".into(), source: "t1".into(), name: "b".into(), start: 1.5, duration: 0.5, offset: 2.0 },
        ],
        tempo: vec![(0.0, 0.0), (0.5, 1.0)],
        signatures: vec![(4, 4, 0.0)],
    };
    let exe = std::env::current_exe().unwrap().parent().unwrap().parent().unwrap().join("ohmydaw-plughost");
    let mut fails = 0;
    let mut check = |name: &str, ok: bool, extra: String| {
        if !ok {
            fails += 1;
        }
        println!("{} {name} {extra}", if ok { "OK  " } else { "FOUT" });
    };
    // CLAP, VST3 of AU (uit de bestandsnaam); de id komt uit de scan, die ook het ARA-kenmerk moet zien. Een AU-bundel
    // registreert het hostproces bij zichzelf (OHMYDAW_AU_REGISTER), want de registrar ziet hem op de Mini niet.
    let ext = path.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
    let format = match ext.as_str() {
        "vst3" => "vst3",
        "component" => "au",
        _ => "clap",
    };
    if format == "au" {
        std::env::set_var("OHMYDAW_AU_REGISTER", format!("{}|TestAudioUnitFactory|aufx|AraT|ADeC|ARA SDK Examples: ARATestPlugIn", path.display()));
    }
    let b = Bridge::start(&exe, SR, BLOCK as u32).expect("host");
    let (list, _) = ohmydaw_plugins::bridge::scan(&exe, &[path.parent().unwrap().to_string_lossy().into()]);
    let want = std::fs::canonicalize(&path).unwrap_or(path.clone());
    let p = list
        .iter()
        .find(|p| p.format == format && (format == "au" && p.id == "aufx:AraT:ADeC" || std::fs::canonicalize(&p.path).unwrap_or_else(|_| PathBuf::from(&p.path)) == want))
        .cloned()
        .unwrap_or_else(|| panic!("niet gevonden in de scan: {:?}", list.iter().map(|p| (&p.format, &p.path)).collect::<Vec<_>>()));
    check("scan ziet ARA", p.features.iter().any(|f| f == "ara:supported"), format!("({format}: {})", p.features.join(",")));
    let loaded = b.load(LoadSpec { format: format.into(), path: p.path, id: p.id, state: None, ara: Some(AraLoad { model: model.clone(), archive: None }) }).expect("laden");
    check("geladen als ARA", loaded.ara, format!("({}, {} in, {} uit)", loaded.name, loaded.inputs, loaded.outputs));
    let (w, e) = run(&b, loaded.slot, &model, 2.5);
    check("renderen via de host", w < 1e-6 && e > 1.0, format!("grootste afwijking {w:.2e}, signaal {e:.0}"));

    model.regions[0].start = 0.5;
    model.regions[1].offset = 1.0;
    check("model bijwerken", b.ara_update(loaded.slot, &model).is_ok(), String::new());
    let (w, e) = run(&b, loaded.slot, &model, 2.5);
    check("renderen na bijwerken", w < 1e-6 && e > 1.0, format!("grootste afwijking {w:.2e}, signaal {e:.0}"));

    let archive = b.ara_store(loaded.slot);
    check("archief", archive.as_ref().is_some_and(|a| !a.is_empty()), format!("{} tekens", archive.as_ref().map_or(0, |a| a.len())));
    b.ara_select(loaded.slot, "b");

    // Stilstand: niets klinkt.
    b.set_transport(Transport { seconds: 0.6, quarters: 1.2, bpm: 120.0, num: 4, den: 4, playing: false });
    let mut bl = vec![0f32; BLOCK];
    let mut br = vec![0f32; BLOCK];
    b.process(loaded.slot, &mut bl, &mut br, true, Duration::from_millis(200));
    check("stil bij stilstand", bl.iter().chain(br.iter()).all(|v| *v == 0.0), String::new());

    b.unload(loaded.slot);
    let _ = std::fs::remove_dir_all(&dir);
    if fails > 0 {
        println!("\n{fails} FOUT");
        std::process::exit(1);
    }
    println!("\nalles OK");
}
