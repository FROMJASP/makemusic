//! Wat de motor en het hostproces elkaar zeggen buiten het geluid om: één
//! JSON-regel per bericht, de motor schrijft naar de standaardinvoer van de
//! host, de host antwoordt op zijn standaarduitvoer. Elk verzoek heeft een
//! nummer (`req`) dat in het antwoord terugkomt.

use serde::{Deserialize, Serialize};

/// Een plug-in zoals de scanner hem vindt.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PluginInfo {
    /// "clap" (later "vst3", "au").
    pub format: String,
    /// Het bestand of de bundel.
    pub path: String,
    /// De id binnen dat bestand (CLAP: com.maker.naam).
    pub id: String,
    pub name: String,
    pub vendor: String,
    pub version: String,
    /// CLAP-kenmerken: "audio-effect", "instrument", "reverb", ...
    #[serde(default)]
    pub features: Vec<String>,
}

/// ARA bij het laden (docs/ara.md): het model van het spoor en het archief met de bewerkingen van de plug-in (base64).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AraLoad {
    pub model: crate::ara::Model,
    #[serde(default)]
    pub archive: Option<String>,
}

/// Een parameter van een plug-in voor automation (docs/automation-modes.md): alles genormaliseerd, 0 tot 1, in elk
/// formaat hetzelfde. `steps` is het aantal stappen (0: traploos), `value` de waarde nu.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ParamInfo {
    pub id: u32,
    pub name: String,
    pub def: f64,
    pub value: f64,
    #[serde(default)]
    pub steps: u32,
}

/// Wat de gebruiker in het venster van een plug-in met een knop doet: beginnen, bewegen, loslaten.
pub const GESTURE_MOVE: u8 = 0;
pub const GESTURE_BEGIN: u8 = 1;
pub const GESTURE_END: u8 = 2;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "camelCase")]
pub enum Command {
    /// Een plug-in in een vak laden en klaarzetten om te rekenen.
    #[serde(rename_all = "camelCase")]
    Load { req: u64, slot: u32, format: String, path: String, id: String, sample_rate: u32, max_frames: u32, state: Option<String>, #[serde(default)] ara: Option<AraLoad> },
    /// ARA: een nieuw model (regions verplaatst, takes erbij of weg). De plug-in rendert even niet.
    AraUpdate { req: u64, slot: u32, model: crate::ara::Model },
    /// ARA: de bewerkingen van de plug-in (antwoord `State` met het archief).
    AraStore { req: u64, slot: u32 },
    /// ARA: deze region tonen in het venster van de plug-in.
    AraSelect { req: u64, slot: u32, region: String },
    Unload { req: u64, slot: u32 },
    /// De toestand van de plug-in (base64), om in het project te bewaren.
    GetState { req: u64, slot: u32 },
    SetState { req: u64, slot: u32, state: String },
    /// Plug-ins zoeken in deze mappen (en de standaardmappen).
    Scan { req: u64, paths: Vec<String> },
    Ping { req: u64 },
    /// Het eigen venster van de plug-in openen (of naar voren halen) en sluiten.
    OpenEditor { req: u64, slot: u32, title: String },
    /// De parameters die automation kunnen hebben (antwoord `Params`).
    Params { req: u64, slot: u32 },
    CloseEditor { req: u64, slot: u32 },
    /// Het gekoppelde rack (docs/rack.md): deze vakken openen en naast (of onder) elkaar vastzetten,
    /// op volgorde. Een lege lijst laat het rack los (de vensters blijven open).
    Rack { req: u64, slots: Vec<u32>, titles: Vec<String>, vertical: bool },
    Quit,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Reply {
    #[serde(rename_all = "camelCase")]
    /// `sidechain`: kanalen van de sidechain-ingang (0: geen).
    Loaded { req: u64, slot: u32, name: String, inputs: u32, outputs: u32, latency: u32, #[serde(default)] sidechain: u32, #[serde(default)] ara: bool },
    Done { req: u64 },
    State { req: u64, state: String },
    Plugins { req: u64, plugins: Vec<PluginInfo>, failed: Vec<String> },
    Error { req: u64, message: String },
    /// Uit zichzelf: de plug-in meldt een nieuwe vertraging, of dat zijn toestand veranderde.
    Latency { slot: u32, frames: u32 },
    Dirty { slot: u32 },
    Params { req: u64, params: Vec<ParamInfo> },
    /// Een knop in het venster van de plug-in (zie GESTURE_*); waarde 0 tot 1.
    Param { slot: u32, id: u32, value: f64, phase: u8 },
    /// Het venster van de plug-in ging dicht (de gebruiker sloot het).
    EditorClosed { slot: u32 },
    Log { message: String },
}

impl Reply {
    pub fn req(&self) -> Option<u64> {
        match self {
            Reply::Loaded { req, .. } | Reply::Done { req } | Reply::State { req, .. } | Reply::Plugins { req, .. } | Reply::Params { req, .. } | Reply::Error { req, .. } => Some(*req),
            _ => None,
        }
    }
}

/// Base64 zonder extra crate: de toestand van een plug-in als tekst in het project.
pub mod b64 {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    pub fn encode(b: &[u8]) -> String {
        let mut s = String::with_capacity(b.len().div_ceil(3) * 4);
        for c in b.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            for i in 0..4 {
                if i <= c.len() {
                    s.push(T[(n >> (18 - 6 * i)) as usize & 63] as char);
                } else {
                    s.push('=');
                }
            }
        }
        s
    }

    pub fn decode(s: &str) -> Option<Vec<u8>> {
        let mut out = Vec::with_capacity(s.len() / 4 * 3);
        let mut buf = 0u32;
        let mut bits = 0;
        for ch in s.bytes() {
            if ch == b'=' || ch.is_ascii_whitespace() {
                continue;
            }
            let v = T.iter().position(|t| *t == ch)? as u32;
            buf = buf << 6 | v;
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                out.push((buf >> bits) as u8);
                buf &= (1 << bits) - 1;
            }
        }
        Some(out)
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn heen_en_terug() {
            // Met de hand: "Man" is "TWFu", "Ma" is "TWE=", "M" is "TQ==".
            assert_eq!(super::encode(b"Man"), "TWFu");
            assert_eq!(super::encode(b"Ma"), "TWE=");
            assert_eq!(super::encode(b"M"), "TQ==");
            let all: Vec<u8> = (0..=255).collect();
            assert_eq!(super::decode(&super::encode(&all)).unwrap(), all);
        }
    }
}
