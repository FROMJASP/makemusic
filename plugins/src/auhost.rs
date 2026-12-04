//! Audio Units (macOS) in het hostproces: AUv2-effecten via de C-API van
//! AudioToolbox (een systeemframework; geen licentie die botst). Ook AUv3-
//! effecten die het systeem als AudioComponent aanbiedt laden zo.
//!
//! - Zoeken: alle componenten van soort `aufx` en `aumf`. Id: "soort:subsoort:maker" (vier tekens elk).
//! - Rekenen: de ingang komt via een render-callback uit het gedeelde geheugen,
//!   `AudioUnitRender` schrijft de uitgang erheen. Float32, niet-geïnterleaved.
//! - Toestand: de ClassInfo (een property list), binair bewaard.
//! - Venster: de eigen Cocoa-view van de AU (AUv2), anders de view controller van
//!   een AUv3 (`kAudioUnitProperty_RequestViewController`, ook als de AU buiten
//!   ons proces draait: dan tekent het systeem zijn view op afstand in ons venster),
//!   anders Apple's algemene view (AUGenericView uit CoreAudioKit: schuiven voor
//!   alle parameters).

#[cfg(target_os = "macos")]
pub use imp::*;

#[cfg(not(target_os = "macos"))]
mod stub {
    use crate::proto::PluginInfo;
    pub fn scan() -> Vec<PluginInfo> {
        vec![]
    }
}
#[cfg(not(target_os = "macos"))]
pub use stub::*;

#[cfg(target_os = "macos")]
mod imp {
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::rc::Rc;
    use std::ptr;
    use std::sync::atomic::Ordering;

    use crate::proto::{ParamInfo, PluginInfo, GESTURE_BEGIN, GESTURE_END, GESTURE_MOVE};
    use crate::shm::{Shm, Touched, MAX_FRAMES};
    use std::sync::{Arc, Mutex};

