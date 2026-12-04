//! Een ARA-document in het hostproces (docs/ara.md): bronnen (wav-bestanden die we zelf lezen), per region een audio
//! modification en een playback region, de muzikale context (tempo en maatsoort) en het archief. Los van het
//! plug-informaat: wie een `ARAFactory` heeft maakt een `Document`, en bindt daarna de plug-in-instantie zelf
//! (CLAP: `bind_clap`) en geeft het resultaat aan `attach`.

use super::api::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::{c_void, CStr, CString};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

/// Een bron: een take als wav-bestand.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SourceSpec {
    /// Blijft gelijk over sessies (de take-id): zo vindt een archief zijn bron terug.
    pub id: String,
    pub name: String,
    pub path: PathBuf,
}

/// Een region van het spoor: waar hij klinkt en welk stuk van de bron.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RegionSpec {
    pub id: String,
    pub source: String,
    #[serde(default)]
    pub name: String,
    /// Op de tijdlijn, in seconden.
    pub start: f64,
    pub duration: f64,
    /// In de bron, in seconden.
    pub offset: f64,
}

/// Het hele model van één spoor.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    #[serde(default)]
    pub name: String,
    pub sources: Vec<SourceSpec>,
    pub regions: Vec<RegionSpec>,
    /// (seconde, kwartnoot) per punt; minstens twee, anders 120 bpm.
    #[serde(default)]
    pub tempo: Vec<(f64, f64)>,
    /// (teller, noemer, kwartnoot).
    #[serde(default)]
    pub signatures: Vec<(i32, i32, f64)>,
}

/// Een wav-bestand in het geheugen gemapt (PCM 16/24/32 of float 32/64).
pub struct Audio {
    map: memmap2::Mmap,
    data: usize,
    pub frames: i64,
    pub channels: u32,
    pub rate: f64,
    format: u16,
    bits: u16,
}

impl Audio {
    pub fn open(path: &std::path::Path) -> Result<Audio, String> {
        let f = std::fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
        let map = unsafe { memmap2::Mmap::map(&f) }.map_err(|e| e.to_string())?;
        if map.len() < 12 || (&map[0..4] != b"RIFF" && &map[0..4] != b"RF64") || &map[8..12] != b"WAVE" {
            return Err(format!("{}: no wav", path.display()));
        }
        let (mut pos, mut fmt, mut data) = (12usize, None, None);
        while pos + 8 <= map.len() {
            let id = &map[pos..pos + 4];
            let mut len = u32::from_le_bytes(map[pos + 4..pos + 8].try_into().unwrap()) as usize;
            if id == b"data" {
                if len == 0xFFFF_FFFF || pos + 8 + len > map.len() {
                    len = map.len() - pos - 8;
                }
                data = Some((pos + 8, len));
                break;
            }
            if id == b"fmt " && pos + 24 <= map.len() {
                let b = &map[pos + 8..];
                let mut format = u16::from_le_bytes([b[0], b[1]]);
                let channels = u16::from_le_bytes([b[2], b[3]]);
                let rate = u32::from_le_bytes([b[4], b[5], b[6], b[7]]);
                let bits = u16::from_le_bytes([b[14], b[15]]);
                if format == 0xFFFE && len >= 26 {
                    format = u16::from_le_bytes([b[24], b[25]]);
                }
                fmt = Some((format, channels, rate, bits));
            }
            pos += 8 + len + (len & 1);
        }
        let (format, channels, rate, bits) = fmt.ok_or("wav without fmt")?;
        let (data, len) = data.ok_or("wav without data")?;
        if !matches!((format, bits), (1, 16) | (1, 24) | (1, 32) | (3, 32) | (3, 64)) || channels == 0 {
            return Err(format!("wav format {format}/{bits} not supported"));
        }
        let frame = channels as usize * bits as usize / 8;
        Ok(Audio { map, data, frames: (len / frame) as i64, channels: channels as u32, rate: rate as f64, format, bits })
    }

    /// Monster `i` van kanaal `c`, als f64 (-1 tot 1).
    #[inline]
    pub fn sample(&self, i: i64, c: u32) -> f64 {
        let bytes = self.bits as usize / 8;
        let at = self.data + (i as usize * self.channels as usize + c as usize) * bytes;
        let b = &self.map[at..at + bytes];
        match (self.format, self.bits) {
            (3, 32) => f32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64,
            (3, 64) => f64::from_le_bytes(b.try_into().unwrap()),
            (1, 16) => i16::from_le_bytes([b[0], b[1]]) as f64 / 32768.0,
            (1, 24) => (i32::from_le_bytes([0, b[0], b[1], b[2]]) >> 8) as f64 / 8_388_608.0,
            _ => i32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64 / 2_147_483_648.0,
        }
    }
}

