//! ARA (docs/ara.md): de bronnen van een ARA-model krijgen een bestand dat het hostproces zelf leest. Een take die
//! van schijf speelt houdt zijn eigen bestand; een take die in het geheugen staat schrijft de motor één keer als
//! float-wav in `<tmp>/ohmydaw-ara/`. Niet op de audiothread.

use crate::arrange::{ArrangementSpec, Sample};
use std::borrow::Cow;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

/// Heeft dit arrangement een ARA-plug-in?
pub fn uses_ara(spec: &ArrangementSpec) -> bool {
    spec.tracks.iter().flat_map(|t| t.inserts.iter()).chain(spec.master_inserts.iter()).any(|f| f.plugin.as_ref().is_some_and(|p| p.ara.is_some()))
}

/// Het arrangement met een pad bij elke ARA-bron (een kopie alleen als er ARA in zit).
pub fn with_paths<'a>(spec: &'a ArrangementSpec, samples: &HashMap<String, Arc<Sample>>, sample_rate: u32) -> Cow<'a, ArrangementSpec> {
    if !uses_ara(spec) {
        return Cow::Borrowed(spec);
    }
    let mut out = spec.clone();
    for t in out.tracks.iter_mut() {
        for f in t.inserts.iter_mut() {
            let Some(a) = f.plugin.as_mut().and_then(|p| p.ara.as_mut()) else { continue };
            for s in a.model.sources.iter_mut() {
                if !s.path.as_os_str().is_empty() && s.path.exists() {
                    continue;
                }
                if let Some(p) = samples.get(&s.id).and_then(|x| file_for(&s.id, x, sample_rate)) {
                    s.path = p;
                }
            }
            // Regions zonder bron (take niet geladen) laten we weg: de plug-in zou ze niet kunnen lezen.
            let have: Vec<String> = a.model.sources.iter().filter(|s| s.path.exists()).map(|s| s.id.clone()).collect();
            a.model.sources.retain(|s| have.contains(&s.id));
            a.model.regions.retain(|r| have.contains(&r.source));
        }
    }
    Cow::Owned(out)
}

/// Het bestand van een take: zijn eigen (van schijf, alle kanalen gebruikt) of een float-wav in de tijdelijke map.
pub fn file_for(id: &str, s: &Sample, sample_rate: u32) -> Option<PathBuf> {
    if let Some(d) = &s.disk {
        if d.file_channels() == d.channels() {
            return Some(d.path().to_path_buf());
        }
    }
    let dir = std::env::temp_dir().join("ohmydaw-ara");
    std::fs::create_dir_all(&dir).ok()?;
    let safe: String = id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    let frames = s.frames();
    let ch = s.channel_count().clamp(1, 2);
    let path = dir.join(format!("{safe}-{frames}-{ch}-{sample_rate}.wav"));
    if path.exists() {
        return Some(path);
    }
    let mut tap = s.tap(true);
    let mut data = Vec::with_capacity(frames * ch * 4);
    for i in 0..frames {
        for c in 0..ch {
            data.extend_from_slice(&tap.get(c, i).to_le_bytes());
        }
    }
    let tmp = path.with_extension("part");
    std::fs::write(&tmp, wav_header(data.len(), ch as u16, sample_rate).into_iter().chain(data).collect::<Vec<u8>>()).ok()?;
    std::fs::rename(&tmp, &path).ok()?;
    Some(path)
}

fn wav_header(data: usize, ch: u16, sr: u32) -> Vec<u8> {
    let mut b = Vec::with_capacity(44);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&((36 + data) as u32).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&3u16.to_le_bytes());
    b.extend_from_slice(&ch.to_le_bytes());
    b.extend_from_slice(&sr.to_le_bytes());
    b.extend_from_slice(&(sr * 4 * ch as u32).to_le_bytes());
    b.extend_from_slice(&(4 * ch).to_le_bytes());
    b.extend_from_slice(&32u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&(data as u32).to_le_bytes());
    b
}