    type OSStatus = i32;
    type AudioComponent = *mut c_void;
    type AudioUnit = *mut c_void;
    type CFTypeRef = *const c_void;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Desc {
        kind: u32,
        sub: u32,
        maker: u32,
        flags: u32,
        mask: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct Smpte {
        a: i16,
        b: i16,
        c: u32,
        d: u32,
        e: u32,
        f: [i16; 4],
    }

    #[repr(C)]
    #[derive(Default)]
    struct TimeStamp {
        sample_time: f64,
        host_time: u64,
        rate: f64,
        word_clock: u64,
        smpte: Smpte,
        flags: u32,
        reserved: u32,
    }

    #[repr(C)]
    struct Buffer {
        channels: u32,
        bytes: u32,
        data: *mut c_void,
    }

    #[repr(C)]
    struct BufferList {
        count: u32,
        buffers: [Buffer; 2],
    }

    #[repr(C)]
    struct Asbd {
        sample_rate: f64,
        format: u32,
        flags: u32,
        bytes_per_packet: u32,
        frames_per_packet: u32,
        bytes_per_frame: u32,
        channels: u32,
        bits: u32,
        reserved: u32,
    }

    type RenderProc = unsafe extern "C" fn(*mut c_void, *mut u32, *const TimeStamp, u32, u32, *mut BufferList) -> OSStatus;

    #[repr(C)]
    struct RenderCallback {
        proc_: RenderProc,
        refcon: *mut c_void,
    }

    #[repr(C)]
    struct CocoaViewInfo {
        bundle: CFTypeRef,
        class: [CFTypeRef; 1],
    }

    #[link(name = "AudioToolbox", kind = "framework")]
    extern "C" {
        fn AudioComponentFindNext(c: AudioComponent, d: *const Desc) -> AudioComponent;
        fn AudioComponentCopyName(c: AudioComponent, name: *mut CFTypeRef) -> OSStatus;
        fn AudioComponentGetDescription(c: AudioComponent, d: *mut Desc) -> OSStatus;
        fn AudioComponentGetVersion(c: AudioComponent, v: *mut u32) -> OSStatus;
        fn AudioComponentInstanceNew(c: AudioComponent, u: *mut AudioUnit) -> OSStatus;
        fn AudioComponentInstanceDispose(u: AudioUnit) -> OSStatus;
        fn AudioUnitInitialize(u: AudioUnit) -> OSStatus;
        fn AudioUnitUninitialize(u: AudioUnit) -> OSStatus;
        fn AudioUnitSetProperty(u: AudioUnit, id: u32, scope: u32, elem: u32, data: *const c_void, size: u32) -> OSStatus;
        fn AudioUnitGetProperty(u: AudioUnit, id: u32, scope: u32, elem: u32, data: *mut c_void, size: *mut u32) -> OSStatus;
        fn AudioUnitGetPropertyInfo(u: AudioUnit, id: u32, scope: u32, elem: u32, size: *mut u32, writable: *mut u8) -> OSStatus;
        fn AudioUnitRender(u: AudioUnit, flags: *mut u32, ts: *const TimeStamp, bus: u32, frames: u32, data: *mut BufferList) -> OSStatus;
        fn AudioUnitReset(u: AudioUnit, scope: u32, elem: u32) -> OSStatus;
        fn MusicDeviceMIDIEvent(u: AudioUnit, status: u32, data1: u32, data2: u32, offset: u32) -> OSStatus;
        fn AudioComponentInstantiate(c: AudioComponent, options: u32, handler: &block2::Block<dyn Fn(AudioUnit, OSStatus)>);
        fn AudioComponentRegister(d: *const Desc, name: CFTypeRef, version: u32, factory: *const c_void) -> AudioComponent;
        fn AudioUnitSetParameter(u: AudioUnit, id: u32, scope: u32, elem: u32, value: f32, offset: u32) -> OSStatus;
        fn AudioUnitGetParameter(u: AudioUnit, id: u32, scope: u32, elem: u32, value: *mut f32) -> OSStatus;
        fn AUEventListenerCreate(proc_: ListenerProc, refcon: *mut c_void, runloop: CFTypeRef, mode: CFTypeRef, granularity: f32, interval: f32, out: *mut *mut c_void) -> OSStatus;
        fn AUEventListenerAddEventType(l: *mut c_void, obj: *mut c_void, ev: *const AuEvent) -> OSStatus;
        fn AUListenerDispose(l: *mut c_void) -> OSStatus;
        fn AUParameterListenerNotify(sender: *mut c_void, obj: *mut c_void, p: *const AuParam) -> OSStatus;
        fn AUEventListenerNotify(sender: *mut c_void, obj: *mut c_void, ev: *const AuEvent) -> OSStatus;
    }

    // ---------------------------------------------------------------- automation (docs/automation-modes.md)

    /// `AudioUnitParameter` (AudioUnitUtilities.h).
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct AuParam {
        unit: AudioUnit,
        id: u32,
        scope: u32,
        elem: u32,
    }
    /// `AudioUnitEvent`: soort, dan (voor parameters) de parameter. De union is even groot als `AuParam`.
    #[repr(C)]
    struct AuEvent {
        kind: u32,
        param: AuParam,
    }
    type ListenerProc = unsafe extern "C" fn(*mut c_void, *mut c_void, *const AuEvent, u64, f32);
    const EV_VALUE: u32 = 0;
    const EV_BEGIN: u32 = 1;
    const EV_END: u32 = 2;
    const PROP_PARAMETER_LIST: u32 = 3;
    const PROP_PARAMETER_INFO: u32 = 4;

    /// `AudioUnitParameterInfo`.
    #[repr(C)]
    struct AuParamInfo {
        name: [u8; 52],
        unit_name: CFTypeRef,
        clump: u32,
        cf_name: CFTypeRef,
        unit: u32,
        min: f32,
        max: f32,
        def: f32,
        flags: u32,
    }
    const FLAG_CF_NAME_RELEASE: u32 = 1 << 4;
    const FLAG_HAS_CF_NAME: u32 = 1 << 27;
    const FLAG_READABLE: u32 = 1 << 30;
    const FLAG_WRITABLE: u32 = 1 << 31;

    /// De parameters van een AU met hun bereik: (info, min, max), op id gesorteerd.
    fn au_params(unit: AudioUnit) -> Vec<(ParamInfo, f32, f32)> {
        let mut size = 0u32;
        let mut w = 0u8;
        if unsafe { AudioUnitGetPropertyInfo(unit, PROP_PARAMETER_LIST, GLOBAL, 0, &mut size, &mut w) } != 0 || size == 0 {
            return vec![];
        }
        let mut ids = vec![0u32; (size as usize / 4).min(4096)];
        let mut size = (ids.len() * 4) as u32;
        if unsafe { AudioUnitGetProperty(unit, PROP_PARAMETER_LIST, GLOBAL, 0, ids.as_mut_ptr() as *mut c_void, &mut size) } != 0 {
            return vec![];
        }
        ids.truncate(size as usize / 4);
        let mut out = vec![];
        for id in ids {
            // SAFETY: een C-struct; nul is een geldige waarde.
            let mut info: AuParamInfo = unsafe { std::mem::zeroed() };
            let mut size = std::mem::size_of::<AuParamInfo>() as u32;
            if unsafe { AudioUnitGetProperty(unit, PROP_PARAMETER_INFO, GLOBAL, id, &mut info as *mut _ as *mut c_void, &mut size) } != 0 {
                continue;
            }
            let name = if info.flags & FLAG_HAS_CF_NAME != 0 && !info.cf_name.is_null() {
                let n = cfstring(info.cf_name);
                if info.flags & FLAG_CF_NAME_RELEASE != 0 {
                    unsafe { CFRelease(info.cf_name) };
                }
                n
            } else {
                let end = info.name.iter().position(|&c| c == 0).unwrap_or(info.name.len());
                String::from_utf8_lossy(&info.name[..end]).into_owned()
            };
            if info.flags & (FLAG_READABLE | FLAG_WRITABLE) != (FLAG_READABLE | FLAG_WRITABLE) || !(info.max > info.min) {
                continue;
            }
            let norm = |v: f32| ((v - info.min) / (info.max - info.min)).clamp(0.0, 1.0) as f64;
            let mut cur = info.def;
            unsafe { AudioUnitGetParameter(unit, id, GLOBAL, 0, &mut cur) };
            // Indexed (1) en Boolean (2): in stappen.
            let steps = if info.unit == 1 || info.unit == 2 { (info.max - info.min).round().min(1e6) as u32 } else { 0 };
            out.push((ParamInfo { id, name: name.trim().to_string(), def: norm(info.def), value: norm(cur), steps }, info.min, info.max));
        }
        out.sort_by_key(|(p, _, _)| p.id);
        out
    }

    /// Wat de luisteraar van een AU kent: het bereik per parameter, waar hij knoppen meldt, wat vastgehouden wordt.
    struct Listen {
        ranges: Vec<(u32, f32, f32)>,
        gestures: Arc<Mutex<Vec<(u32, f64, u8)>>>,
        touched: Arc<Touched>,
    }

    /// Een knop in het venster van een AU (op de hoofdthread, via zijn runloop).
    unsafe extern "C" fn on_event(refcon: *mut c_void, _obj: *mut c_void, ev: *const AuEvent, _time: u64, value: f32) {
        let (l, ev) = (&*(refcon as *const Listen), &*ev);
        let id = ev.param.id;
        let Ok(i) = l.ranges.binary_search_by_key(&id, |r| r.0) else { return };
        let (_, min, max) = l.ranges[i];
        let v = match ev.kind {
            EV_VALUE => value,
            _ => {
                let mut cur = min;
                AudioUnitGetParameter(ev.param.unit, id, GLOBAL, 0, &mut cur);
                cur
            }
        };
        let norm = ((v - min) / (max - min)).clamp(0.0, 1.0) as f64;
        let phase = match ev.kind {
            EV_BEGIN => {
                l.touched.set(id, true);
                GESTURE_BEGIN
            }
            EV_END => {
                l.touched.set(id, false);
                GESTURE_END
            }
            // Alleen tussen begin en eind van een gebaar: anders is het geen hand aan de knop.
            _ if !l.touched.has(id) => return,
            _ => GESTURE_MOVE,
        };
        if let Ok(mut g) = l.gestures.lock() {
            if g.len() < 4096 {
                g.push((id, norm, phase));
            }
        }
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(x: CFTypeRef);
        fn CFStringCreateWithCString(a: CFTypeRef, s: *const std::ffi::c_char, enc: u32) -> CFTypeRef;
        fn CFStringGetCString(s: CFTypeRef, buf: *mut u8, len: isize, enc: u32) -> bool;
        fn CFPropertyListCreateData(a: CFTypeRef, plist: CFTypeRef, format: isize, opts: usize, err: *mut CFTypeRef) -> CFTypeRef;
        fn CFPropertyListCreateWithData(a: CFTypeRef, data: CFTypeRef, opts: usize, format: *mut isize, err: *mut CFTypeRef) -> CFTypeRef;
        fn CFDataCreate(a: CFTypeRef, bytes: *const u8, len: isize) -> CFTypeRef;
        fn CFDataGetLength(d: CFTypeRef) -> isize;
        fn CFDataGetBytePtr(d: CFTypeRef) -> *const u8;
        fn CFRunLoopRunInMode(mode: CFTypeRef, seconds: f64, return_after_source: u8) -> i32;
        fn CFRunLoopGetMain() -> CFTypeRef;
        static kCFRunLoopDefaultMode: CFTypeRef;
    }

    /// Een AU die alleen asynchroon gemaakt mag worden (een AUv3 buiten ons proces,
    /// `kAudioComponentFlag_RequiresAsyncInstantiation`): `AudioComponentInstantiate` en
    /// wachten, met de runloop van de hoofdthread draaiend (het antwoord kan daar komen).
    fn instantiate_async(c: AudioComponent) -> Result<AudioUnit, String> {
        use std::sync::{Arc, Mutex};
        let got: Arc<Mutex<Option<(usize, OSStatus)>>> = Arc::new(Mutex::new(None));
        let g = got.clone();
        let block = block2::RcBlock::new(move |u: AudioUnit, st: OSStatus| {
            *g.lock().unwrap() = Some((u as usize, st));
        });
        // Buiten ons proces: een AUv3 die crasht neemt dan alleen zijn eigen proces mee.
        unsafe { AudioComponentInstantiate(c, 1, &block) };
        let t = std::time::Instant::now();
        while t.elapsed() < std::time::Duration::from_secs(15) {
            if let Some((u, st)) = *got.lock().unwrap() {
                return if st == 0 && u != 0 { Ok(u as AudioUnit) } else { Err(format!("the AU doesn't start ({st})")) };
            }
            unsafe { CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.01, 1) };
        }
        Err("the AU doesn't respond".into())
    }

