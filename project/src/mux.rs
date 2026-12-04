//! Video-export (docs/videoexport.md): het beeld van een mp4 of mov ongewijzigd overnemen en de mix erbij zetten als
//! PCM in een QuickTime-bestand (.mov). Geen AAC (daar is een encoder voor nodig waarvan de licentie niet past, zie
//! docs/export.md) en geen ffmpeg in de app: een eigen schrijver van ISO-BMFF-boxen, alleen wat hiervoor nodig is.
//!
//! Hoe: de `moov` van het bronbestand wordt gelezen. Elk spoor dat geen geluid is (beeld, timecode) blijft zoals het
//! is; alleen de plekken van zijn chunks (`stco`/`co64`) veranderen, want die chunks worden byte voor byte naar de
//! nieuwe `mdat` gekopieerd. De geluidssporen van de bron vallen weg (de mix vervangt ze). Een nieuw geluidsspoor
//! `lpcm` (SoundDescription versie 2, little-endian, zoals QuickTime, Final Cut, Resolve en ffmpeg lezen) krijgt de
//! monsters uit de wav, in chunks van een seconde.

use std::fs::File;
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;

use crate::Result;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Een box: containers die we openen hebben kinderen, de rest blijft ruwe bytes.
#[derive(Debug, Clone)]
pub struct Bx {
    pub kind: [u8; 4],
    pub data: Vec<u8>,
    pub kids: Vec<Bx>,
}

const CONTAINERS: [&[u8; 4]; 5] = [b"moov", b"trak", b"mdia", b"minf", b"stbl"];

impl Bx {
    fn leaf(kind: &[u8; 4], data: Vec<u8>) -> Bx {
        Bx { kind: *kind, data, kids: vec![] }
    }
    fn container(kind: &[u8; 4], kids: Vec<Bx>) -> Bx {
        Bx { kind: *kind, data: vec![], kids }
    }
    fn is_container(&self) -> bool {
        CONTAINERS.contains(&&self.kind)
    }
    pub fn find(&self, kind: &[u8; 4]) -> Option<&Bx> {
        self.kids.iter().find(|b| &b.kind == kind)
    }
    fn find_mut(&mut self, kind: &[u8; 4]) -> Option<&mut Bx> {
        self.kids.iter_mut().find(|b| &b.kind == kind)
    }
    /// Een pad naar beneden: `["mdia", "minf", "stbl"]`.
    pub fn path(&self, p: &[&[u8; 4]]) -> Option<&Bx> {
        p.iter().try_fold(self, |b, k| b.find(k))
    }
    fn size(&self) -> u64 {
        let body = if self.is_container() { self.kids.iter().map(|k| k.size()).sum() } else { self.data.len() as u64 };
        8 + body
    }
    pub fn write(&self, out: &mut Vec<u8>) {
        out.extend_from_slice(&(self.size() as u32).to_be_bytes());
        out.extend_from_slice(&self.kind);
        if self.is_container() {
            for k in &self.kids {
                k.write(out);
            }
        } else {
            out.extend_from_slice(&self.data);
        }
    }
}

/// Boxen achter elkaar uit `buf`.
pub fn parse(buf: &[u8]) -> Result<Vec<Bx>> {
    let mut out = vec![];
    let mut i = 0usize;
    while i + 8 <= buf.len() {
        let mut size = u32::from_be_bytes(buf[i..i + 4].try_into().unwrap()) as u64;
        let kind: [u8; 4] = buf[i + 4..i + 8].try_into().unwrap();
        let mut head = 8u64;
        if size == 1 {
            if i + 16 > buf.len() {
                return Err("broken box".into());
            }
            size = u64::from_be_bytes(buf[i + 8..i + 16].try_into().unwrap());
            head = 16;
        } else if size == 0 {
            size = (buf.len() - i) as u64;
        }
        if size < head || i as u64 + size > buf.len() as u64 {
            return Err("broken box".into());
        }
        let body = &buf[i + head as usize..i + size as usize];
        let b = Bx { kind, data: vec![], kids: vec![] };
        let b = if b.is_container() { Bx::container(&kind, parse(body)?) } else { Bx::leaf(&kind, body.to_vec()) };
        out.push(b);
        i += size as usize;
    }
    Ok(out)
}

