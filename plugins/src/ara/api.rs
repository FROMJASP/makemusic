//! De C-API van ARA 2 (Celemony ARA SDK 2.3, `ARA_API/ARAInterface.h`, Apache 2.0), alleen wat een host nodig heeft.
//! Met de hand overgezet: de volgorde van de velden is de ABI. ARA pakt structs op x86 met 1 byte, op ARM met 8
//! (`#pragma pack`); vandaar `ara!`. Een veld van een gepakte struct lezen we alleen als waarde (geen verwijzing).

#![allow(non_camel_case_types, non_snake_case, dead_code)]

use std::ffi::{c_char, c_void};

macro_rules! ara {
    ($(#[$m:meta])* pub struct $name:ident { $($(#[$fm:meta])* pub $f:ident : $t:ty),* $(,)? }) => {
        $(#[$m])*
        #[cfg_attr(any(target_arch = "x86_64", target_arch = "x86"), repr(C, packed))]
        #[cfg_attr(not(any(target_arch = "x86_64", target_arch = "x86")), repr(C))]
        #[derive(Clone, Copy)]
        pub struct $name { $($(#[$fm])* pub $f: $t),* }
    };
}

pub type ARABool = i32;
pub type ARASize = usize;
pub type ARAInt32 = i32;
pub type ARAContentType = i32;
pub type ARAContentGrade = i32;
pub type ARAContentUpdateFlags = i32;
pub type ARAUtf8String = *const c_char;
pub type ARAPersistentID = *const c_char;
pub type Ref = *mut c_void;
pub type HostRef = *mut c_void;

pub const TRUE: ARABool = 1;
pub const FALSE: ARABool = 0;

pub const API_2_0_FINAL: i32 = 4;
pub const API_2_3_FINAL: i32 = 6;

pub const CONTENT_NOTES: ARAContentType = 10;
pub const CONTENT_TEMPO: ARAContentType = 20;
pub const CONTENT_BAR_SIGNATURES: ARAContentType = 21;
pub const GRADE_ADJUSTED: ARAContentGrade = 2;
pub const GRADE_INITIAL: ARAContentGrade = 0;

pub const ROLE_PLAYBACK_RENDERER: i32 = 1;
pub const ROLE_EDITOR_RENDERER: i32 = 2;
pub const ROLE_EDITOR_VIEW: i32 = 4;
pub const ROLES_ALL: i32 = 7;

pub const CLAP_EXT_ARA_FACTORY: &std::ffi::CStr = c"org.ara-audio.ara.factory/2";
pub const CLAP_EXT_ARA_FACTORY_COMPAT: &std::ffi::CStr = c"org.ara-audio.ara.factory.draft/2";
pub const CLAP_EXT_ARA_PLUGINEXTENSION: &std::ffi::CStr = c"org.ara-audio.ara.pluginextension/2";
pub const CLAP_EXT_ARA_PLUGINEXTENSION_COMPAT: &std::ffi::CStr = c"org.ara-audio.ara.pluginextension.draft/2";
pub const CLAP_FEATURE_ARA_SUPPORTED: &str = "ara:supported";
pub const CLAP_FEATURE_ARA_REQUIRED: &str = "ara:required";

ara!(pub struct ARAColor { pub r: f32, pub g: f32, pub b: f32 });
ara!(pub struct ARADocumentProperties { pub structSize: ARASize, pub name: ARAUtf8String });
ara!(pub struct ARAMusicalContextProperties { pub structSize: ARASize, pub name: ARAUtf8String, pub orderIndex: i32, pub color: *const ARAColor });
ara!(pub struct ARARegionSequenceProperties { pub structSize: ARASize, pub name: ARAUtf8String, pub orderIndex: i32, pub musicalContextRef: Ref, pub color: *const ARAColor });
ara!(pub struct ARAAudioSourceProperties {
    pub structSize: ARASize,
    pub name: ARAUtf8String,
    pub persistentID: ARAPersistentID,
    pub sampleCount: i64,
    pub sampleRate: f64,
    pub channelCount: i32,
    pub merits64BitSamples: ARABool,
    pub channelArrangementDataType: i32,
    pub channelArrangement: *const c_void,
});
ara!(pub struct ARAAudioModificationProperties { pub structSize: ARASize, pub name: ARAUtf8String, pub persistentID: ARAPersistentID });
ara!(pub struct ARAPlaybackRegionProperties {
    pub structSize: ARASize,
    pub transformationFlags: i32,
    pub startInModificationTime: f64,
    pub durationInModificationTime: f64,
    pub startInPlaybackTime: f64,
    pub durationInPlaybackTime: f64,
    pub musicalContextRef: Ref,
    pub regionSequenceRef: Ref,
    pub name: ARAUtf8String,
    pub color: *const ARAColor,
});
ara!(pub struct ARAContentTimeRange { pub start: f64, pub duration: f64 });
ara!(pub struct ARAContentTempoEntry { pub timePosition: f64, pub quarterPosition: f64 });
ara!(pub struct ARAContentBarSignature { pub numerator: i32, pub denominator: i32, pub position: f64 });
ara!(pub struct ARAContentNote {
    pub frequency: f32,
    pub pitchNumber: i32,
    pub volume: f32,
    pub startPosition: f64,
    pub attackDuration: f64,
    pub noteDuration: f64,
    pub signalDuration: f64,
});

// Host-kant: tabellen die wij invullen.
ara!(pub struct ARAAudioAccessControllerInterface {
    pub structSize: ARASize,
    pub createAudioReaderForSource: unsafe extern "C" fn(HostRef, HostRef, ARABool) -> HostRef,
    pub readAudioSamples: unsafe extern "C" fn(HostRef, HostRef, i64, i64, *const *mut c_void) -> ARABool,
    pub destroyAudioReader: unsafe extern "C" fn(HostRef, HostRef),
});
ara!(pub struct ARAArchivingControllerInterface {
    pub structSize: ARASize,
    pub getArchiveSize: unsafe extern "C" fn(HostRef, HostRef) -> ARASize,
    pub readBytesFromArchive: unsafe extern "C" fn(HostRef, HostRef, ARASize, ARASize, *mut u8) -> ARABool,
    pub writeBytesToArchive: unsafe extern "C" fn(HostRef, HostRef, ARASize, ARASize, *const u8) -> ARABool,
    pub notifyDocumentArchivingProgress: unsafe extern "C" fn(HostRef, f32),
    pub notifyDocumentUnarchivingProgress: unsafe extern "C" fn(HostRef, f32),
    pub getDocumentArchiveID: unsafe extern "C" fn(HostRef, HostRef) -> ARAPersistentID,
});
ara!(pub struct ARAContentAccessControllerInterface {
    pub structSize: ARASize,
    pub isMusicalContextContentAvailable: unsafe extern "C" fn(HostRef, HostRef, ARAContentType) -> ARABool,
    pub getMusicalContextContentGrade: unsafe extern "C" fn(HostRef, HostRef, ARAContentType) -> ARAContentGrade,
    pub createMusicalContextContentReader: unsafe extern "C" fn(HostRef, HostRef, ARAContentType, *const ARAContentTimeRange) -> HostRef,
    pub isAudioSourceContentAvailable: unsafe extern "C" fn(HostRef, HostRef, ARAContentType) -> ARABool,
    pub getAudioSourceContentGrade: unsafe extern "C" fn(HostRef, HostRef, ARAContentType) -> ARAContentGrade,
    pub createAudioSourceContentReader: unsafe extern "C" fn(HostRef, HostRef, ARAContentType, *const ARAContentTimeRange) -> HostRef,
    pub getContentReaderEventCount: unsafe extern "C" fn(HostRef, HostRef) -> i32,
    pub getContentReaderDataForEvent: unsafe extern "C" fn(HostRef, HostRef, i32) -> *const c_void,
    pub destroyContentReader: unsafe extern "C" fn(HostRef, HostRef),
});
ara!(pub struct ARAModelUpdateControllerInterface {
    pub structSize: ARASize,
    pub notifyAudioSourceAnalysisProgress: unsafe extern "C" fn(HostRef, HostRef, i32, f32),
    pub notifyAudioSourceContentChanged: unsafe extern "C" fn(HostRef, HostRef, *const ARAContentTimeRange, ARAContentUpdateFlags),
    pub notifyAudioModificationContentChanged: unsafe extern "C" fn(HostRef, HostRef, *const ARAContentTimeRange, ARAContentUpdateFlags),
    pub notifyPlaybackRegionContentChanged: unsafe extern "C" fn(HostRef, HostRef, *const ARAContentTimeRange, ARAContentUpdateFlags),
    pub notifyDocumentDataChanged: unsafe extern "C" fn(HostRef),
});
ara!(pub struct ARAPlaybackControllerInterface {
    pub structSize: ARASize,
    pub requestStartPlayback: unsafe extern "C" fn(HostRef),
    pub requestStopPlayback: unsafe extern "C" fn(HostRef),
    pub requestSetPlaybackPosition: unsafe extern "C" fn(HostRef, f64),
    pub requestSetCycleRange: unsafe extern "C" fn(HostRef, f64, f64),
    pub requestEnableCycle: unsafe extern "C" fn(HostRef, ARABool),
});
ara!(pub struct ARADocumentControllerHostInstance {
    pub structSize: ARASize,
    pub audioAccessControllerHostRef: HostRef,
    pub audioAccessControllerInterface: *const ARAAudioAccessControllerInterface,
    pub archivingControllerHostRef: HostRef,
    pub archivingControllerInterface: *const ARAArchivingControllerInterface,
    pub contentAccessControllerHostRef: HostRef,
    pub contentAccessControllerInterface: *const ARAContentAccessControllerInterface,
    pub modelUpdateControllerHostRef: HostRef,
    pub modelUpdateControllerInterface: *const ARAModelUpdateControllerInterface,
    pub playbackControllerHostRef: HostRef,
    pub playbackControllerInterface: *const ARAPlaybackControllerInterface,
});

ara!(pub struct ARAStoreObjectsFilter {
    pub structSize: ARASize,
    pub documentData: ARABool,
    pub audioSourceRefsCount: ARASize,
    pub audioSourceRefs: *const Ref,
    pub audioModificationRefsCount: ARASize,
    pub audioModificationRefs: *const Ref,
});
ara!(pub struct ARARestoreObjectsFilter {
    pub structSize: ARASize,
    pub documentData: ARABool,
    pub audioSourceIDsCount: ARASize,
    pub audioSourceArchiveIDs: *const ARAPersistentID,
    pub audioSourceCurrentIDs: *const ARAPersistentID,
    pub audioModificationIDsCount: ARASize,
    pub audioModificationArchiveIDs: *const ARAPersistentID,
    pub audioModificationCurrentIDs: *const ARAPersistentID,
});

type F = Option<unsafe extern "C" fn()>;
// Plug-in-kant: tabellen die de plug-in invult. Alleen wat we aanroepen heeft een echt type; de rest houdt zijn plek.
ara!(pub struct ARADocumentControllerInterface {
    pub structSize: ARASize,
    pub destroyDocumentController: unsafe extern "C" fn(Ref),
    pub getFactory: F,
    pub beginEditing: unsafe extern "C" fn(Ref),
    pub endEditing: unsafe extern "C" fn(Ref),
    pub notifyModelUpdates: unsafe extern "C" fn(Ref),
    pub beginRestoringDocumentFromArchive: F,
    pub endRestoringDocumentFromArchive: F,
    pub storeDocumentToArchive: F,
    pub updateDocumentProperties: unsafe extern "C" fn(Ref, *const ARADocumentProperties),
    pub createMusicalContext: unsafe extern "C" fn(Ref, HostRef, *const ARAMusicalContextProperties) -> Ref,
    pub updateMusicalContextProperties: unsafe extern "C" fn(Ref, Ref, *const ARAMusicalContextProperties),
    pub updateMusicalContextContent: unsafe extern "C" fn(Ref, Ref, *const ARAContentTimeRange, ARAContentUpdateFlags),
    pub destroyMusicalContext: unsafe extern "C" fn(Ref, Ref),
    pub createAudioSource: unsafe extern "C" fn(Ref, HostRef, *const ARAAudioSourceProperties) -> Ref,
    pub updateAudioSourceProperties: unsafe extern "C" fn(Ref, Ref, *const ARAAudioSourceProperties),
    pub updateAudioSourceContent: unsafe extern "C" fn(Ref, Ref, *const ARAContentTimeRange, ARAContentUpdateFlags),
    pub enableAudioSourceSamplesAccess: unsafe extern "C" fn(Ref, Ref, ARABool),
    pub deactivateAudioSourceForUndoHistory: unsafe extern "C" fn(Ref, Ref, ARABool),
    pub destroyAudioSource: unsafe extern "C" fn(Ref, Ref),
    pub createAudioModification: unsafe extern "C" fn(Ref, Ref, HostRef, *const ARAAudioModificationProperties) -> Ref,
    pub cloneAudioModification: unsafe extern "C" fn(Ref, Ref, HostRef, *const ARAAudioModificationProperties) -> Ref,
    pub updateAudioModificationProperties: unsafe extern "C" fn(Ref, Ref, *const ARAAudioModificationProperties),
    pub deactivateAudioModificationForUndoHistory: unsafe extern "C" fn(Ref, Ref, ARABool),
    pub destroyAudioModification: unsafe extern "C" fn(Ref, Ref),
    pub createPlaybackRegion: unsafe extern "C" fn(Ref, Ref, HostRef, *const ARAPlaybackRegionProperties) -> Ref,
    pub updatePlaybackRegionProperties: unsafe extern "C" fn(Ref, Ref, *const ARAPlaybackRegionProperties),
    pub destroyPlaybackRegion: unsafe extern "C" fn(Ref, Ref),
    pub isAudioSourceContentAvailable: unsafe extern "C" fn(Ref, Ref, ARAContentType) -> ARABool,
    pub isAudioSourceContentAnalysisIncomplete: unsafe extern "C" fn(Ref, Ref, ARAContentType) -> ARABool,
    pub requestAudioSourceContentAnalysis: unsafe extern "C" fn(Ref, Ref, ARASize, *const ARAContentType),
    pub getAudioSourceContentGrade: unsafe extern "C" fn(Ref, Ref, ARAContentType) -> ARAContentGrade,
    pub createAudioSourceContentReader: unsafe extern "C" fn(Ref, Ref, ARAContentType, *const ARAContentTimeRange) -> Ref,
    pub isAudioModificationContentAvailable: F,
    pub getAudioModificationContentGrade: F,
    pub createAudioModificationContentReader: F,
    pub isPlaybackRegionContentAvailable: unsafe extern "C" fn(Ref, Ref, ARAContentType) -> ARABool,
    pub getPlaybackRegionContentGrade: F,
    pub createPlaybackRegionContentReader: unsafe extern "C" fn(Ref, Ref, ARAContentType, *const ARAContentTimeRange) -> Ref,
    pub getContentReaderEventCount: unsafe extern "C" fn(Ref, Ref) -> i32,
    pub getContentReaderDataForEvent: unsafe extern "C" fn(Ref, Ref, i32) -> *const c_void,
    pub destroyContentReader: unsafe extern "C" fn(Ref, Ref),
    pub createRegionSequence: unsafe extern "C" fn(Ref, HostRef, *const ARARegionSequenceProperties) -> Ref,
    pub updateRegionSequenceProperties: unsafe extern "C" fn(Ref, Ref, *const ARARegionSequenceProperties),
    pub destroyRegionSequence: unsafe extern "C" fn(Ref, Ref),
    pub getPlaybackRegionHeadAndTailTime: unsafe extern "C" fn(Ref, Ref, *mut f64, *mut f64),
    pub restoreObjectsFromArchive: unsafe extern "C" fn(Ref, HostRef, *const ARARestoreObjectsFilter) -> ARABool,
    pub storeObjectsToArchive: unsafe extern "C" fn(Ref, HostRef, *const ARAStoreObjectsFilter) -> ARABool,
});
ara!(pub struct ARADocumentControllerInstance { pub structSize: ARASize, pub documentControllerRef: Ref, pub documentControllerInterface: *const ARADocumentControllerInterface });
ara!(pub struct ARAInterfaceConfiguration { pub structSize: ARASize, pub desiredApiGeneration: i32, pub assertFunctionAddress: *const c_void });
ara!(pub struct ARAFactory {
    pub structSize: ARASize,
    pub lowestSupportedApiGeneration: i32,
    pub highestSupportedApiGeneration: i32,
    pub factoryID: ARAPersistentID,
    pub initializeARAWithConfiguration: unsafe extern "C" fn(*const ARAInterfaceConfiguration),
    pub uninitializeARA: unsafe extern "C" fn(),
    pub plugInName: ARAUtf8String,
    pub manufacturerName: ARAUtf8String,
    pub informationURL: ARAUtf8String,
    pub version: ARAUtf8String,
    pub createDocumentControllerWithDocument: unsafe extern "C" fn(*const ARADocumentControllerHostInstance, *const ARADocumentProperties) -> *const ARADocumentControllerInstance,
    pub documentArchiveID: ARAPersistentID,
    pub compatibleDocumentArchiveIDsCount: ARASize,
    pub compatibleDocumentArchiveIDs: *const ARAPersistentID,
    pub analyzeableContentTypesCount: ARASize,
    pub analyzeableContentTypes: *const ARAContentType,
    pub supportedPlaybackTransformationFlags: i32,
    pub supportsStoringAudioFileChunks: ARABool,
});
ara!(pub struct ARAPlaybackRendererInterface { pub structSize: ARASize, pub addPlaybackRegion: unsafe extern "C" fn(Ref, Ref), pub removePlaybackRegion: unsafe extern "C" fn(Ref, Ref) });
ara!(pub struct ARAEditorRendererInterface {
    pub structSize: ARASize,
    pub addPlaybackRegion: unsafe extern "C" fn(Ref, Ref),
    pub removePlaybackRegion: unsafe extern "C" fn(Ref, Ref),
    pub addRegionSequence: unsafe extern "C" fn(Ref, Ref),
    pub removeRegionSequence: unsafe extern "C" fn(Ref, Ref),
});
ara!(pub struct ARAViewSelection {
    pub structSize: ARASize,
    pub playbackRegionRefsCount: ARASize,
    pub playbackRegionRefs: *const Ref,
    pub regionSequenceRefsCount: ARASize,
    pub regionSequenceRefs: *const Ref,
    pub timeRange: *const ARAContentTimeRange,
});
ara!(pub struct ARAEditorViewInterface {
    pub structSize: ARASize,
    pub notifySelection: unsafe extern "C" fn(Ref, *const ARAViewSelection),
    pub notifyHideRegionSequences: unsafe extern "C" fn(Ref, ARASize, *const Ref),
});
ara!(pub struct ARAPlugInExtensionInstance {
    pub structSize: ARASize,
    pub plugInExtensionRef: Ref,
    pub plugInExtensionInterface: *const c_void,
    pub playbackRendererRef: Ref,
    pub playbackRendererInterface: *const ARAPlaybackRendererInterface,
    pub editorRendererRef: Ref,
    pub editorRendererInterface: *const ARAEditorRendererInterface,
    pub editorViewRef: Ref,
    pub editorViewInterface: *const ARAEditorViewInterface,
});

/// `clap_ara_factory` (ARACLAP.h).
#[repr(C)]
pub struct ClapAraFactory {
    pub get_factory_count: unsafe extern "C" fn(*const ClapAraFactory) -> u32,
    pub get_ara_factory: unsafe extern "C" fn(*const ClapAraFactory, u32) -> *const ARAFactory,
    pub get_plugin_id: unsafe extern "C" fn(*const ClapAraFactory, u32) -> *const c_char,
}
/// `clap_ara_plugin_extension` (ARACLAP.h). De plug-in is een `clap_plugin *`.
#[repr(C)]
pub struct ClapAraPluginExtension {
    pub get_factory: unsafe extern "C" fn(*const c_void) -> *const ARAFactory,
    pub bind_to_document_controller: unsafe extern "C" fn(*const c_void, Ref, i32, i32) -> *const ARAPlugInExtensionInstance,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::mem::{offset_of, size_of};
    /// Maten en plekken uit de C-headers, gemeten met clang op ARA SDK 2.3 (arm64: pack 8, x86_64: pack 1).
    #[test]
    fn maten_kloppen_met_de_headers() {
        let arm = cfg!(not(any(target_arch = "x86_64", target_arch = "x86")));
        let (src, pr, note, mc, rs, store, restore) = if arm { (64, 80, 48, 32, 40, 48, 64) } else { (60, 76, 44, 28, 36, 44, 60) };
        assert_eq!(size_of::<ARAAudioSourceProperties>(), src);
        assert_eq!(size_of::<ARAPlaybackRegionProperties>(), pr);
        assert_eq!(size_of::<ARAContentNote>(), note);
        assert_eq!(size_of::<ARAMusicalContextProperties>(), mc);
        assert_eq!(size_of::<ARARegionSequenceProperties>(), rs);
        assert_eq!(size_of::<ARAStoreObjectsFilter>(), store);
        assert_eq!(size_of::<ARARestoreObjectsFilter>(), restore);
        assert_eq!(size_of::<ARAFactory>(), 128);
        assert_eq!(size_of::<ARADocumentControllerHostInstance>(), 88);
        assert_eq!(size_of::<ARAPlugInExtensionInstance>(), 72);
        assert_eq!(size_of::<ARAContentBarSignature>(), 16);
        assert_eq!(size_of::<ARAViewSelection>(), 48);
        assert_eq!(offset_of!(ARADocumentControllerInterface, createPlaybackRegion), 200);
        assert_eq!(offset_of!(ARADocumentControllerInterface, getContentReaderEventCount), 312);
        assert_eq!(offset_of!(ARADocumentControllerInterface, restoreObjectsFromArchive), 368);
        assert_eq!(size_of::<ARADocumentControllerInterface>(), 384);
    }
}