/// Wat de plug-in over een bron vraagt (host ref van de bron).
struct Source {
    spec: SourceSpec,
    audio: Audio,
    name: CString,
    pid: CString,
    aref: Ref,
}
struct Region {
    spec: RegionSpec,
    name: CString,
    _pid: CString,
    modification: Ref,
    playback: Ref,
    /// Host refs: een vast adres per region (de Box), zodat meldingen van de plug-in een region aanwijzen.
    _host: Box<u8>,
}
/// Een audio reader van de plug-in.
struct Reader {
    source: *const Source,
    wide: bool,
}
/// Een content reader van de host (tempo of maatsoort).
enum Content {
    Tempo(Vec<ARAContentTempoEntry>),
    Signatures(Vec<ARAContentBarSignature>),
}

/// Gedeeld met de callbacks: tempo, maatsoort, archief, meldingen.
struct Shared {
    tempo: Mutex<Vec<ARAContentTempoEntry>>,
    signatures: Mutex<Vec<ARAContentBarSignature>>,
    /// Het archief dat de plug-in nu leest of schrijft.
    archive: Mutex<Vec<u8>>,
    archive_id: Mutex<CString>,
    /// Aantal analyses dat klaar is en hoe vaak de plug-in zei dat iets veranderde (voor de status).
    analyzed: AtomicU32,
    changed: AtomicU32,
}

/// Een instantie van de plug-in die aan dit document hangt.
#[derive(Clone, Copy)]
pub struct Binding {
    pub ext: *const ARAPlugInExtensionInstance,
}

pub struct Document {
    factory: *const ARAFactory,
    dc: Ref,
    iface: *const ARADocumentControllerInterface,
    shared: Box<Shared>,
    host: Box<ARADocumentControllerHostInstance>,
    context: Ref,
    context_host: Box<u8>,
    sequence: Ref,
    sequence_host: Box<u8>,
    sources: HashMap<String, Box<Source>>,
    regions: HashMap<String, Region>,
    bindings: Vec<Binding>,
    _names: Vec<CString>,
}

// De plug-in mag zijn document controller alleen vanaf één thread gebruiken (de host-thread); het document verhuist
// nooit tussen threads tijdens een aanroep.
unsafe impl Send for Document {}

static AUDIO_ACCESS: ARAAudioAccessControllerInterface = ARAAudioAccessControllerInterface {
    structSize: std::mem::size_of::<ARAAudioAccessControllerInterface>(),
    createAudioReaderForSource: create_reader,
    readAudioSamples: read_samples,
    destroyAudioReader: destroy_reader,
};
static ARCHIVING: ARAArchivingControllerInterface = ARAArchivingControllerInterface {
    structSize: std::mem::size_of::<ARAArchivingControllerInterface>(),
    getArchiveSize: archive_size,
    readBytesFromArchive: archive_read,
    writeBytesToArchive: archive_write,
    notifyDocumentArchivingProgress: progress,
    notifyDocumentUnarchivingProgress: progress,
    getDocumentArchiveID: archive_id,
};
static CONTENT: ARAContentAccessControllerInterface = ARAContentAccessControllerInterface {
    structSize: std::mem::size_of::<ARAContentAccessControllerInterface>(),
    isMusicalContextContentAvailable: context_available,
    getMusicalContextContentGrade: context_grade,
    createMusicalContextContentReader: context_reader,
    isAudioSourceContentAvailable: source_available,
    getAudioSourceContentGrade: source_grade,
    createAudioSourceContentReader: source_reader,
    getContentReaderEventCount: reader_count,
    getContentReaderDataForEvent: reader_event,
    destroyContentReader: reader_destroy,
};
static MODEL_UPDATE: ARAModelUpdateControllerInterface = ARAModelUpdateControllerInterface {
    structSize: std::mem::size_of::<ARAModelUpdateControllerInterface>(),
    notifyAudioSourceAnalysisProgress: analysis_progress,
    notifyAudioSourceContentChanged: content_changed,
    notifyAudioModificationContentChanged: content_changed,
    notifyPlaybackRegionContentChanged: content_changed,
    notifyDocumentDataChanged: document_changed,
};