fn be32(b: &[u8], at: usize) -> Result<u32> {
    b.get(at..at + 4).map(|x| u32::from_be_bytes(x.try_into().unwrap())).ok_or_else(|| "short box".into())
}
fn be64(b: &[u8], at: usize) -> Result<u64> {
    b.get(at..at + 8).map(|x| u64::from_be_bytes(x.try_into().unwrap())).ok_or_else(|| "short box".into())
}

/// De bovenste boxen van een bestand: plek, grootte en soort, zonder de inhoud te lezen (een mdat kan gigabytes zijn).
fn top_level(f: &mut File) -> Result<Vec<(u64, u64, [u8; 4])>> {
    let len = f.metadata().map_err(err)?.len();
    let mut out = vec![];
    let mut at = 0u64;
    while at + 8 <= len {
        f.seek(SeekFrom::Start(at)).map_err(err)?;
        let mut h = [0u8; 16];
        f.read_exact(&mut h[..8]).map_err(err)?;
        let mut size = u32::from_be_bytes(h[0..4].try_into().unwrap()) as u64;
        let kind: [u8; 4] = h[4..8].try_into().unwrap();
        if size == 1 {
            f.read_exact(&mut h[8..16]).map_err(err)?;
            size = u64::from_be_bytes(h[8..16].try_into().unwrap());
        } else if size == 0 {
            size = len - at;
        }
        if size < 8 || at + size > len {
            return Err("broken file".into());
        }
        out.push((at, size, kind));
        at += size;
    }
    Ok(out)
}

/// De chunks van een spoor: (plek in het bestand, bytes), in volgorde.
pub fn chunks(stbl: &Bx) -> Result<Vec<(u64, u64)>> {
    let offsets: Vec<u64> = if let Some(b) = stbl.find(b"stco") {
        let n = be32(&b.data, 4)? as usize;
        (0..n).map(|i| be32(&b.data, 8 + 4 * i).map(|x| x as u64)).collect::<Result<_>>()?
    } else if let Some(b) = stbl.find(b"co64") {
        let n = be32(&b.data, 4)? as usize;
        (0..n).map(|i| be64(&b.data, 8 + 8 * i)).collect::<Result<_>>()?
    } else {
        return Err("no chunk offsets".into());
    };
    let stsz = stbl.find(b"stsz").ok_or("no stsz")?;
    let fixed = be32(&stsz.data, 4)? as u64;
    let count = be32(&stsz.data, 8)? as usize;
    let size_of = |i: usize| -> Result<u64> { if fixed != 0 { Ok(fixed) } else { be32(&stsz.data, 12 + 4 * i).map(|x| x as u64) } };
    let stsc = stbl.find(b"stsc").ok_or("no stsc")?;
    let entries = be32(&stsc.data, 4)? as usize;
    let mut runs = vec![];
    for e in 0..entries {
        runs.push((be32(&stsc.data, 8 + 12 * e)? as usize, be32(&stsc.data, 12 + 12 * e)? as usize));
    }
    let mut out = Vec::with_capacity(offsets.len());
    let mut sample = 0usize;
    for (c, off) in offsets.iter().enumerate() {
        let chunk = c + 1;
        let per = runs.iter().rev().find(|(first, _)| *first <= chunk).map(|r| r.1).unwrap_or(0);
        let mut bytes = 0u64;
        for _ in 0..per {
            if sample >= count {
                break;
            }
            bytes += size_of(sample)?;
            sample += 1;
        }
        out.push((*off, bytes));
    }
    Ok(out)
}

fn handler(trak: &Bx) -> Option<[u8; 4]> {
    let h = trak.path(&[b"mdia", b"hdlr"])?;
    h.data.get(8..12).map(|x| x.try_into().unwrap())
}

fn track_id(trak: &Bx) -> Result<u32> {
    let t = trak.find(b"tkhd").ok_or("no tkhd")?;
    be32(&t.data, if t.data.first() == Some(&1) { 20 } else { 12 })
}

/// Een wav: kanalen, samplerate, bits, float, en waar de monsters staan.
#[derive(Debug, Clone, PartialEq)]
pub struct Wav {
    pub channels: u32,
    pub rate: u32,
    pub bits: u32,
    pub float: bool,
    pub data_at: usize,
    pub data_len: usize,
}

