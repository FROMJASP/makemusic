//! Audio Units (macOS) in het hostproces: AUv2-effecten via de C-API van
//! AudioToolbox (een systeemframework; geen licentie die botst). Ook AUv3-
//! effecten die het systeem als AudioComponent aanbiedt laden zo.
//!
//! - Zoeken: alle componenten van soort `aufx` en `aumf`. Id: "soort:subsoort:maker" (vier tekens elk).
//! - Rekenen: de ingang komt via een render-callback uit het gedeelde geheugen,
//!   `AudioUnitRender` schrijft de uitgang erheen. Float32, niet-geïnterleaved.
//! - Toestand: de ClassInfo (een property list), binair bewaard.
//! - Venster: de eigen Cocoa-view van de AU, anders Apple's algemene view
//!   (AUGenericView uit CoreAudioKit: schuiven voor alle parameters).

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
    use std::ffi::c_void;
    use std::ptr;
    use std::sync::atomic::Ordering;

    use crate::proto::PluginInfo;
    use crate::shm::{Shm, MAX_FRAMES};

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
        fn AudioUnitRender(u: AudioUnit, flags: *mut u32, ts: *const TimeStamp, bus: u32, frames: u32, data: *mut BufferList) -> OSStatus;
        fn AudioUnitReset(u: AudioUnit, scope: u32, elem: u32) -> OSStatus;
        fn MusicDeviceMIDIEvent(u: AudioUnit, status: u32, data1: u32, data2: u32, offset: u32) -> OSStatus;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(x: CFTypeRef);
        fn CFStringGetCString(s: CFTypeRef, buf: *mut u8, len: isize, enc: u32) -> bool;
        fn CFPropertyListCreateData(a: CFTypeRef, plist: CFTypeRef, format: isize, opts: usize, err: *mut CFTypeRef) -> CFTypeRef;
        fn CFPropertyListCreateWithData(a: CFTypeRef, data: CFTypeRef, opts: usize, format: *mut isize, err: *mut CFTypeRef) -> CFTypeRef;
        fn CFDataCreate(a: CFTypeRef, bytes: *const u8, len: isize) -> CFTypeRef;
        fn CFDataGetLength(d: CFTypeRef) -> isize;
        fn CFDataGetBytePtr(d: CFTypeRef) -> *const u8;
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
    pub fn scan() -> Vec<PluginInfo> {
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
                    // aumu is een instrument (noten erin, geluid eruit).
                    features: vec![if kind == "aumu" { "instrument" } else { "audio-effect" }.into()],
                });
            }
        }
        out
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
    }

    /// Dezelfde AU op de audiothread van de host (renderen mag vanaf een andere thread).
    pub struct Proc {
        unit: AudioUnit,
        /// Blijft op een vaste plek (de render-callback wijst ernaar).
        input: Box<Input>,
        /// De sidechain op ingangselement 1 (als de AU er een heeft), ook op een vaste plek.
        side: Box<Input>,
        pub sc_ch: usize,
        pub in_ch: usize,
        pub out_ch: usize,
        sample_time: f64,
        /// Een instrument (aumu): de noten gaan erin als MIDI, en welke toetsen nu klinken.
        instrument: bool,
        held: crate::shm::Held,
    }

    unsafe impl Send for Proc {}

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
        pub fn load(id: &str, sample_rate: u32, max_frames: u32, state: Option<&[u8]>) -> Result<(Inst, Proc, String), String> {
            let parts: Vec<&str> = id.split(':').collect();
            let [k, s, m] = parts.as_slice() else { return Err("geen AU-id".into()) };
            let want = Desc { kind: fourcc(k).ok_or("id")?, sub: fourcc(s).ok_or("id")?, maker: fourcc(m).ok_or("id")?, ..Default::default() };
            let c = unsafe { AudioComponentFindNext(ptr::null_mut(), &want) };
            if c.is_null() {
                return Err(format!("{id} niet gevonden"));
            }
            let mut name: CFTypeRef = ptr::null();
            unsafe { AudioComponentCopyName(c, &mut name) };
            let full = cfstring(name);
            if !name.is_null() {
                unsafe { CFRelease(name) };
            }
            let mut unit: AudioUnit = ptr::null_mut();
            let st = unsafe { AudioComponentInstanceNew(c, &mut unit) };
            if st != 0 || unit.is_null() {
                return Err(format!("AU start niet ({st})"));
            }
            let sr = sample_rate as f64;
            let inst = Inst { unit, sr, view: None };
            let mut proc_ = Proc { unit, input: Box::new(Input { l: ptr::null(), r: ptr::null(), frames: 0 }), side: Box::new(Input { l: ptr::null(), r: ptr::null(), frames: 0 }), sc_ch: 0, in_ch: 2, out_ch: 2, sample_time: 0.0, instrument: *k == "aumu", held: Default::default() };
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
                    return Err(format!("AU start niet ({st})"));
                }
            }
            let n = full.split_once(": ").map(|(_, b)| b.to_string()).unwrap_or(full);
            Ok((inst, proc_, n))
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
                shm.events_for(slot, frames, &mut self.held, |e| unsafe {
                    match e {
                        crate::shm::NoteEvent::On { frame, key, vel } => MusicDeviceMIDIEvent(unit, 0x90, key as u32, vel.max(1) as u32, frame),
                        crate::shm::NoteEvent::Off { frame, key } => MusicDeviceMIDIEvent(unit, 0x80, key as u32, 0, frame),
                        crate::shm::NoteEvent::AllOff { .. } => 0,
                    };
                });
            }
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
                // Apple's algemene view: een schuif per parameter.
                let generic = AnyClass::get(c"AUGenericView").ok_or("geen venster")?;
                let obj: *mut AnyObject = msg_send![generic, alloc];
                view = msg_send![obj, initWithAudioUnit: AuRef(self.unit)];
            }
            if view.is_null() {
                return Err("geen venster".into());
            }
            let _ = NSString::class();
            let frame: NSRect = msg_send![view, frame];
            let content = content as *mut AnyObject;
            let _: () = msg_send![content, addSubview: view];
            self.view = Some(view as *mut c_void);
            Ok((frame.size.width.max(200.0), frame.size.height.max(100.0)))
        }

        pub fn close_view(&mut self) {
            use objc2::msg_send;
            use objc2::runtime::AnyObject;
            if let Some(v) = self.view.take() {
                unsafe {
                    let _: () = msg_send![v as *mut AnyObject, removeFromSuperview];
                }
            }
        }
    }

    impl Drop for Inst {
        fn drop(&mut self) {
            self.close_view();
            unsafe {
                AudioUnitUninitialize(self.unit);
                AudioComponentInstanceDispose(self.unit);
            }
        }
    }
}