unsafe extern "C" fn create_reader(_c: HostRef, source: HostRef, wide: ARABool) -> HostRef {
    Box::into_raw(Box::new(Reader { source: source as *const Source, wide: wide != 0 })) as HostRef
}
unsafe extern "C" fn destroy_reader(_c: HostRef, reader: HostRef) {
    if !reader.is_null() {
        drop(unsafe { Box::from_raw(reader as *mut Reader) });
    }
}
/// Mag vanaf elke thread: alleen lezen uit de gemapte bron.
unsafe extern "C" fn read_samples(_c: HostRef, reader: HostRef, pos: i64, count: i64, buffers: *const *mut c_void) -> ARABool {
    let r = unsafe { &*(reader as *const Reader) };
    let src = unsafe { &*r.source };
    let a = &src.audio;
    let ok = pos >= 0 && count >= 0 && pos + count <= a.frames;
    for c in 0..a.channels {
        let buf = unsafe { *buffers.add(c as usize) };
        for i in 0..count.max(0) {
            let v = if ok { a.sample(pos + i, c) } else { 0.0 };
            unsafe {
                if r.wide {
                    *(buf as *mut f64).add(i as usize) = v;
                } else {
                    *(buf as *mut f32).add(i as usize) = v as f32;
                }
            }
        }
    }
    if ok { TRUE } else { FALSE }
}

unsafe extern "C" fn archive_size(c: HostRef, _r: HostRef) -> ARASize {
    unsafe { &*(c as *const Shared) }.archive.lock().unwrap().len()
}
unsafe extern "C" fn archive_read(c: HostRef, _r: HostRef, at: ARASize, len: ARASize, out: *mut u8) -> ARABool {
    let a = unsafe { &*(c as *const Shared) }.archive.lock().unwrap();
    if at + len > a.len() {
        return FALSE;
    }
    unsafe { std::ptr::copy_nonoverlapping(a.as_ptr().add(at), out, len) };
    TRUE
}
unsafe extern "C" fn archive_write(c: HostRef, _w: HostRef, at: ARASize, len: ARASize, bytes: *const u8) -> ARABool {
    let mut a = unsafe { &*(c as *const Shared) }.archive.lock().unwrap();
    if a.len() < at + len {
        a.resize(at + len, 0);
    }
    unsafe { std::ptr::copy_nonoverlapping(bytes, a.as_mut_ptr().add(at), len) };
    TRUE
}
unsafe extern "C" fn progress(_c: HostRef, _v: f32) {}
unsafe extern "C" fn archive_id(c: HostRef, _r: HostRef) -> ARAPersistentID {
    unsafe { &*(c as *const Shared) }.archive_id.lock().unwrap().as_ptr()
}

unsafe extern "C" fn context_available(_c: HostRef, _m: HostRef, t: ARAContentType) -> ARABool {
    if t == CONTENT_TEMPO || t == CONTENT_BAR_SIGNATURES { TRUE } else { FALSE }
}
unsafe extern "C" fn context_grade(_c: HostRef, _m: HostRef, t: ARAContentType) -> ARAContentGrade {
    if t == CONTENT_TEMPO || t == CONTENT_BAR_SIGNATURES { GRADE_ADJUSTED } else { GRADE_INITIAL }
}
unsafe extern "C" fn context_reader(c: HostRef, _m: HostRef, t: ARAContentType, _range: *const ARAContentTimeRange) -> HostRef {
    let s = unsafe { &*(c as *const Shared) };
    let content = match t {
        CONTENT_TEMPO => Content::Tempo(s.tempo.lock().unwrap().clone()),
        CONTENT_BAR_SIGNATURES => Content::Signatures(s.signatures.lock().unwrap().clone()),
        _ => return std::ptr::null_mut(),
    };
    Box::into_raw(Box::new(content)) as HostRef
}
unsafe extern "C" fn source_available(_c: HostRef, _s: HostRef, _t: ARAContentType) -> ARABool {
    FALSE
}
unsafe extern "C" fn source_grade(_c: HostRef, _s: HostRef, _t: ARAContentType) -> ARAContentGrade {
    GRADE_INITIAL
}
unsafe extern "C" fn source_reader(_c: HostRef, _s: HostRef, _t: ARAContentType, _r: *const ARAContentTimeRange) -> HostRef {
    std::ptr::null_mut()
}
unsafe extern "C" fn reader_count(_c: HostRef, r: HostRef) -> i32 {
    match unsafe { &*(r as *const Content) } {
        Content::Tempo(v) => v.len() as i32,
        Content::Signatures(v) => v.len() as i32,
    }
}
unsafe extern "C" fn reader_event(_c: HostRef, r: HostRef, i: i32) -> *const c_void {
    match unsafe { &*(r as *const Content) } {
        Content::Tempo(v) => v.get(i as usize).map_or(std::ptr::null(), |x| x as *const _ as *const c_void),
        Content::Signatures(v) => v.get(i as usize).map_or(std::ptr::null(), |x| x as *const _ as *const c_void),
    }
}
unsafe extern "C" fn reader_destroy(_c: HostRef, r: HostRef) {
    if !r.is_null() {
        drop(unsafe { Box::from_raw(r as *mut Content) });
    }
}
unsafe extern "C" fn analysis_progress(c: HostRef, _s: HostRef, state: i32, _v: f32) {
    if state == 2 {
        unsafe { &*(c as *const Shared) }.analyzed.fetch_add(1, Ordering::Relaxed);
    }
}
unsafe extern "C" fn content_changed(c: HostRef, _o: HostRef, _r: *const ARAContentTimeRange, _f: ARAContentUpdateFlags) {
    unsafe { &*(c as *const Shared) }.changed.fetch_add(1, Ordering::Relaxed);
}
unsafe extern "C" fn document_changed(c: HostRef) {
    unsafe { &*(c as *const Shared) }.changed.fetch_add(1, Ordering::Relaxed);
}