pub fn read_wav(b: &[u8]) -> Result<Wav> {
    if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
        return Err("not a wav".into());
    }
    let mut i = 12;
    let mut fmt = None;
    while i + 8 <= b.len() {
        let id = &b[i..i + 4];
        let n = u32::from_le_bytes(b[i + 4..i + 8].try_into().unwrap()) as usize;
        let body = i + 8;
        if id == b"fmt " && body + 16 <= b.len() {
            let tag = u16::from_le_bytes(b[body..body + 2].try_into().unwrap());
            let ch = u16::from_le_bytes(b[body + 2..body + 4].try_into().unwrap()) as u32;
            let rate = u32::from_le_bytes(b[body + 4..body + 8].try_into().unwrap());
            let bits = u16::from_le_bytes(b[body + 14..body + 16].try_into().unwrap()) as u32;
            // 0xFFFE: het echte formaat staat in de eerste twee bytes van de sub-GUID.
            let tag = if tag == 0xFFFE && body + 26 <= b.len() { u16::from_le_bytes(b[body + 24..body + 26].try_into().unwrap()) } else { tag };
            fmt = Some((tag, ch, rate, bits));
        }
        if id == b"data" {
            let (tag, channels, rate, bits) = fmt.ok_or("no fmt")?;
            let float = tag == 3;
            if !(tag == 1 && matches!(bits, 16 | 24 | 32) || float && bits == 32) || channels == 0 || rate == 0 {
                return Err("unsupported wav".into());
            }
            let len = n.min(b.len() - body);
            let frame = (channels * bits / 8) as usize;
            return Ok(Wav { channels, rate, bits, float, data_at: body, data_len: len - len % frame });
        }
        i = body + n + (n & 1);
    }
    Err("no data".into())
}

/// De SoundDescription v2 van een `lpcm`-spoor (QuickTime File Format, "Sound Sample Description (Version 2)").
pub fn lpcm_entry(w: &Wav) -> Vec<u8> {
    let mut e = vec![];
    e.extend_from_slice(&[0; 6]);
    e.extend_from_slice(&1u16.to_be_bytes()); // data reference index
    e.extend_from_slice(&2u16.to_be_bytes()); // versie
    e.extend_from_slice(&0u16.to_be_bytes()); // revisie
    e.extend_from_slice(&0u32.to_be_bytes()); // vendor
    e.extend_from_slice(&3u16.to_be_bytes());
    e.extend_from_slice(&16u16.to_be_bytes());
    e.extend_from_slice(&(-2i16).to_be_bytes());
    e.extend_from_slice(&0u16.to_be_bytes());
    e.extend_from_slice(&65536u32.to_be_bytes());
    e.extend_from_slice(&72u32.to_be_bytes()); // sizeOfStructOnly
    e.extend_from_slice(&(w.rate as f64).to_be_bytes());
    e.extend_from_slice(&w.channels.to_be_bytes());
    e.extend_from_slice(&0x7F00_0000u32.to_be_bytes());
    e.extend_from_slice(&w.bits.to_be_bytes());
    // Little-endian, packed; float of signed integer.
    let flags: u32 = if w.float { 0x1 | 0x8 } else { 0x4 | 0x8 };
    e.extend_from_slice(&flags.to_be_bytes());
    e.extend_from_slice(&(w.channels * w.bits / 8).to_be_bytes());
    e.extend_from_slice(&1u32.to_be_bytes());
    let mut stsd = vec![0, 0, 0, 0];
    stsd.extend_from_slice(&1u32.to_be_bytes());
    stsd.extend_from_slice(&((8 + e.len()) as u32).to_be_bytes());
    stsd.extend_from_slice(b"lpcm");
    stsd.extend_from_slice(&e);
    stsd
}

fn full(v: u8, flags: u32) -> Vec<u8> {
    let mut d = vec![v];
    d.extend_from_slice(&flags.to_be_bytes()[1..]);
    d
}

fn co64(offsets: &[u64]) -> Bx {
    let mut d = full(0, 0);
    d.extend_from_slice(&(offsets.len() as u32).to_be_bytes());
    for o in offsets {
        d.extend_from_slice(&o.to_be_bytes());
    }
    Bx::leaf(b"co64", d)
}

const MATRIX: [u32; 9] = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x4000_0000];

