//! ARA 2 (docs/ara.md): een plug-in die het hele geluid van de regions van een spoor ziet (Melodyne, RX, VocAlign).
//! `api` is de C-API van de SDK in Rust, `doc` het document in het hostproces.

pub mod api;
pub mod doc;

pub use doc::{bind_clap, clap_factory, Document, Model, RegionSpec, SourceSpec};

/// Een plug-in-instantie gebonden aan zijn document (CLAP, VST3 of AU). Wie dit bewaart zet `detach` vóór de instantie
/// weggaat, en laat het document pas daarna gaan (de spec eist die volgorde).
pub struct Bound {
    pub doc: Document,
    pub ext: *const api::ARAPlugInExtensionInstance,
    /// Hoe vaak de plug-in al zei dat iets veranderde (de motor hoort Dirty als dat getal oploopt).
    pub seen: u32,
}

impl Bound {
    /// Het document maken en `bind` laten binden (die geeft de extensie-instantie, of null).
    ///
    /// # Safety
    /// `factory` is een geldige ARA-factory; `bind` bindt een instantie die nog niet rendert.
    pub unsafe fn new(factory: *const api::ARAFactory, a: &crate::proto::AraLoad, bind: impl FnOnce(&Document) -> *const api::ARAPlugInExtensionInstance) -> Result<Bound, String> {
        let archive = a.archive.as_deref().and_then(crate::host::b64_decode);
        let mut doc = unsafe { Document::new(factory, &a.model, archive.as_deref()) }?;
        let ext = bind(&doc);
        if ext.is_null() {
            return Err("the plug-in did not bind to ARA".into());
        }
        unsafe { doc.attach(ext) };
        Ok(Bound { doc, ext, seen: 0 })
    }
    pub fn detach(&mut self) {
        self.doc.detach(self.ext);
    }
}

/// Het transport voor één buffer (CLAP): waar op de tijdlijn en of het loopt. Een ARA-renderer speelt zijn regions op
/// deze plek; ook gewone plug-ins met tempo-sync gebruiken het.
pub fn clap_transport(seconds: f64, quarters: f64, bpm: f64, sig: (u16, u16), playing: bool) -> clack_host::events::event_types::TransportEvent {
    use clack_host::events::event_types::{TransportEvent, TransportFlags};
    use clack_host::events::{EventFlags, EventHeader};
    use clack_host::utils::{BeatTime, SecondsTime};
    let mut flags = TransportFlags::HAS_SECONDS_TIMELINE | TransportFlags::HAS_BEATS_TIMELINE | TransportFlags::HAS_TEMPO | TransportFlags::HAS_TIME_SIGNATURE;
    if playing {
        flags |= TransportFlags::IS_PLAYING;
    }
    TransportEvent {
        header: EventHeader::new_core(0, EventFlags::empty()),
        flags,
        song_pos_beats: BeatTime::from_float(quarters),
        song_pos_seconds: SecondsTime::from_float(seconds),
        tempo: bpm,
        tempo_inc: 0.0,
        loop_start_beats: BeatTime::from_int(0),
        loop_end_beats: BeatTime::from_int(0),
        loop_start_seconds: SecondsTime::from_int(0),
        loop_end_seconds: SecondsTime::from_int(0),
        bar_start: BeatTime::from_int(0),
        bar_number: 0,
        time_signature_numerator: sig.0,
        time_signature_denominator: sig.1,
    }
}

/// `clap_audio_port_configuration_request` (CLAP 1.2, configurable-audio-ports).
#[repr(C)]
struct PortRequest {
    is_input: bool,
    port_index: u32,
    channel_count: u32,
    port_type: *const std::ffi::c_char,
    port_details: *const std::ffi::c_void,
}
#[repr(C)]
struct ConfigurablePorts {
    can_apply_configuration: unsafe extern "C" fn(*const std::ffi::c_void, *const PortRequest, u32) -> bool,
    apply_configuration: unsafe extern "C" fn(*const std::ffi::c_void, *const PortRequest, u32) -> bool,
}

/// Een CLAP-plug-in vragen om zijn hoofdpoorten in `channels` kanalen (1 of 2), vóór activate. ARA-plug-ins beginnen
/// vaak mono; zonder dit krijgt een stereo-take één kanaal. Geeft true als de plug-in het aannam.
///
/// # Safety
/// `plugin` is een geïnitialiseerde, niet-actieve `clap_plugin *`.
pub unsafe fn clap_configure_ports(plugin: *const std::ffi::c_void, get_extension: unsafe extern "C" fn(*const std::ffi::c_void, *const std::ffi::c_char) -> *const std::ffi::c_void, channels: u32) -> bool {
    let mut ext = unsafe { get_extension(plugin, c"clap.configurable-audio-ports/1".as_ptr()) } as *const ConfigurablePorts;
    if ext.is_null() {
        ext = unsafe { get_extension(plugin, c"clap.configurable-audio-ports.draft1".as_ptr()) } as *const ConfigurablePorts;
    }
    if ext.is_null() {
        return false;
    }
    let kind = if channels == 1 { c"mono" } else { c"stereo" };
    let req = [
        PortRequest { is_input: true, port_index: 0, channel_count: channels, port_type: kind.as_ptr(), port_details: std::ptr::null() },
        PortRequest { is_input: false, port_index: 0, channel_count: channels, port_type: kind.as_ptr(), port_details: std::ptr::null() },
    ];
    unsafe { ((*ext).can_apply_configuration)(plugin, req.as_ptr(), 2) && ((*ext).apply_configuration)(plugin, req.as_ptr(), 2) }
}