fn cstr(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap()
}

fn tempo_of(m: &Model) -> Vec<ARAContentTempoEntry> {
    let t: Vec<_> = m.tempo.iter().map(|&(s, q)| ARAContentTempoEntry { timePosition: s, quarterPosition: q }).collect();
    if t.len() >= 2 { t } else { vec![ARAContentTempoEntry { timePosition: 0.0, quarterPosition: 0.0 }, ARAContentTempoEntry { timePosition: 0.5, quarterPosition: 1.0 }] }
}
fn signatures_of(m: &Model) -> Vec<ARAContentBarSignature> {
    let s: Vec<_> = m.signatures.iter().map(|&(n, d, q)| ARAContentBarSignature { numerator: n, denominator: d, position: q }).collect();
    if s.is_empty() { vec![ARAContentBarSignature { numerator: 4, denominator: 4, position: 0.0 }] } else { s }
}

impl Document {
    /// ARA in deze plug-in aanzetten (één keer per factory per proces) en een document maken met dit model. Met een
    /// archief worden de bewerkingen van de plug-in teruggezet (dezelfde bron- en region-id's).
    ///
    /// # Safety
    /// `factory` moet een geldige ARA-factory zijn die blijft bestaan zolang het document leeft.
    pub unsafe fn new(factory: *const ARAFactory, model: &Model, archive: Option<&[u8]>) -> Result<Document, String> {
        let f = unsafe { *factory };
        let (lo, hi) = (f.lowestSupportedApiGeneration, f.highestSupportedApiGeneration);
        if lo > API_2_0_FINAL || hi < API_2_0_FINAL {
            return Err(format!("ARA generation {lo}-{hi} not supported"));
        }
        init_once(factory);
        let shared = Box::new(Shared {
            tempo: Mutex::new(tempo_of(model)),
            signatures: Mutex::new(signatures_of(model)),
            archive: Mutex::new(Vec::new()),
            archive_id: Mutex::new(unsafe { CStr::from_ptr(f.documentArchiveID) }.to_owned()),
            analyzed: AtomicU32::new(0),
            changed: AtomicU32::new(0),
        });
        let sp = &*shared as *const Shared as HostRef;
        let host = Box::new(ARADocumentControllerHostInstance {
            structSize: std::mem::size_of::<ARADocumentControllerHostInstance>(),
            audioAccessControllerHostRef: sp,
            audioAccessControllerInterface: &AUDIO_ACCESS,
            archivingControllerHostRef: sp,
            archivingControllerInterface: &ARCHIVING,
            contentAccessControllerHostRef: sp,
            contentAccessControllerInterface: &CONTENT,
            modelUpdateControllerHostRef: sp,
            modelUpdateControllerInterface: &MODEL_UPDATE,
            playbackControllerHostRef: std::ptr::null_mut(),
            playbackControllerInterface: std::ptr::null(),
        });
        let name = cstr(if model.name.is_empty() { "OhMyDAW" } else { &model.name });
        let props = ARADocumentProperties { structSize: std::mem::size_of::<ARADocumentProperties>(), name: name.as_ptr() };
        let inst = unsafe { (f.createDocumentControllerWithDocument)(&*host, &props) };
        if inst.is_null() {
            return Err("the plug-in made no ARA document".into());
        }
        let inst = unsafe { *inst };
        let mut doc = Document {
            factory,
            dc: inst.documentControllerRef,
            iface: inst.documentControllerInterface,
            shared,
            host,
            context: std::ptr::null_mut(),
            context_host: Box::new(0),
            sequence: std::ptr::null_mut(),
            sequence_host: Box::new(0),
            sources: HashMap::new(),
            regions: HashMap::new(),
            bindings: Vec::new(),
            _names: vec![name],
        };
        let i = doc.i();
        unsafe { (i.beginEditing)(doc.dc) };
        let mc = ARAMusicalContextProperties { structSize: std::mem::size_of::<ARAMusicalContextProperties>(), name: std::ptr::null(), orderIndex: 0, color: std::ptr::null() };
        doc.context = unsafe { (i.createMusicalContext)(doc.dc, &*doc.context_host as *const u8 as HostRef, &mc) };
        let tn = cstr(if model.name.is_empty() { "Track" } else { &model.name });
        let rs = ARARegionSequenceProperties { structSize: std::mem::size_of::<ARARegionSequenceProperties>(), name: tn.as_ptr(), orderIndex: 0, musicalContextRef: doc.context, color: std::ptr::null() };
        doc.sequence = unsafe { (i.createRegionSequence)(doc.dc, &*doc.sequence_host as *const u8 as HostRef, &rs) };
        doc._names.push(tn);
        let res = doc.apply(model);
        if res.is_ok() {
            if let Some(a) = archive {
                *doc.shared.archive.lock().unwrap() = a.to_vec();
                let ok = unsafe { (i.restoreObjectsFromArchive)(doc.dc, 1 as HostRef, std::ptr::null()) };
                doc.shared.archive.lock().unwrap().clear();
                if ok == FALSE {
                    unsafe { (i.endEditing)(doc.dc) };
                    return Err("the plug-in could not restore its edits".into());
                }
            }
        }
        unsafe { (i.endEditing)(doc.dc) };
        res?;
        doc.enable_new();
        Ok(doc)
    }