    #[link(name = "CoreAudioKit", kind = "framework")]
    extern "C" {}

    /// Een AudioUnit zoals Objective-C hem verwacht (`AudioUnit` is een pointer naar
    /// een ondoorzichtige struct; objc2 controleert dat type).
    #[repr(transparent)]
    #[derive(Clone, Copy)]
    struct AuRef(*mut c_void);
    unsafe impl objc2::Encode for AuRef {
        const ENCODING: objc2::Encoding = objc2::Encoding::Pointer(&objc2::Encoding::Struct("OpaqueAudioComponentInstance", &[]));
    }

    const GLOBAL: u32 = 0;
    const INPUT: u32 = 1;
    const OUTPUT: u32 = 2;
    const PROP_CLASS_INFO: u32 = 0;
    const PROP_STREAM_FORMAT: u32 = 8;
    const PROP_ELEMENT_COUNT: u32 = 11;
    const PROP_LATENCY: u32 = 12;
    const PROP_MAX_FRAMES: u32 = 14;
    const PROP_RENDER_CALLBACK: u32 = 23;
    const PROP_COCOA_UI: u32 = 31;
    const PROP_REQUEST_VIEW_CONTROLLER: u32 = 56;

    fn fourcc(s: &str) -> Option<u32> {
        let b = s.as_bytes();
        (b.len() == 4).then(|| u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }
    fn unfourcc(v: u32) -> String {
        String::from_utf8_lossy(&v.to_be_bytes()).into_owned()
    }

    fn cfstring(s: CFTypeRef) -> String {
        if s.is_null() {
            return String::new();
        }
        let mut buf = [0u8; 512];
        let ok = unsafe { CFStringGetCString(s, buf.as_mut_ptr(), buf.len() as isize, 0x0800_0100) };
        if !ok {
            return String::new();
        }
        let n = buf.iter().position(|b| *b == 0).unwrap_or(0);
        String::from_utf8_lossy(&buf[..n]).into_owned()
    }

    /// Alle AU-effecten op deze Mac.
    /// Alleen voor proeven (docs/ara.md): `OHMYDAW_AU_REGISTER=<bundel>|<factory>|<type>|<sub>|<maker>|<naam>` registreert
    /// een AU-bundel bij dit proces zelf (`AudioComponentRegister`). Op een Mac zonder GUI-sessie ziet de registrar van het
    /// systeem AU's in de gebruikersmap niet; zo is de ARA-testplug-in toch te laden. Zonder de variabele: niets.
    fn register_from_env() {
        static ONCE: std::sync::Once = std::sync::Once::new();
        ONCE.call_once(|| {
            let Ok(v) = std::env::var("OHMYDAW_AU_REGISTER") else { return };
            let parts: Vec<&str> = v.split('|').collect();
            let [bundle, symbol, kind, sub, maker, name] = parts[..] else { return };
            let exe = std::path::Path::new(bundle).join("Contents/MacOS").join(std::path::Path::new(bundle).file_stem().unwrap_or_default());
            // De bibliotheek blijft geladen zolang het proces leeft.
            let Ok(lib) = (unsafe { libloading::Library::new(&exe) }) else { return };
            let Ok(f) = (unsafe { lib.get::<*const c_void>(symbol.as_bytes()) }) else { return };
            let factory = *f;
            std::mem::forget(lib);
            let (Some(k), Some(s), Some(m)) = (fourcc(kind), fourcc(sub), fourcc(maker)) else { return };
            let d = Desc { kind: k, sub: s, maker: m, flags: 0, mask: 0 };
            let cname = std::ffi::CString::new(name).unwrap_or_default();
            unsafe {
                let n = CFStringCreateWithCString(ptr::null(), cname.as_ptr(), 0x0800_0100);
                AudioComponentRegister(&d, n, 0x0001_0000, factory);
            }
        });
    }

    pub fn scan() -> Vec<PluginInfo> {
        register_from_env();
        let mut out = vec![];
        for kind in ["aufx", "aumf", "aumu"] {
            let want = Desc { kind: fourcc(kind).unwrap(), ..Default::default() };
            let mut c: AudioComponent = ptr::null_mut();
            loop {
                c = unsafe { AudioComponentFindNext(c, &want) };
                if c.is_null() {
                    break;
                }
                let mut d = Desc::default();
                let mut name: CFTypeRef = ptr::null();
                let mut version = 0u32;
                unsafe {
                    AudioComponentGetDescription(c, &mut d);
                    AudioComponentCopyName(c, &mut name);
                    AudioComponentGetVersion(c, &mut version);
                }
                let full = cfstring(name);
                if !name.is_null() {
                    unsafe { CFRelease(name) };
                }
                // "Maker: Naam"
                let (vendor, n) = full.split_once(": ").map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or((String::new(), full.clone()));
                out.push(PluginInfo {
                    format: "au".into(),
                    path: String::new(),
                    id: format!("{}:{}:{}", unfourcc(d.kind), unfourcc(d.sub), unfourcc(d.maker)),
                    name: n,
                    vendor,
                    version: format!("{}.{}.{}", version >> 16, (version >> 8) & 0xff, version & 0xff),
                    // aumu is een instrument (noten erin, geluid eruit). ARA: zie `has_ara`.
                    features: if kind == "aumu" {
                        vec!["instrument".into()]
                    } else if has_ara(c, &full) {
                        vec!["audio-effect".into(), "ara:supported".into()]
                    } else {
                        vec!["audio-effect".into()]
                    },
                });
            }
        }
        out
    }

    /// Makers van ARA-plug-ins (Melodyne, RX, VocAlign, Auto-Tune, SpectraLayers ...). Alleen hun AU's openen we bij de
    /// scan even om de ARA-property te vragen; honderden andere AU's openen zou de scan traag maken.
    const ARA_MAKERS: &[&str] = &["Celemony", "iZotope", "Synchro Arts", "Antares", "Steinberg", "Hit'n'Mix", "Acon", "Sound Radix", "Zynaptiq", "Sonnox", "ARA SDK", "Mastering The Mix", "Sonible", "Waves"];

    fn has_ara(c: AudioComponent, full: &str) -> bool {
        if !ARA_MAKERS.iter().any(|m| full.starts_with(m)) {
            return false;
        }
        let mut unit: AudioUnit = ptr::null_mut();
        if unsafe { AudioComponentInstanceNew(c, &mut unit) } != 0 || unit.is_null() {
            return false;
        }
        let mut size = 0u32;
        let mut writable = 0u8;
        let ok = unsafe { AudioUnitGetPropertyInfo(unit, PROP_ARA_FACTORY, GLOBAL, 0, &mut size, &mut writable) } == 0 && size as usize == std::mem::size_of::<AraFactoryProp>();
        unsafe { AudioComponentInstanceDispose(unit) };
        ok
    }

    /// Waar de render-callback zijn ingang vandaan haalt.
    struct Input {
        l: *const f32,
        r: *const f32,
        frames: u32,
    }

    /// De AU op de hoofdthread: toestand, venster, opruimen.
    pub struct Inst {
        unit: AudioUnit,
        sr: f64,
        /// De Cocoa-view in ons venster (een NSView), als het venster open is.
        pub view: Option<*mut c_void>,
        /// Het venster van een AUv3 (zijn view controller komt later, via een block).
        v3: Option<Rc<RefCell<V3View>>>,
        /// Een AUv3 meldt pas later hoe groot zijn view is: de host past het venster aan.
        pub resize: Rc<RefCell<Option<(f64, f64)>>>,
        /// Automation: de luisteraar op zijn parameters (en wat hij kent), wat de automation zette.
        listener: *mut c_void,
        listen: Option<Box<Listen>>,
        applied: Arc<Mutex<Vec<(u32, f32)>>>,
        /// ARA (docs/ara.md): het document en de binding. Achteraan: gaat pas weg na de AU.
        pub ara: Option<crate::ara::Bound>,
    }

    /// Een AUv3-view die we aangevraagd hebben. `open` gaat uit bij sluiten: komt de view
    /// controller daarna nog, dan hangen we hem nergens in.
    struct V3View {
        open: bool,
        content: *mut c_void,
        /// De view controller (de Copy-regel: wij laten hem los) en zijn view.
        vc: *mut c_void,
        view: *mut c_void,
        resize: Rc<RefCell<Option<(f64, f64)>>>,
    }

    /// Dezelfde AU op de audiothread van de host (renderen mag vanaf een andere thread).
    pub struct Proc {
        unit: AudioUnit,
        /// Blijft op een vaste plek (de render-callback wijst ernaar).
        input: Box<Input>,
        /// De sidechain op ingangselement 1 (als de AU er een heeft), ook op een vaste plek.
        side: Box<Input>,
        /// Het transport van deze buffer, op een vaste plek: de host-callbacks van de AU lezen het (docs/ara.md stap 2).
        clock: Box<Clock>,
        pub sc_ch: usize,
        pub in_ch: usize,
        pub out_ch: usize,
        sample_time: f64,
        /// Een instrument (aumu): de noten gaan erin als MIDI, en welke toetsen nu klinken.
        instrument: bool,
        held: crate::shm::Held,
        /// Automation: bereik per parameter (id, min, max), wat de gebruiker vasthoudt, wat er gezet is.
        ranges: Vec<(u32, f32, f32)>,
        touched: Arc<Touched>,
        applied: Arc<Mutex<Vec<(u32, f32)>>>,
        last: [(u32, f32); 64],
    }

    unsafe impl Send for Proc {}

    /// Wat de host-callbacks antwoorden: het transport van de motor en de samplerate.
    struct Clock {
        t: std::cell::Cell<Option<crate::shm::Transport>>,
        sr: f64,
        was_playing: std::cell::Cell<bool>,
    }
    /// `HostCallbackInfo` (AudioUnitProperties.h).
    #[repr(C)]
    struct HostCallbacks {
        user: *mut c_void,
        beat_and_tempo: unsafe extern "C" fn(*mut c_void, *mut f64, *mut f64) -> OSStatus,
        musical_time: unsafe extern "C" fn(*mut c_void, *mut u32, *mut f32, *mut u32, *mut f64) -> OSStatus,
        transport_state: unsafe extern "C" fn(*mut c_void, *mut u8, *mut u8, *mut f64, *mut u8, *mut f64, *mut f64) -> OSStatus,
        transport_state2: unsafe extern "C" fn(*mut c_void, *mut u8, *mut u8, *mut u8, *mut f64, *mut u8, *mut f64, *mut f64) -> OSStatus,
    }
    const PROP_HOST_CALLBACKS: u32 = 27;
    /// kAudioUnitErr_CannotDoInCurrentContext: nog geen transport.
    const NOT_NOW: OSStatus = -10863;

    unsafe fn put<T>(p: *mut T, v: T) {
        if !p.is_null() {
            unsafe { *p = v };
        }
    }
    unsafe extern "C" fn cb_beat_and_tempo(user: *mut c_void, beat: *mut f64, tempo: *mut f64) -> OSStatus {
        let Some(t) = (unsafe { &*(user as *const Clock) }).t.get() else { return NOT_NOW };
        unsafe {
            put(beat, t.quarters);
            put(tempo, t.bpm);
        }
        0
    }
    unsafe extern "C" fn cb_musical_time(user: *mut c_void, next_beat: *mut u32, num: *mut f32, den: *mut u32, downbeat: *mut f64) -> OSStatus {
        let c = unsafe { &*(user as *const Clock) };
        let Some(t) = c.t.get() else { return NOT_NOW };
        let frac = t.quarters - t.quarters.floor();
        let to_next = if frac > 0.0 { (1.0 - frac) * 60.0 / t.bpm.max(1.0) * c.sr } else { 0.0 };
        let bar = t.num as f64 * 4.0 / t.den as f64;
        unsafe {
            put(next_beat, to_next.round() as u32);
            put(num, t.num as f32);
            put(den, t.den as u32);
            put(downbeat, (t.quarters / bar).floor() * bar);
        }
        0
    }
    unsafe fn state(user: *mut c_void, playing: *mut u8, changed: *mut u8, sample: *mut f64, cycling: *mut u8, cs: *mut f64, ce: *mut f64) -> OSStatus {
        let c = unsafe { &*(user as *const Clock) };
        let Some(t) = c.t.get() else { return NOT_NOW };
        unsafe {
            put(playing, t.playing as u8);
            put(changed, (t.playing != c.was_playing.get()) as u8);
            put(sample, (t.seconds * c.sr).round());
            put(cycling, 0);
            put(cs, 0.0);
            put(ce, 0.0);
        }
        0
    }
    unsafe extern "C" fn cb_transport(user: *mut c_void, playing: *mut u8, changed: *mut u8, sample: *mut f64, cycling: *mut u8, cs: *mut f64, ce: *mut f64) -> OSStatus {
        unsafe { state(user, playing, changed, sample, cycling, cs, ce) }
    }
    unsafe extern "C" fn cb_transport2(user: *mut c_void, playing: *mut u8, recording: *mut u8, changed: *mut u8, sample: *mut f64, cycling: *mut u8, cs: *mut f64, ce: *mut f64) -> OSStatus {
        unsafe {
            put(recording, 0);
            state(user, playing, changed, sample, cycling, cs, ce)
        }
    }

    unsafe extern "C" fn render_input(refcon: *mut c_void, _flags: *mut u32, _ts: *const TimeStamp, _bus: u32, frames: u32, data: *mut BufferList) -> OSStatus {
        let inp = &*(refcon as *const Input);
        let list = &mut *data;
        let n = frames.min(inp.frames) as usize;
        for (i, b) in list.buffers.iter_mut().take(list.count as usize).enumerate() {
            let src = if i == 0 { inp.l } else { inp.r };
            if !b.data.is_null() && !src.is_null() {
                ptr::copy_nonoverlapping(src, b.data as *mut f32, n);
            } else {
                b.data = src as *mut c_void;
            }
        }
        0
    }

    fn format(sr: f64, channels: u32) -> Asbd {
        // Float32, ingepakt, niet-geïnterleaved: één buffer per kanaal.
        Asbd { sample_rate: sr, format: fourcc("lpcm").unwrap(), flags: 1 | 8 | 32, bytes_per_packet: 4, frames_per_packet: 1, bytes_per_frame: 4, channels, bits: 32, reserved: 0 }
    }

    impl Inst {
        pub fn load(id: &str, sample_rate: u32, max_frames: u32, state: Option<&[u8]>, ara: Option<&crate::proto::AraLoad>) -> Result<(Inst, Proc, String), String> {
            register_from_env();
            let parts: Vec<&str> = id.split(':').collect();
            let [k, s, m] = parts.as_slice() else { return Err("no AU id".into()) };
            let want = Desc { kind: fourcc(k).ok_or("id")?, sub: fourcc(s).ok_or("id")?, maker: fourcc(m).ok_or("id")?, ..Default::default() };
            let c = unsafe { AudioComponentFindNext(ptr::null_mut(), &want) };
            if c.is_null() {
                return Err(format!("{id} not found"));
            }
            let mut name: CFTypeRef = ptr::null();
            unsafe { AudioComponentCopyName(c, &mut name) };
            let full = cfstring(name);
            if !name.is_null() {
                unsafe { CFRelease(name) };
            }
            let mut desc = Desc::default();
            unsafe { AudioComponentGetDescription(c, &mut desc) };
            let mut unit: AudioUnit = ptr::null_mut();
            // Vlag 8: RequiresAsyncInstantiation (een AUv3 die niet in ons proces mag).
            let st = if desc.flags & 8 != 0 { -1 } else { unsafe { AudioComponentInstanceNew(c, &mut unit) } };
            if st != 0 || unit.is_null() {
                unit = instantiate_async(c)?;
            }
            let sr = sample_rate as f64;
            // ARA (ARAAudioUnit.h): de fabriek en de binding zijn properties, vóór AudioUnitInitialize.
            let ara = match ara {
                Some(a) => {
                    let mut fac = AraFactoryProp { magic: ARA_MAGIC, factory: ptr::null() };
                    let mut size = std::mem::size_of::<AraFactoryProp>() as u32;
                    let st = unsafe { AudioUnitGetProperty(unit, PROP_ARA_FACTORY, GLOBAL, 0, &mut fac as *mut _ as *mut c_void, &mut size) };
                    if st != 0 || fac.factory.is_null() || fac.magic != ARA_MAGIC {
                        unsafe { AudioComponentInstanceDispose(unit) };
                        return Err("this plug-in has no ARA".into());
                    }
                    let bound = unsafe {
                        crate::ara::Bound::new(fac.factory, a, |doc| {
                            let mut b = AraBinding { magic: ARA_MAGIC, controller: doc.controller(), ext: ptr::null(), known: crate::ara::api::ROLES_ALL, assigned: crate::ara::api::ROLES_ALL };
                            let mut size = std::mem::size_of::<AraBinding>() as u32;
                            AudioUnitGetProperty(unit, PROP_ARA_BINDING, GLOBAL, 0, &mut b as *mut _ as *mut c_void, &mut size);
                            b.ext
                        })
                    };
                    match bound {
                        Ok(b) => Some(b),
                        Err(e) => {
                            unsafe { AudioComponentInstanceDispose(unit) };
                            return Err(e);
                        }
                    }
                }
                None => None,
            };
            let applied = Arc::new(Mutex::new(Vec::with_capacity(256)));
            let touched = Arc::new(Touched::default());
            let mut inst = Inst { unit, sr, view: None, v3: None, resize: Rc::new(RefCell::new(None)), listener: ptr::null_mut(), listen: None, applied: applied.clone(), ara };
            let mut proc_ = Proc { unit, input: Box::new(Input { l: ptr::null(), r: ptr::null(), frames: 0 }), side: Box::new(Input { l: ptr::null(), r: ptr::null(), frames: 0 }), clock: Box::new(Clock { t: std::cell::Cell::new(None), sr, was_playing: std::cell::Cell::new(false) }), sc_ch: 0, in_ch: 2, out_ch: 2, sample_time: 0.0, instrument: *k == "aumu", held: Default::default(), ranges: vec![], touched: touched.clone(), applied, last: [(u32::MAX, f32::NAN); 64] };
            unsafe {
                // Stereo, anders mono.
                for (scope, slot) in [(INPUT, 0), (OUTPUT, 1)] {
                    let f2 = format(sr, 2);
                    if AudioUnitSetProperty(unit, PROP_STREAM_FORMAT, scope, 0, &f2 as *const _ as *const c_void, std::mem::size_of::<Asbd>() as u32) != 0 {
                        let f1 = format(sr, 1);
                        AudioUnitSetProperty(unit, PROP_STREAM_FORMAT, scope, 0, &f1 as *const _ as *const c_void, std::mem::size_of::<Asbd>() as u32);
                        if slot == 0 {
                            proc_.in_ch = 1;
                        } else {
                            proc_.out_ch = 1;
                        }
                    }
                }
                // Het transport: de AU vraagt het via deze callbacks (Melodyne als ARA-renderer speelt op de plek).
                let cbs = HostCallbacks {
                    user: &*proc_.clock as *const Clock as *mut c_void,
                    beat_and_tempo: cb_beat_and_tempo,
                    musical_time: cb_musical_time,
                    transport_state: cb_transport,
                    transport_state2: cb_transport2,
                };
                AudioUnitSetProperty(unit, PROP_HOST_CALLBACKS, GLOBAL, 0, &cbs as *const _ as *const c_void, std::mem::size_of::<HostCallbacks>() as u32);
                let max = max_frames.min(MAX_FRAMES as u32);
                AudioUnitSetProperty(unit, PROP_MAX_FRAMES, GLOBAL, 0, &max as *const _ as *const c_void, 4);
                let cb = RenderCallback { proc_: render_input, refcon: &*proc_.input as *const Input as *mut c_void };
                AudioUnitSetProperty(unit, PROP_RENDER_CALLBACK, INPUT, 0, &cb as *const _ as *const c_void, std::mem::size_of::<RenderCallback>() as u32);
                // Sidechain: een tweede ingangselement krijgt de sleutel (stereo, anders mono).
                let mut count = 0u32;
                let mut size = 4u32;
                if AudioUnitGetProperty(unit, PROP_ELEMENT_COUNT, INPUT, 0, &mut count as *mut _ as *mut c_void, &mut size) == 0 && count >= 2 && *k != "aumu" {
                    for ch in [2u32, 1] {
                        let f = format(sr, ch);
                        if AudioUnitSetProperty(unit, PROP_STREAM_FORMAT, INPUT, 1, &f as *const _ as *const c_void, std::mem::size_of::<Asbd>() as u32) == 0 {
                            proc_.sc_ch = ch as usize;
                            break;
                        }
                    }
                    if proc_.sc_ch > 0 {
                        let cb = RenderCallback { proc_: render_input, refcon: &*proc_.side as *const Input as *mut c_void };
                        AudioUnitSetProperty(unit, PROP_RENDER_CALLBACK, INPUT, 1, &cb as *const _ as *const c_void, std::mem::size_of::<RenderCallback>() as u32);
                    }
                }
                if let Some(s) = state {
                    inst.set_state(s);
                }
                let st = AudioUnitInitialize(unit);
                if st != 0 {
                    return Err(format!("the AU doesn't start ({st})"));
                }
            }
            // Automation: het bereik van elke parameter, en luisteren naar knoppen in zijn venster.
            let ranges: Vec<(u32, f32, f32)> = au_params(unit).into_iter().map(|(p, min, max)| (p.id, min, max)).collect();
            proc_.ranges = ranges.clone();
            inst.listen_to(ranges, touched);
            let n = full.split_once(": ").map(|(_, b)| b.to_string()).unwrap_or(full);
            Ok((inst, proc_, n))
        }

        /// Luisteren naar begin, waarde en eind van elke parameter (op de runloop van de hoofdthread).
        fn listen_to(&mut self, ranges: Vec<(u32, f32, f32)>, touched: Arc<Touched>) {
            if ranges.is_empty() {
                return;
            }
            let ids: Vec<u32> = ranges.iter().map(|r| r.0).collect();
            let l = Box::new(Listen { ranges, gestures: Arc::new(Mutex::new(vec![])), touched });
            let mut listener: *mut c_void = ptr::null_mut();
            let st = unsafe { AUEventListenerCreate(on_event, &*l as *const Listen as *mut c_void, CFRunLoopGetMain(), kCFRunLoopDefaultMode, 0.01, 0.01, &mut listener) };
            if st != 0 || listener.is_null() {
                return;
            }
            for id in ids {
                for kind in [EV_VALUE, EV_BEGIN, EV_END] {
                    let ev = AuEvent { kind, param: AuParam { unit: self.unit, id, scope: GLOBAL, elem: 0 } };
                    unsafe { AUEventListenerAddEventType(listener, ptr::null_mut(), &ev) };
                }
            }
            self.listener = listener;
            self.listen = Some(l);
        }

        /// Voor de proef (`--example au_gesture`): doen alsof het venster een knop vastpakt (`phase` GESTURE_*), zoals een
        /// AU-venster dat meldt. Zet bij bewegen eerst de waarde (0 tot 1).
        #[doc(hidden)]
        pub fn pretend_gesture(&self, id: u32, phase: u8, value: f64) {
            let Some(l) = &self.listen else { return };
            let Ok(i) = l.ranges.binary_search_by_key(&id, |r| r.0) else { return };
            let (_, min, max) = l.ranges[i];
            let kind = match phase {
                GESTURE_BEGIN => EV_BEGIN,
                GESTURE_END => EV_END,
                _ => {
                    let p = AuParam { unit: self.unit, id, scope: GLOBAL, elem: 0 };
                    unsafe {
                        AudioUnitSetParameter(self.unit, id, GLOBAL, 0, min + value as f32 * (max - min), 0);
                        AUParameterListenerNotify(ptr::null_mut(), ptr::null_mut(), &p);
                    }
                    return;
                }
            };
            let ev = AuEvent { kind, param: AuParam { unit: self.unit, id, scope: GLOBAL, elem: 0 } };
            unsafe { AUEventListenerNotify(ptr::null_mut(), ptr::null_mut(), &ev) };
        }

        /// De runloop van de hoofdthread even laten draaien (de luisteraar meldt daar).
        #[doc(hidden)]
        pub fn spin(seconds: f64) {
            unsafe { CFRunLoopRunInMode(kCFRunLoopDefaultMode, seconds, 0) };
        }

        /// De parameters die automation kunnen hebben.
        pub fn params(&self) -> Vec<ParamInfo> {
            au_params(self.unit).into_iter().map(|(p, _, _)| p).collect()
        }

        /// Knoppen in het venster sinds de vorige keer (parameter, waarde 0 tot 1, GESTURE_*); daarna het venster laten
        /// weten wat de automation zette (zonder onszelf te melden). Op de hoofdthread.
        pub fn take_gestures(&self) -> Vec<(u32, f64, u8)> {
            let Some(l) = &self.listen else { return vec![] };
            let out = l.gestures.lock().map(|mut g| std::mem::take(&mut *g)).unwrap_or_default();
            // Een nieuwe lijst met ruimte (de audiothread vraagt nooit geheugen), alleen als er iets in stond.
            let applied = self.applied.lock().map(|mut a| if a.is_empty() { vec![] } else { std::mem::replace(&mut *a, Vec::with_capacity(256)) }).unwrap_or_default();
            let mut ids: Vec<u32> = applied.into_iter().map(|(id, _)| id).collect();
            ids.sort_unstable();
            ids.dedup();
            for id in ids {
                let p = AuParam { unit: self.unit, id, scope: GLOBAL, elem: 0 };
                unsafe { AUParameterListenerNotify(self.listener, ptr::null_mut(), &p) };
            }
            out
        }

        pub fn latency(&self) -> u32 {
            let mut secs = 0f64;
            let mut size = 8u32;
            unsafe { AudioUnitGetProperty(self.unit, PROP_LATENCY, GLOBAL, 0, &mut secs as *mut _ as *mut c_void, &mut size) };
            (secs.max(0.0) * self.sr).round() as u32
        }

        pub fn get_state(&self) -> Option<Vec<u8>> {
            let mut plist: CFTypeRef = ptr::null();
            let mut size = std::mem::size_of::<CFTypeRef>() as u32;
            unsafe {
                if AudioUnitGetProperty(self.unit, PROP_CLASS_INFO, GLOBAL, 0, &mut plist as *mut _ as *mut c_void, &mut size) != 0 || plist.is_null() {
                    return None;
                }
                let data = CFPropertyListCreateData(ptr::null(), plist, 200, 0, ptr::null_mut());
                CFRelease(plist);
                if data.is_null() {
                    return None;
                }
                let out = std::slice::from_raw_parts(CFDataGetBytePtr(data), CFDataGetLength(data) as usize).to_vec();
                CFRelease(data);
                Some(out)
            }
        }

        pub fn set_state(&self, bytes: &[u8]) -> bool {
            unsafe {
                let data = CFDataCreate(ptr::null(), bytes.as_ptr(), bytes.len() as isize);
                let plist = CFPropertyListCreateWithData(ptr::null(), data, 0, ptr::null_mut(), ptr::null_mut());
                CFRelease(data);
                if plist.is_null() {
                    return false;
                }
                let ok = AudioUnitSetProperty(self.unit, PROP_CLASS_INFO, GLOBAL, 0, &plist as *const _ as *const c_void, std::mem::size_of::<CFTypeRef>() as u32) == 0;
                CFRelease(plist);
                ok
            }
        }

    }

    impl Proc {
        pub fn reset(&mut self) {
            unsafe { AudioUnitReset(self.unit, GLOBAL, 0) };
        }

        pub fn process(&mut self, shm: &Shm, slot: usize, frames: usize) {
            if shm.reset(slot).swap(0, Ordering::AcqRel) == 1 {
                self.reset();
            }
            let given = shm.in_channels(slot).load(Ordering::Acquire).clamp(1, 2) as usize;
            let (il, ir, ol, or) = unsafe { (shm.audio(slot, 0), shm.audio(slot, 1), shm.audio(slot, 2), shm.audio(slot, 3)) };
            if given == 1 {
                ir[..frames].copy_from_slice(&il[..frames]);
            }
            self.input.l = il.as_ptr();
            self.input.r = ir.as_ptr();
            self.input.frames = frames as u32;
            // Automation (docs/automation-modes.md): de waarden bij het begin van de buffer, behalve wat de gebruiker vasthoudt.
            {
                let (unit, ranges, touched, last, applied) = (self.unit, &self.ranges, &self.touched, &mut self.last, &self.applied);
                shm.take_params(slot, |id, v| {
                    if touched.has(id) {
                        return;
                    }
                    let Ok(i) = ranges.binary_search_by_key(&id, |r| r.0) else { return };
                    let (_, min, max) = ranges[i];
                    unsafe { AudioUnitSetParameter(unit, id, GLOBAL, 0, min + v * (max - min), 0) };
                    let k = (id as usize) % last.len();
                    if last[k] != (id, v) {
                        last[k] = (id, v);
                        if let Ok(mut a) = applied.try_lock() {
                            if a.len() < a.capacity() {
                                a.push((id, v));
                            }
                        }
                    }
                });
            }
            if self.sc_ch > 0 {
                // Zonder sleutel bij dit verzoek: stilte op de sidechain.
                let (kl, kr) = unsafe { (shm.audio(slot, 4), shm.audio(slot, 5)) };
                if shm.key_channels(slot).load(Ordering::Acquire) == 0 {
                    kl[..frames].fill(0.0);
                    kr[..frames].fill(0.0);
                }
                self.side.l = kl.as_ptr();
                self.side.r = kr.as_ptr();
                self.side.frames = frames as u32;
            }
            let mut list = BufferList {
                count: self.out_ch as u32,
                buffers: [
                    Buffer { channels: 1, bytes: (frames * 4) as u32, data: ol.as_mut_ptr() as *mut c_void },
                    Buffer { channels: 1, bytes: (frames * 4) as u32, data: or.as_mut_ptr() as *mut c_void },
                ],
            };
            if self.instrument {
                let unit = self.unit;
                shm.events_for(slot, frames, &mut self.held, |e, ch| unsafe {
                    match e {
                        crate::shm::NoteEvent::On { frame, key, vel } => MusicDeviceMIDIEvent(unit, 0x90 | ch as u32, key as u32, vel.max(1) as u32, frame),
                        crate::shm::NoteEvent::Off { frame, key, vel } => MusicDeviceMIDIEvent(unit, 0x80 | ch as u32, key as u32, if vel == 0 { 64 } else { vel as u32 }, frame),
                        crate::shm::NoteEvent::AllOff { .. } => 0,
                        c @ crate::shm::NoteEvent::Ctl { frame, .. } => {
                            let (d, _) = c.midi(ch);
                            MusicDeviceMIDIEvent(unit, d[0] as u32, d[1] as u32, d[2] as u32, frame)
                        }
                    };
                });
            }
            let now = shm.transport();
            if let Some(prev) = self.clock.t.get() {
                self.clock.was_playing.set(prev.playing);
            }
            self.clock.t.set(now);
            let ts = TimeStamp { sample_time: self.sample_time, flags: 1, ..Default::default() };
            let mut flags = 0u32;
            let st = unsafe { AudioUnitRender(self.unit, &mut flags, &ts, 0, frames as u32, &mut list) };
            self.sample_time += frames as f64;
            if st == 0 {
                // De AU mag eigen buffers teruggeven: dan kopiëren.
                for (i, dst) in [ol.as_mut_ptr(), or.as_mut_ptr()].into_iter().enumerate().take(self.out_ch) {
                    let src = list.buffers[i].data as *const f32;
                    if !src.is_null() && src != dst as *const f32 {
                        unsafe { ptr::copy_nonoverlapping(src, dst, frames) };
                    }
                }
                shm.out_channels(slot).store(self.out_ch as u32, Ordering::Release);
            } else {
                ol[..frames].copy_from_slice(&il[..frames]);
                or[..frames].copy_from_slice(&ir[..frames]);
                shm.out_channels(slot).store(given as u32, Ordering::Release);
            }
        }
    }

    impl Inst {
        /// Het venster: de eigen Cocoa-view, anders AUGenericView. Hangt hem in
        /// `content` (de NSView van ons venster) en geeft zijn maat in punten.
        ///
        /// # Safety
        /// `content` is de content-view van een open NSWindow, op de hoofdthread.
        pub unsafe fn open_view(&mut self, content: *mut c_void) -> Result<(f64, f64), String> {
            use objc2::runtime::{AnyClass, AnyObject};
            use objc2::{msg_send, ClassType};
            use objc2_foundation::{NSRect, NSSize, NSString, NSURL};
            let _ = NSURL::class();
            let mut view: *mut AnyObject = ptr::null_mut();
            // De eigen view van de AU (AUv2 met CocoaUI).
            let mut info = CocoaViewInfo { bundle: ptr::null(), class: [ptr::null()] };
            let mut size = std::mem::size_of::<CocoaViewInfo>() as u32;
            if AudioUnitGetProperty(self.unit, PROP_COCOA_UI, GLOBAL, 0, &mut info as *mut _ as *mut c_void, &mut size) == 0 && !info.bundle.is_null() {
                let ns_bundle = AnyClass::get(c"NSBundle").ok_or("NSBundle")?;
                let bundle: *mut AnyObject = msg_send![ns_bundle, bundleWithURL: info.bundle as *mut AnyObject];
                if !bundle.is_null() {
                    let cls: *mut AnyClass = msg_send![bundle, classNamed: info.class[0] as *mut AnyObject];
                    if !cls.is_null() {
                        let obj: *mut AnyObject = msg_send![&*cls, alloc];
                        let obj: *mut AnyObject = msg_send![obj, init];
                        if !obj.is_null() {
                            view = msg_send![obj, uiViewForAudioUnit: AuRef(self.unit), withSize: NSSize::new(0.0, 0.0)];
                        }
                    }
                }
                CFRelease(info.bundle);
                if !info.class[0].is_null() {
                    CFRelease(info.class[0]);
                }
            }
            if view.is_null() {
                // Een AUv3: om zijn view controller vragen. Het antwoord komt in een block, soms
                // meteen, soms later op de hoofdthread (een AU buiten ons proces).
                if let Some(size) = self.request_v3_view(content) {
                    return Ok(size);
                }
            }
            if view.is_null() {
                // Apple's algemene view: een schuif per parameter.
                let generic = AnyClass::get(c"AUGenericView").ok_or("no window")?;
                let obj: *mut AnyObject = msg_send![generic, alloc];
                view = msg_send![obj, initWithAudioUnit: AuRef(self.unit)];
            }
            if view.is_null() {
                return Err("no window".into());
            }
            let _ = NSString::class();
            let frame: NSRect = msg_send![view, frame];
            let content = content as *mut AnyObject;
            let _: () = msg_send![content, addSubview: view];
            self.view = Some(view as *mut c_void);
            Ok((frame.size.width.max(200.0), frame.size.height.max(100.0)))
        }

        /// AUv3: de view controller aanvragen en (als hij er is) in `content` hangen.
        /// None: deze AU kent de vraag niet (AUv2), dan de algemene view.
        unsafe fn request_v3_view(&mut self, content: *mut c_void) -> Option<(f64, f64)> {
            use block2::RcBlock;
            use objc2::runtime::AnyObject;
            let state = Rc::new(RefCell::new(V3View { open: true, content, vc: ptr::null_mut(), view: ptr::null_mut(), resize: self.resize.clone() }));
            let st = state.clone();
            let unit = self.unit;
            let block = RcBlock::new(move |vc: *mut AnyObject| {
                attach_v3(&st, unit, vc);
            });
            let bp: *const block2::Block<dyn Fn(*mut AnyObject)> = &*block;
            let ok = AudioUnitSetProperty(self.unit, PROP_REQUEST_VIEW_CONTROLLER, GLOBAL, 0, &bp as *const _ as *const c_void, std::mem::size_of::<*const c_void>() as u32);
            if ok != 0 {
                return None;
            }
            self.v3 = Some(state);
            // Kwam het antwoord al (in ons proces): die maat. Anders een begin; de host past
            // het venster aan zodra de view er is (`resize`).
            Some(self.resize.borrow_mut().take().unwrap_or((480.0, 320.0)))
        }

        pub fn close_view(&mut self) {
            use objc2::msg_send;
            use objc2::runtime::AnyObject;
            if let Some(v) = self.view.take() {
                unsafe {
                    let _: () = msg_send![v as *mut AnyObject, removeFromSuperview];
                }
            }
            if let Some(st) = self.v3.take() {
                let mut s = st.borrow_mut();
                s.open = false;
                unsafe {
                    if !s.view.is_null() {
                        let _: () = msg_send![s.view as *mut AnyObject, removeFromSuperview];
                    }
                    if !s.vc.is_null() {
                        let _: () = msg_send![s.vc as *mut AnyObject, release];
                    }
                }
                s.vc = ptr::null_mut();
                s.view = ptr::null_mut();
            }
            self.resize.borrow_mut().take();
        }
    }

    /// De view controller van een AUv3 is er (of niet): zijn view in ons venster hangen, of
    /// bij geen view Apple's algemene view. Op de hoofdthread.
    unsafe fn attach_v3(st: &Rc<RefCell<V3View>>, unit: AudioUnit, vc: *mut objc2::runtime::AnyObject) {
        use objc2::msg_send;
        use objc2::runtime::{AnyClass, AnyObject};
        use objc2_foundation::{NSPoint, NSRect, NSSize};
        let mut s = st.borrow_mut();
        if !s.open {
            // Het venster is al dicht: de view controller is van ons (Copy-regel), loslaten.
            if !vc.is_null() {
                let _: () = msg_send![vc, release];
            }
            return;
        }
        let view: *mut AnyObject = if vc.is_null() {
            match AnyClass::get(c"AUGenericView") {
                Some(g) => {
                    let obj: *mut AnyObject = msg_send![g, alloc];
                    msg_send![obj, initWithAudioUnit: AuRef(unit)]
                }
                None => ptr::null_mut(),
            }
        } else {
            msg_send![vc, view]
        };
        if view.is_null() {
            return;
        }
        let mut size: NSSize = if vc.is_null() { NSSize::new(0.0, 0.0) } else { msg_send![vc, preferredContentSize] };
        if size.width < 1.0 || size.height < 1.0 {
            let f: NSRect = msg_send![view, frame];
            size = f.size;
        }
        if size.width < 50.0 || size.height < 50.0 {
            size = NSSize::new(480.0, 320.0);
        }
        let _: () = msg_send![view, setFrame: NSRect::new(NSPoint::new(0.0, 0.0), size)];
        // Meegroeien met het venster (breedte en hoogte).
        let _: () = msg_send![view, setAutoresizingMask: 18usize];
        let _: () = msg_send![s.content as *mut AnyObject, addSubview: view];
        s.vc = vc as *mut c_void;
        s.view = view as *mut c_void;
        *s.resize.borrow_mut() = Some((size.width, size.height));
    }

    impl Inst {
        /// ARA: renderen uit (AudioUnitUninitialize) en weer aan; regions wisselen mag alleen als het uit staat.
        pub fn set_rendering(&self, on: bool) {
            unsafe {
                if on {
                    AudioUnitInitialize(self.unit);
                } else {
                    AudioUnitUninitialize(self.unit);
                }
            }
        }
    }

    /// ARAAudioUnit.h: `ARAAudioUnitFactory` en `ARAAudioUnitPlugInExtensionBinding` (gepakt zoals ARA: per byte op x86).
    const ARA_MAGIC: u32 = u32::from_be_bytes(*b"Ara!");
    const PROP_ARA_FACTORY: u32 = u32::from_be_bytes(*b"AraF");
    const PROP_ARA_BINDING: u32 = u32::from_be_bytes(*b"AraE");
    #[cfg_attr(target_arch = "x86_64", repr(C, packed))]
    #[cfg_attr(not(target_arch = "x86_64"), repr(C))]
    struct AraFactoryProp {
        magic: u32,
        factory: *const crate::ara::api::ARAFactory,
    }
    #[cfg_attr(target_arch = "x86_64", repr(C, packed))]
    #[cfg_attr(not(target_arch = "x86_64"), repr(C))]
    struct AraBinding {
        magic: u32,
        controller: crate::ara::api::Ref,
        ext: *const crate::ara::api::ARAPlugInExtensionInstance,
        known: i32,
        assigned: i32,
    }

    impl Drop for Inst {
        fn drop(&mut self) {
            if let Some(a) = self.ara.as_mut() {
                a.detach();
            }
            self.close_view();
            if !self.listener.is_null() {
                unsafe { AUListenerDispose(self.listener) };
                self.listener = ptr::null_mut();
            }
            unsafe {
                AudioUnitUninitialize(self.unit);
                AudioComponentInstanceDispose(self.unit);
            }
        }
    }
}