/// Het geluidsspoor: `frames` monsters per kanaal op `w.rate`, in chunks van `per` frames vanaf `offsets`.
fn sound_trak(id: u32, w: &Wav, frames: u64, movie_ts: u32, per: u64, offsets: &[u64]) -> Bx {
    let movie_dur = frames * movie_ts as u64 / w.rate as u64;
    let mut tkhd = full(1, 0x7);
    tkhd.extend_from_slice(&0u64.to_be_bytes());
    tkhd.extend_from_slice(&0u64.to_be_bytes());
    tkhd.extend_from_slice(&id.to_be_bytes());
    tkhd.extend_from_slice(&0u32.to_be_bytes());
    tkhd.extend_from_slice(&movie_dur.to_be_bytes());
    tkhd.extend_from_slice(&[0; 8]);
    tkhd.extend_from_slice(&0u16.to_be_bytes()); // layer
    tkhd.extend_from_slice(&0u16.to_be_bytes()); // alternate group
    tkhd.extend_from_slice(&0x0100u16.to_be_bytes()); // volume 1.0
    tkhd.extend_from_slice(&[0; 2]);
    for m in MATRIX {
        tkhd.extend_from_slice(&m.to_be_bytes());
    }
    tkhd.extend_from_slice(&[0; 8]); // breedte, hoogte
    let mut mdhd = full(1, 0);
    mdhd.extend_from_slice(&0u64.to_be_bytes());
    mdhd.extend_from_slice(&0u64.to_be_bytes());
    mdhd.extend_from_slice(&w.rate.to_be_bytes());
    mdhd.extend_from_slice(&frames.to_be_bytes());
    mdhd.extend_from_slice(&0x55C4u16.to_be_bytes()); // und
    mdhd.extend_from_slice(&0u16.to_be_bytes());
    let hdlr = |ctype: &[u8; 4], sub: &[u8; 4], name: &str| {
        let mut d = full(0, 0);
        d.extend_from_slice(ctype);
        d.extend_from_slice(sub);
        d.extend_from_slice(&[0; 12]);
        d.push(name.len() as u8);
        d.extend_from_slice(name.as_bytes());
        Bx::leaf(b"hdlr", d)
    };
    let mut smhd = full(0, 0);
    smhd.extend_from_slice(&[0; 4]);
    let mut dref = full(0, 0);
    dref.extend_from_slice(&1u32.to_be_bytes());
    dref.extend_from_slice(&12u32.to_be_bytes());
    dref.extend_from_slice(b"alis");
    dref.extend_from_slice(&full(0, 1));
    let mut dinf_data = vec![];
    Bx::leaf(b"dref", dref).write(&mut dinf_data);
    let mut stts = full(0, 0);
    stts.extend_from_slice(&1u32.to_be_bytes());
    stts.extend_from_slice(&(frames as u32).to_be_bytes());
    stts.extend_from_slice(&1u32.to_be_bytes());
    let mut stsc = full(0, 0);
    let last = frames - per * (offsets.len() as u64 - 1);
    let runs: Vec<(u32, u32)> = if last == per || offsets.len() == 1 { vec![(1, last as u32)] } else { vec![(1, per as u32), (offsets.len() as u32, last as u32)] };
    stsc.extend_from_slice(&(runs.len() as u32).to_be_bytes());
    for (first, n) in runs {
        stsc.extend_from_slice(&first.to_be_bytes());
        stsc.extend_from_slice(&n.to_be_bytes());
        stsc.extend_from_slice(&1u32.to_be_bytes());
    }
    let mut stsz = full(0, 0);
    stsz.extend_from_slice(&(w.channels * w.bits / 8).to_be_bytes());
    stsz.extend_from_slice(&(frames as u32).to_be_bytes());
    let stbl = Bx::container(
        b"stbl",
        vec![Bx::leaf(b"stsd", lpcm_entry(w)), Bx::leaf(b"stts", stts), Bx::leaf(b"stsc", stsc), Bx::leaf(b"stsz", stsz), co64(offsets)],
    );
    let minf = Bx::container(b"minf", vec![Bx::leaf(b"smhd", smhd), hdlr(b"dhlr", b"alis", "DataHandler"), Bx::leaf(b"dinf", dinf_data), stbl]);
    let mdia = Bx::container(b"mdia", vec![Bx::leaf(b"mdhd", mdhd), hdlr(b"mhlr", b"soun", "SoundHandler"), minf]);
    Bx::container(b"trak", vec![Bx::leaf(b"tkhd", tkhd), mdia])
}

/// Hoeveel van het bronbestand wordt gekopieerd, en hoe lang het geluid is: voor de voortgang en de controle.
#[derive(Debug, Clone, PartialEq)]
pub struct Muxed {
    pub video_bytes: u64,
    pub audio_frames: u64,
    pub tracks: usize,
}