    fn i(&self) -> ARADocumentControllerInterface {
        unsafe { *self.iface }
    }

    pub fn factory(&self) -> *const ARAFactory {
        self.factory
    }
    pub fn controller(&self) -> Ref {
        self.dc
    }
    /// Hoeveel bronnen de plug-in klaar heeft geanalyseerd, en hoe vaak hij iets veranderd meldde.
    pub fn counters(&self) -> (u32, u32) {
        (self.shared.analyzed.load(Ordering::Relaxed), self.shared.changed.load(Ordering::Relaxed))
    }

    /// Een nieuw model: wat erbij kwam maken, wat veranderde bijwerken, wat weg is weghalen (in de volgorde van de spec).
    pub fn update(&mut self, model: &Model) -> Result<(), String> {
        let i = self.i();
        *self.shared.tempo.lock().unwrap() = tempo_of(model);
        *self.shared.signatures.lock().unwrap() = signatures_of(model);
        unsafe { (i.beginEditing)(self.dc) };
        unsafe { (i.updateMusicalContextContent)(self.dc, self.context, std::ptr::null(), 0) };
        let res = self.apply(model);
        unsafe { (i.endEditing)(self.dc) };
        self.enable_new();
        res
    }

    /// Binnen begin/endEditing: het model op het document zetten.
    fn apply(&mut self, model: &Model) -> Result<(), String> {
        let i = self.i();
        // Regions die weg zijn of een andere bron kregen: eerst uit de renderers, dan weg.
        let keep: HashMap<&str, &RegionSpec> = model.regions.iter().map(|r| (r.id.as_str(), r)).collect();
        let gone: Vec<String> = self.regions.iter().filter(|(id, r)| keep.get(id.as_str()).is_none_or(|n| n.source != r.spec.source)).map(|(id, _)| id.clone()).collect();
        for id in gone {
            let r = self.regions.remove(&id).unwrap();
            self.unrender(r.playback);
            unsafe {
                (i.destroyPlaybackRegion)(self.dc, r.playback);
                (i.destroyAudioModification)(self.dc, r.modification);
            }
        }
        // Nieuwe bronnen.
        for s in &model.sources {
            if self.sources.get(&s.id).is_some_and(|x| x.spec.path == s.path) {
                continue;
            }
            if let Some(old) = self.sources.remove(&s.id) {
                // Zelfde id, ander bestand: eerst alle regions erop weg.
                let on: Vec<String> = self.regions.iter().filter(|(_, r)| r.spec.source == s.id).map(|(id, _)| id.clone()).collect();
                for id in on {
                    let r = self.regions.remove(&id).unwrap();
                    self.unrender(r.playback);
                    unsafe {
                        (i.destroyPlaybackRegion)(self.dc, r.playback);
                        (i.destroyAudioModification)(self.dc, r.modification);
                    }
                }
                unsafe {
                    (i.enableAudioSourceSamplesAccess)(self.dc, old.aref, FALSE);
                    (i.destroyAudioSource)(self.dc, old.aref);
                }
            }
            let audio = Audio::open(&s.path)?;
            let mut src = Box::new(Source { spec: s.clone(), name: cstr(&s.name), pid: cstr(&s.id), audio, aref: std::ptr::null_mut() });
            let props = ARAAudioSourceProperties {
                structSize: std::mem::size_of::<ARAAudioSourceProperties>(),
                name: src.name.as_ptr(),
                persistentID: src.pid.as_ptr(),
                sampleCount: src.audio.frames,
                sampleRate: src.audio.rate,
                channelCount: src.audio.channels as i32,
                merits64BitSamples: FALSE,
                channelArrangementDataType: 0,
                channelArrangement: std::ptr::null(),
            };
            let host = &*src as *const Source as HostRef;
            src.aref = unsafe { (i.createAudioSource)(self.dc, host, &props) };
            self.sources.insert(s.id.clone(), src);
        }
        // Regions: nieuw of bijwerken.
        for r in &model.regions {
            let Some(src) = self.sources.get(&r.source) else { return Err(format!("region {} has no source {}", r.id, r.source)) };
            let props = |name: &CString| ARAPlaybackRegionProperties {
                structSize: std::mem::size_of::<ARAPlaybackRegionProperties>(),
                transformationFlags: 0,
                startInModificationTime: r.offset,
                durationInModificationTime: r.duration,
                startInPlaybackTime: r.start,
                durationInPlaybackTime: r.duration,
                musicalContextRef: std::ptr::null_mut(),
                regionSequenceRef: self.sequence,
                name: name.as_ptr(),
                color: std::ptr::null(),
            };
            if let Some(old) = self.regions.get_mut(&r.id) {
                if old.spec != *r {
                    old.name = cstr(&r.name);
                    let p = props(&old.name);
                    unsafe { (i.updatePlaybackRegionProperties)(self.dc, old.playback, &p) };
                    old.spec = r.clone();
                }
                continue;
            }
            let name = cstr(&r.name);
            let pid = cstr(&r.id);
            let host = Box::new(0u8);
            let mp = ARAAudioModificationProperties { structSize: std::mem::size_of::<ARAAudioModificationProperties>(), name: name.as_ptr(), persistentID: pid.as_ptr() };
            let hr = &*host as *const u8 as HostRef;
            let modification = unsafe { (i.createAudioModification)(self.dc, src.aref, hr, &mp) };
            let p = props(&name);
            let playback = unsafe { (i.createPlaybackRegion)(self.dc, modification, hr, &p) };
            self.regions.insert(r.id.clone(), Region { spec: r.clone(), name, _pid: pid, modification, playback, _host: host });
            for b in self.bindings.clone() {
                render(b, playback, true);
            }
        }
        // Bronnen waar niets meer op staat.
        let used: std::collections::HashSet<&str> = model.sources.iter().map(|s| s.id.as_str()).collect();
        let unused: Vec<String> = self.sources.keys().filter(|k| !used.contains(k.as_str())).cloned().collect();
        for id in unused {
            let s = self.sources.remove(&id).unwrap();
            unsafe {
                (i.enableAudioSourceSamplesAccess)(self.dc, s.aref, FALSE);
                (i.destroyAudioSource)(self.dc, s.aref);
            }
        }
        Ok(())
    }

