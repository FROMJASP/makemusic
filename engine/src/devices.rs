//! Welke geluidsapparaten er zijn en wat ze kunnen.
//!
//! Op Windows zijn er meerdere "hosts": WASAPI (altijd) en ASIO (met de
//! feature `asio` en een ASIO-driver). ASIO is de weg naar kleine buffers.
//! Op de Mac is er alleen CoreAudio, op Linux ALSA (en JACK of PipeWire als
//! die features aan staan).

use cpal::traits::{DeviceTrait, HostTrait};
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    /// Stabiele sleutel, zoals "coreaudio:BuiltInSpeakerDevice".
    pub id: String,
    pub host: String,
    pub name: String,
    pub input_channels: u16,
    pub output_channels: u16,
    /// Gangbare samplerates die het apparaat aankan.
    pub sample_rates: Vec<u32>,
    /// Kleinste en grootste buffer in monsters, als het apparaat dat zegt.
    pub buffer_min: Option<u32>,
    pub buffer_max: Option<u32>,
    pub default_input: bool,
    pub default_output: bool,
}

const RATES: [u32; 6] = [44_100, 48_000, 88_200, 96_000, 176_400, 192_000];

pub fn list() -> Vec<DeviceInfo> {
    let mut out = vec![];
    for host_id in cpal::available_hosts() {
        let Ok(host) = cpal::host_from_id(host_id) else { continue };
        let default_in = host.default_input_device().and_then(|d| d.id().ok()).map(|i| i.to_string());
        let default_out = host.default_output_device().and_then(|d| d.id().ok()).map(|i| i.to_string());
        let Ok(devices) = host.devices() else { continue };
        for d in devices {
            let Ok(id) = d.id() else { continue };
            let id = id.to_string();
            let name = d.description().map(|x| x.name().to_string()).unwrap_or_else(|_| id.clone());
            let mut info = DeviceInfo {
                id: id.clone(),
                host: format!("{host_id:?}"),
                name,
                input_channels: 0,
                output_channels: 0,
                sample_rates: vec![],
                buffer_min: None,
                buffer_max: None,
                default_input: default_in.as_deref() == Some(id.as_str()),
                default_output: default_out.as_deref() == Some(id.as_str()),
            };
            let mut ranges = vec![];
            if let Ok(cfgs) = d.supported_input_configs() {
                for c in cfgs {
                    info.input_channels = info.input_channels.max(c.channels());
                    ranges.push(c);
                }
            }
            if let Ok(cfgs) = d.supported_output_configs() {
                for c in cfgs {
                    info.output_channels = info.output_channels.max(c.channels());
                    ranges.push(c);
                }
            }
            for r in &ranges {
                for rate in RATES {
                    if r.min_sample_rate() <= rate && rate <= r.max_sample_rate() && !info.sample_rates.contains(&rate) {
                        info.sample_rates.push(rate);
                    }
                }
                if let cpal::SupportedBufferSize::Range { min, max } = r.buffer_size() {
                    info.buffer_min = Some(info.buffer_min.map_or(*min, |m| m.min(*min)));
                    info.buffer_max = Some(info.buffer_max.map_or(*max, |m| m.max(*max)));
                }
            }
            info.sample_rates.sort_unstable();
            out.push(info);
        }
    }
    out
}

/// Zoekt een apparaat op zijn sleutel, of de standaard als er geen is.
pub fn find(id: Option<&str>, input: bool) -> Option<cpal::Device> {
    match id {
        Some(id) => {
            let parsed: cpal::DeviceId = id.parse().ok()?;
            let host = cpal::host_from_id(parsed.host()).ok()?;
            host.device_by_id(&parsed)
        }
        None => {
            let host = cpal::default_host();
            if input {
                host.default_input_device()
            } else {
                host.default_output_device()
            }
        }
    }
}