/// `video` (mp4 of mov) plus de monsters van `wav` naar `out` (.mov). Eerst naar een tijdelijk bestand ernaast, dan
/// hernoemen: er staat nooit een half bestand.
pub fn mux(video: &Path, wav: &[u8], out: &Path) -> Result<Muxed> {
    let w = read_wav(wav)?;
    let frame = (w.channels * w.bits / 8) as u64;
    let frames = w.data_len as u64 / frame;
    if frames == 0 {
        return Err("no sound".into());
    }
    let mut src = File::open(video).map_err(err)?;
    let tops = top_level(&mut src)?;
    if tops.iter().any(|t| &t.2 == b"moof") {
        return Err("fragmented video is not supported".into());
    }
    let (mo, ms, _) = *tops.iter().find(|t| &t.2 == b"moov").ok_or("no moov")?;
    let mut buf = vec![0u8; ms as usize];
    src.seek(SeekFrom::Start(mo)).map_err(err)?;
    src.read_exact(&mut buf).map_err(err)?;
    let mut moov = parse(&buf)?.into_iter().next().ok_or("no moov")?;
    let mvhd = moov.find(b"mvhd").ok_or("no mvhd")?.data.clone();
    let v1 = mvhd.first() == Some(&1);
    let movie_ts = be32(&mvhd, if v1 { 20 } else { 12 })?;
    if movie_ts == 0 {
        return Err("bad timescale".into());
    }
    let mut max_id = 0;
    for t in moov.kids.iter().filter(|k| &k.kind == b"trak") {
        max_id = max_id.max(track_id(t)?);
    }
    // Alleen sporen die geen geluid zijn.
    moov.kids.retain(|k| &k.kind != b"trak" || handler(k) != Some(*b"soun"));
    let kept: Vec<Vec<(u64, u64)>> = moov
        .kids
        .iter()
        .filter(|k| &k.kind == b"trak")
        .map(|t| t.path(&[b"mdia", b"minf", b"stbl"]).ok_or_else(|| "no stbl".to_string()).and_then(chunks))
        .collect::<Result<_>>()?;

    let tmp = out.with_extension("mov.tmp");
    let res = (|| -> Result<Muxed> {
        let mut o = BufWriter::with_capacity(1 << 20, File::create(&tmp).map_err(err)?);
        let mut pos = 0u64;
        let put = |o: &mut BufWriter<File>, b: &[u8], pos: &mut u64| -> Result<()> {
            o.write_all(b).map_err(err)?;
            *pos += b.len() as u64;
            Ok(())
        };
        let mut ftyp = b"qt  ".to_vec();
        ftyp.extend_from_slice(&0x0200u32.to_be_bytes());
        ftyp.extend_from_slice(b"qt  ");
        let mut head = vec![];
        Bx::leaf(b"ftyp", ftyp).write(&mut head);
        put(&mut o, &head, &mut pos)?;
        // mdat met een 64-bits grootte, achteraf ingevuld.
        let mdat_at = pos;
        let mut mh = 1u32.to_be_bytes().to_vec();
        mh.extend_from_slice(b"mdat");
        mh.extend_from_slice(&0u64.to_be_bytes());
        put(&mut o, &mh, &mut pos)?;
        let mut video_bytes = 0u64;
        let mut new_offsets: Vec<Vec<u64>> = vec![];
        let mut copy = vec![0u8; 1 << 20];
        for list in &kept {
            let mut offs = Vec::with_capacity(list.len());
            for &(at, n) in list {
                offs.push(pos);
                src.seek(SeekFrom::Start(at)).map_err(err)?;
                let mut left = n;
                while left > 0 {
                    let k = left.min(copy.len() as u64) as usize;
                    src.read_exact(&mut copy[..k]).map_err(err)?;
                    put(&mut o, &copy[..k], &mut pos)?;
                    left -= k as u64;
                }
                video_bytes += n;
            }
            new_offsets.push(offs);
        }
        // Het geluid: chunks van een seconde.
        let per = w.rate as u64;
        let mut aoffs = vec![];
        let data = &wav[w.data_at..w.data_at + w.data_len];
        for c in data.chunks((per * frame) as usize) {
            aoffs.push(pos);
            put(&mut o, c, &mut pos)?;
        }
        let mdat_size = pos - mdat_at;
        // De nieuwe plekken in de sporen die bleven.
        let mut i = 0;
        for t in moov.kids.iter_mut().filter(|k| &k.kind == b"trak") {
            let stbl = t.find_mut(b"mdia").and_then(|m| m.find_mut(b"minf")).and_then(|m| m.find_mut(b"stbl")).ok_or("no stbl")?;
            stbl.kids.retain(|k| &k.kind != b"stco" && &k.kind != b"co64");
            stbl.kids.push(co64(&new_offsets[i]));
            i += 1;
        }
        let id = max_id + 1;
        let audio = sound_trak(id, &w, frames, movie_ts, per, &aoffs);
        // mvhd: de lengte (het langste van beeld en geluid) en het volgende spoornummer.
        let adur = frames * movie_ts as u64 / w.rate as u64;
        let mv = moov.find_mut(b"mvhd").unwrap();
        if v1 {
            let d = be64(&mv.data, 24)?.max(adur);
            mv.data[24..32].copy_from_slice(&d.to_be_bytes());
        } else {
            let d = (be32(&mv.data, 16)? as u64).max(adur).min(u32::MAX as u64) as u32;
            mv.data[16..20].copy_from_slice(&d.to_be_bytes());
        }
        let n = mv.data.len();
        mv.data[n - 4..].copy_from_slice(&(id + 1).to_be_bytes());
        let at = moov.kids.iter().rposition(|k| &k.kind == b"trak").map(|p| p + 1).unwrap_or(moov.kids.len());
        moov.kids.insert(at, audio);
        let mut mb = vec![];
        moov.write(&mut mb);
        put(&mut o, &mb, &mut pos)?;
        o.flush().map_err(err)?;
        let mut f = o.into_inner().map_err(err)?;
        f.seek(SeekFrom::Start(mdat_at + 8)).map_err(err)?;
        f.write_all(&mdat_size.to_be_bytes()).map_err(err)?;
        f.sync_all().map_err(err)?;
        Ok(Muxed { video_bytes, audio_frames: frames, tracks: kept.len() + 1 })
    })();
    match res {
        Ok(m) => {
            std::fs::rename(&tmp, out).map_err(err)?;
            Ok(m)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Een bestand lezen als boxen tot op het niveau van de sporen (voor de tests).
pub fn read_moov(file: &Path) -> Result<Bx> {
    let mut f = File::open(file).map_err(err)?;
    let tops = top_level(&mut f)?;
    let (mo, ms, _) = *tops.iter().find(|t| &t.2 == b"moov").ok_or("no moov")?;
    let mut buf = vec![0u8; ms as usize];
    f.seek(SeekFrom::Start(mo)).map_err(err)?;
    f.read_exact(&mut buf).map_err(err)?;
    parse(&buf)?.into_iter().next().ok_or_else(|| "no moov".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bx(kind: &[u8; 4], data: Vec<u8>) -> Bx {
        Bx::leaf(kind, data)
    }
    fn table(kind: &[u8; 4], rows: &[&[u32]]) -> Bx {
        let mut d = full(0, 0);
        d.extend_from_slice(&(rows.len() as u32).to_be_bytes());
        for r in rows {
            for x in *r {
                d.extend_from_slice(&x.to_be_bytes());
            }
        }
        bx(kind, d)
    }
    fn trak(id: u32, handler: &[u8; 4], sizes: &[u32], runs: &[&[u32]], offs: &[u32]) -> Bx {
        let mut tkhd = full(0, 3);
        tkhd.extend_from_slice(&[0; 8]);
        tkhd.extend_from_slice(&id.to_be_bytes());
        tkhd.extend_from_slice(&[0; 68]);
        let mut hd = full(0, 0);
        hd.extend_from_slice(b"mhlr");
        hd.extend_from_slice(handler);
        hd.extend_from_slice(&[0; 13]);
        let mut stsz = full(0, 0);
        stsz.extend_from_slice(&0u32.to_be_bytes());
        stsz.extend_from_slice(&(sizes.len() as u32).to_be_bytes());
        for s in sizes {
            stsz.extend_from_slice(&s.to_be_bytes());
        }
        let stbl = Bx::container(b"stbl", vec![bx(b"stsd", full(0, 0)), table(b"stsc", runs), bx(b"stsz", stsz), table(b"stco", &offs.iter().map(std::slice::from_ref).collect::<Vec<_>>())]);
        Bx::container(b"trak", vec![bx(b"tkhd", tkhd), Bx::container(b"mdia", vec![bx(b"hdlr", hd), Bx::container(b"minf", vec![stbl])])])
    }

    /// Een klein bronbestand: beeld in twee chunks (5 + 3 bytes, dan 2), geluid in één chunk ertussen, timecode (tmcd).
    fn source(dir: &Path) -> std::path::PathBuf {
        let ftyp = {
            let mut v = vec![];
            bx(b"ftyp", b"isom\0\0\x02\0isom".to_vec()).write(&mut v);
            v
        };
        let mdat_start = ftyp.len() as u32 + 8;
        let payload = b"AAAAABBBSSSSCCT".to_vec();
        let o = |k: u32| mdat_start + k;
        let mut mvhd = full(0, 0);
        mvhd.extend_from_slice(&[0; 8]);
        mvhd.extend_from_slice(&1000u32.to_be_bytes());
        mvhd.extend_from_slice(&3000u32.to_be_bytes());
        mvhd.extend_from_slice(&[0; 76]);
        mvhd.extend_from_slice(&4u32.to_be_bytes());
        let moov = Bx::container(
            b"moov",
            vec![
                bx(b"mvhd", mvhd),
                trak(1, b"vide", &[5, 3, 2], &[&[1, 2, 1], &[2, 1, 1]], &[o(0), o(12)]),
                trak(2, b"soun", &[4], &[&[1, 1, 1]], &[o(8)]),
                trak(3, b"tmcd", &[1], &[&[1, 1, 1]], &[o(14)]),
            ],
        );
        let mut file = ftyp;
        bx(b"mdat", payload).write(&mut file);
        moov.write(&mut file);
        let p = dir.join("in.mp4");
        std::fs::write(&p, file).unwrap();
        p
    }

    fn wav16(frames: &[[i16; 2]]) -> Vec<u8> {
        let mut d = vec![];
        for f in frames {
            d.extend_from_slice(&f[0].to_le_bytes());
            d.extend_from_slice(&f[1].to_le_bytes());
        }
        let mut w = b"RIFF".to_vec();
        w.extend_from_slice(&(36 + d.len() as u32).to_le_bytes());
        w.extend_from_slice(b"WAVEfmt ");
        w.extend_from_slice(&16u32.to_le_bytes());
        w.extend_from_slice(&1u16.to_le_bytes());
        w.extend_from_slice(&2u16.to_le_bytes());
        w.extend_from_slice(&48000u32.to_le_bytes());
        w.extend_from_slice(&(48000u32 * 4).to_le_bytes());
        w.extend_from_slice(&4u16.to_le_bytes());
        w.extend_from_slice(&16u16.to_le_bytes());
        w.extend_from_slice(b"data");
        w.extend_from_slice(&(d.len() as u32).to_le_bytes());
        w.extend_from_slice(&d);
        w
    }

    fn tmp(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("ohmydaw-mux-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn beeld_byte_voor_byte_en_het_geluid_erbij() {
        let d = tmp("klein");
        let src = source(&d);
        let out = d.join("out.mov");
        let w = wav16(&[[1, -1], [2, -2], [3, -3]]);
        let m = mux(&src, &w, &out).unwrap();
        assert_eq!(m, Muxed { video_bytes: 8 + 2 + 1, audio_frames: 3, tracks: 3 });
        let bytes = std::fs::read(&out).unwrap();
        assert_eq!(&bytes[4..12], b"ftypqt  ");
        let moov = read_moov(&out).unwrap();
        let traks: Vec<&Bx> = moov.kids.iter().filter(|k| &k.kind == b"trak").collect();
        assert_eq!(traks.iter().map(|t| handler(t).unwrap()).collect::<Vec<_>>(), [*b"vide", *b"tmcd", *b"soun"], "het geluid van de bron is weg");
        assert_eq!(traks.iter().map(|t| track_id(t).unwrap()).collect::<Vec<_>>(), [1, 3, 4]);
        let at = |t: &Bx| chunks(t.path(&[b"mdia", b"minf", b"stbl"]).unwrap()).unwrap();
        let get = |(o, n): (u64, u64)| bytes[o as usize..(o + n) as usize].to_vec();
        let v = at(traks[0]);
        assert_eq!(v.iter().map(|c| get(*c)).collect::<Vec<_>>(), [b"AAAAABBB".to_vec(), b"CC".to_vec()]);
        assert_eq!(at(traks[1]).iter().map(|c| get(*c)).collect::<Vec<_>>(), [b"T".to_vec()]);
        let a = at(traks[2]);
        assert_eq!(a.len(), 1);
        assert_eq!(get(a[0]), &w[44..], "de monsters van de wav, ongewijzigd");
        // mvhd: volgende spoor 5, lengte blijft 3000 (het geluid is 3 / 48000 s).
        let mv = &moov.find(b"mvhd").unwrap().data;
        assert_eq!(be32(mv, mv.len() - 4).unwrap(), 5);
        assert_eq!(be32(mv, 16).unwrap(), 3000);
        // De beschrijving: lpcm v2, 48000, 2 kanalen, 16 bit, signed integer packed, 4 bytes per frame.
        let stsd = &traks[2].path(&[b"mdia", b"minf", b"stbl", b"stsd"]).unwrap().data;
        assert_eq!(&stsd[12..16], b"lpcm");
        assert_eq!(f64::from_be_bytes(stsd[48..56].try_into().unwrap()), 48000.0);
        assert_eq!([be32(stsd, 56).unwrap(), be32(stsd, 64).unwrap(), be32(stsd, 68).unwrap(), be32(stsd, 72).unwrap()], [2, 16, 0xC, 4]);
        assert!(!d.join("out.mov.tmp").exists());
    }

    #[test]
    fn fouten_laten_niets_achter() {
        let d = tmp("fout");
        let src = source(&d);
        assert!(mux(&src, b"geen wav", &d.join("x.mov")).is_err());
        assert!(mux(&d.join("weg.mp4"), &wav16(&[[0, 0]]), &d.join("y.mov")).is_err());
        assert!(!d.join("x.mov").exists() && !d.join("y.mov").exists() && !d.join("y.mov.tmp").exists());
    }

    #[test]
    fn wav_lezen() {
        let w = read_wav(&wav16(&[[1, 2], [3, 4]])).unwrap();
        assert_eq!(w, Wav { channels: 2, rate: 48000, bits: 16, float: false, data_at: 44, data_len: 8 });
        assert!(read_wav(b"RIFF\0\0\0\0WAVE").is_err());
    }

    /// Met een echt bestand van ffmpeg (als het er is): beeldpakketjes gelijk aan de bron, geluid monster voor monster.
    #[test]
    fn met_ffmpeg_nagelopen() {
        if std::process::Command::new("ffmpeg").arg("-version").output().is_err() {
            eprintln!("geen ffmpeg: overgeslagen");
            return;
        }
        let d = tmp("ffmpeg");
        let run = |args: &[&str]| {
            let o = std::process::Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).output().unwrap();
            assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
            o.stdout
        };
        let src = d.join("in.mp4");
        run(&["-f", "lavfi", "-i", "testsrc=size=160x120:rate=25:duration=2", "-f", "lavfi", "-i", "sine=f=330:d=2", "-c:v", "libx264", "-g", "10", "-c:a", "aac", "-shortest", src.to_str().unwrap()]);
        let wav = d.join("mix.wav");
        run(&["-f", "lavfi", "-i", "sine=f=440:d=2:sample_rate=48000", "-ac", "2", "-c:a", "pcm_s24le", wav.to_str().unwrap()]);
        let out = d.join("out.mov");
        mux(&src, &std::fs::read(&wav).unwrap(), &out).unwrap();
        let pkts = |f: &Path| {
            let s = String::from_utf8(run(&["-i", f.to_str().unwrap(), "-map", "0:v", "-c", "copy", "-f", "framemd5", "-"])).unwrap();
            s.lines().filter(|l| !l.starts_with('#')).map(|l| l.rsplit(',').next().unwrap().trim().to_string()).collect::<Vec<_>>()
        };
        let a = pkts(&src);
        assert_eq!(a.len(), 50);
        assert_eq!(pkts(&out), a, "elk beeldpakketje gelijk");
        let pcm = |f: &Path| run(&["-i", f.to_str().unwrap(), "-map", "0:a", "-f", "s24le", "-"]);
        assert_eq!(pcm(&out), pcm(&wav), "geluid monster voor monster");
        let probe = std::process::Command::new("ffprobe").args(["-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", out.to_str().unwrap()]).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&probe.stdout).split_whitespace().collect::<Vec<_>>(), ["h264", "pcm_s24le"]);
    }
}