    /// Na endEditing: de plug-in mag de bronnen lezen.
    fn enable_new(&mut self) {
        let i = self.i();
        for s in self.sources.values() {
            unsafe { (i.enableAudioSourceSamplesAccess)(self.dc, s.aref, TRUE) };
        }
    }

    fn unrender(&self, playback: Ref) {
        for &b in &self.bindings {
            render(b, playback, false);
        }
    }

    /// Een gebonden instantie van de plug-in: alle regions erbij als renderer.
    ///
    /// # Safety
    /// `ext` komt van de binding van een instantie aan deze document controller en leeft tot `detach`.
    pub unsafe fn attach(&mut self, ext: *const ARAPlugInExtensionInstance) {
        let b = Binding { ext };
        for r in self.regions.values() {
            render(b, r.playback, true);
        }
        self.bindings.push(b);
    }
    /// Voor de instantie weggaat: zijn regions eraf.
    pub fn detach(&mut self, ext: *const ARAPlugInExtensionInstance) {
        if let Some(k) = self.bindings.iter().position(|b| b.ext == ext) {
            let b = self.bindings.remove(k);
            for r in self.regions.values() {
                render(b, r.playback, false);
            }
        }
    }

    /// De bewerkingen van de plug-in als bytes (in het project te bewaren).
    pub fn store(&self) -> Result<Vec<u8>, String> {
        self.shared.archive.lock().unwrap().clear();
        let ok = unsafe { (self.i().storeObjectsToArchive)(self.dc, 1 as HostRef, std::ptr::null()) };
        let bytes = std::mem::take(&mut *self.shared.archive.lock().unwrap());
        if ok == FALSE { Err("the plug-in could not store its edits".into()) } else { Ok(bytes) }
    }

    /// Analyse vragen voor wat de plug-in kan (noten, tempo ...); `wait` wacht tot hij klaar is (in stappen, max `ms`).
    pub fn analyze(&self, ms: u64) -> bool {
        let f = unsafe { *self.factory };
        let i = self.i();
        let types: Vec<ARAContentType> = (0..f.analyzeableContentTypesCount).map(|k| unsafe { *f.analyzeableContentTypes.add(k) }).collect();
        if types.is_empty() {
            return true;
        }
        for s in self.sources.values() {
            unsafe { (i.requestAudioSourceContentAnalysis)(self.dc, s.aref, types.len(), types.as_ptr()) };
        }
        let end = std::time::Instant::now() + std::time::Duration::from_millis(ms);
        loop {
            unsafe { (i.notifyModelUpdates)(self.dc) };
            let busy = self.sources.values().any(|s| types.iter().any(|&t| unsafe { (i.isAudioSourceContentAnalysisIncomplete)(self.dc, s.aref, t) } != FALSE));
            if !busy {
                return true;
            }
            if std::time::Instant::now() > end {
                return false;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }

    /// De noten die de plug-in in een bron vond (start in seconden van de bron, toonhoogte).
    pub fn notes(&self, source: &str) -> Vec<(f64, f64, i32)> {
        let i = self.i();
        let Some(s) = self.sources.get(source) else { return Vec::new() };
        if unsafe { (i.isAudioSourceContentAvailable)(self.dc, s.aref, CONTENT_NOTES) } == FALSE {
            return Vec::new();
        }
        let r = unsafe { (i.createAudioSourceContentReader)(self.dc, s.aref, CONTENT_NOTES, std::ptr::null()) };
        if r.is_null() {
            return Vec::new();
        }
        let n = unsafe { (i.getContentReaderEventCount)(self.dc, r) };
        let out = (0..n)
            .map(|k| {
                let e = unsafe { *(((i.getContentReaderDataForEvent)(self.dc, r, k)) as *const ARAContentNote) };
                (e.startPosition, e.noteDuration, e.pitchNumber)
            })
            .collect();
        unsafe { (i.destroyContentReader)(self.dc, r) };
        out
    }

    /// De region selecteren in het venster van de plug-in (EditorView).
    pub fn select(&self, region: &str) {
        let Some(r) = self.regions.get(region) else { return };
        for b in &self.bindings {
            let e = unsafe { *b.ext };
            if e.editorViewRef.is_null() || e.editorViewInterface.is_null() {
                continue;
            }
            let refs = [r.playback];
            let sel = ARAViewSelection { structSize: std::mem::size_of::<ARAViewSelection>(), playbackRegionRefsCount: 1, playbackRegionRefs: refs.as_ptr(), regionSequenceRefsCount: 0, regionSequenceRefs: std::ptr::null(), timeRange: std::ptr::null() };
            unsafe { ((*e.editorViewInterface).notifySelection)(e.editorViewRef, &sel) };
        }
    }
}

fn render(b: Binding, playback: Ref, add: bool) {
    let e = unsafe { *b.ext };
    unsafe {
        if !e.playbackRendererRef.is_null() && !e.playbackRendererInterface.is_null() {
            let r = *e.playbackRendererInterface;
            if add { (r.addPlaybackRegion)(e.playbackRendererRef, playback) } else { (r.removePlaybackRegion)(e.playbackRendererRef, playback) }
        }
        if !e.editorRendererRef.is_null() && !e.editorRendererInterface.is_null() {
            let r = *e.editorRendererInterface;
            if add { (r.addPlaybackRegion)(e.editorRendererRef, playback) } else { (r.removePlaybackRegion)(e.editorRendererRef, playback) }
        }
    }
}

impl Drop for Document {
    fn drop(&mut self) {
        let i = self.i();
        for b in std::mem::take(&mut self.bindings) {
            for r in self.regions.values() {
                render(b, r.playback, false);
            }
        }
        for s in self.sources.values() {
            unsafe { (i.enableAudioSourceSamplesAccess)(self.dc, s.aref, FALSE) };
        }
        unsafe { (i.beginEditing)(self.dc) };
        for (_, r) in self.regions.drain() {
            unsafe {
                (i.destroyPlaybackRegion)(self.dc, r.playback);
                (i.destroyAudioModification)(self.dc, r.modification);
            }
        }
        for (_, s) in self.sources.drain() {
            unsafe { (i.destroyAudioSource)(self.dc, s.aref) };
        }
        unsafe {
            (i.destroyRegionSequence)(self.dc, self.sequence);
            (i.destroyMusicalContext)(self.dc, self.context);
            (i.endEditing)(self.dc);
            (i.destroyDocumentController)(self.dc);
        }
        let _ = &self.host;
    }
}

/// ARA per factory één keer initialiseren (en nooit afsluiten: plug-ins blijven geladen zolang de host leeft).
fn init_once(factory: *const ARAFactory) {
    static DONE: Mutex<Vec<usize>> = Mutex::new(Vec::new());
    let mut d = DONE.lock().unwrap();
    if d.contains(&(factory as usize)) {
        return;
    }
    let f = unsafe { *factory };
    let generation = if f.highestSupportedApiGeneration >= API_2_3_FINAL { API_2_3_FINAL } else { API_2_0_FINAL };
    let cfg = ARAInterfaceConfiguration { structSize: std::mem::size_of::<ARAInterfaceConfiguration>(), desiredApiGeneration: generation, assertFunctionAddress: std::ptr::null() };
    unsafe { (f.initializeARAWithConfiguration)(&cfg) };
    d.push(factory as usize);
}

/// De ARA-factory van een CLAP-bestand (de eerste, of die bij `plugin_id`).
///
/// # Safety
/// `entry` moet de geladen `clap_plugin_entry` zijn.
pub unsafe fn clap_factory(get_factory: unsafe extern "C" fn(*const std::ffi::c_char) -> *const c_void, plugin_id: &str) -> Option<*const ARAFactory> {
    let mut f = unsafe { get_factory(CLAP_EXT_ARA_FACTORY.as_ptr()) } as *const ClapAraFactory;
    if f.is_null() {
        f = unsafe { get_factory(CLAP_EXT_ARA_FACTORY_COMPAT.as_ptr()) } as *const ClapAraFactory;
    }
    if f.is_null() {
        return None;
    }
    let n = unsafe { ((*f).get_factory_count)(f) };
    for k in 0..n {
        let id = unsafe { ((*f).get_plugin_id)(f, k) };
        if plugin_id.is_empty() || (!id.is_null() && unsafe { CStr::from_ptr(id) }.to_str() == Ok(plugin_id)) {
            let a = unsafe { ((*f).get_ara_factory)(f, k) };
            if !a.is_null() {
                return Some(a);
            }
        }
    }
    None
}

/// Een CLAP-instantie aan een document binden; null als de plug-in geen ARA-extensie heeft.
///
/// # Safety
/// `plugin` moet een geïnitialiseerde `clap_plugin *` zijn (vóór activate).
pub unsafe fn bind_clap(plugin: *const c_void, get_extension: unsafe extern "C" fn(*const c_void, *const std::ffi::c_char) -> *const c_void, doc: &Document, roles: i32) -> *const ARAPlugInExtensionInstance {
    let mut ext = unsafe { get_extension(plugin, CLAP_EXT_ARA_PLUGINEXTENSION.as_ptr()) } as *const ClapAraPluginExtension;
    if ext.is_null() {
        ext = unsafe { get_extension(plugin, CLAP_EXT_ARA_PLUGINEXTENSION_COMPAT.as_ptr()) } as *const ClapAraPluginExtension;
    }
    if ext.is_null() {
        return std::ptr::null();
    }
    unsafe { ((*ext).bind_to_document_controller)(plugin, doc.controller(), ROLES_ALL, roles) }
}
