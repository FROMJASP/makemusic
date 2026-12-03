//! Status en meters als vaste binaire indeling (zware sessies stap 9).
//!
//! Het scherm vraagt elk beeld de status van de motor. Als JSON is dat bij 150 sporen
//! honderden getallen als tekst heen en weer, met serde_json hier en JSON.parse daar.
//! Echt gedeeld geheugen tussen Rust en een WebView bestaat niet op alle systemen
//! (WKWebView kent het niet; alleen WebView2 op Windows heeft een SharedBuffer), dus
//! gaat het als ruwe bytes in één antwoord (`tauri::ipc::Response`): het scherm krijgt
//! een ArrayBuffer en leest de getallen met een DataView, zonder tekst ertussen.
//!
//! Indeling, versie 1, little-endian. Lees `src/lib/statusBin.ts` mee als je iets
//! verandert: beide kanten moeten precies dit kennen.
//!
//! | plek | soort | wat |
//! |---|---|---|
//! | 0 | u32 | `MAGIC` ("OMS1") |
//! | 4 | u32 | vlaggen: 1 playing, 2 recording, 4 render_rt, 8 render_group, 16 output_latency bekend, 32 input_latency bekend |
//! | 8 | u32 | buffer_frames |
//! | 12 | u32 | position.bar |
//! | 16 | u32 | position.beat |
//! | 20 | u32 | render_block |
//! | 24 | u32 | render_workers |
//! | 28 | u32 | aantal ingangen `ni` |
//! | 32 | u32 | aantal sporen `nt` |
//! | 36 | u32 | 0 (gereserveerd) |
//! | 40 | f64 | frame |
//! | 48 | f64 | position.fraction |
//! | 56 | f64 | laps |
//! | 64 | f64 | dropouts |
//! | 72 | f64 | disk_misses |
//! | 80 | f64 | disk_mb |
//! | 88 | f64 | output_latency_ms (0 als onbekend) |
//! | 96 | f64 | input_latency_ms (0 als onbekend) |
//! | 104 | f64 | render_late |
//! | 112 | f32 × ni | piek per ingang |
//! | daarna | f32 × 2·nt | per spoor links, rechts |
//! | daarna | f32 × 2 | master links, rechts |

use ohmydaw_engine::Status;

pub const MAGIC: u32 = u32::from_le_bytes(*b"OMS1");
pub const HEADER: usize = 112;

pub fn pack(st: &Status) -> Vec<u8> {
    let ni = st.peaks.len();
    let nt = st.track_peaks.len();
    let mut out = Vec::with_capacity(HEADER + 4 * (ni + 2 * nt + 2));
    let flags = st.playing as u32
        | (st.recording as u32) << 1
        | (st.render_rt as u32) << 2
        | (st.render_group as u32) << 3
        | (st.output_latency_ms.is_some() as u32) << 4
        | (st.input_latency_ms.is_some() as u32) << 5;
    for v in [
        MAGIC,
        flags,
        st.buffer_frames,
        st.position.bar,
        st.position.beat,
        st.render_block,
        st.render_workers,
        ni as u32,
        nt as u32,
        0,
    ] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    for v in [
        st.frame as f64,
        st.position.fraction,
        st.laps as f64,
        st.dropouts as f64,
        st.disk_misses as f64,
        st.disk_mb,
        st.output_latency_ms.unwrap_or(0.0),
        st.input_latency_ms.unwrap_or(0.0),
        st.render_late as f64,
    ] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    debug_assert_eq!(out.len(), HEADER);
    for p in &st.peaks {
        out.extend_from_slice(&p.to_le_bytes());
    }
    for [l, r] in &st.track_peaks {
        out.extend_from_slice(&l.to_le_bytes());
        out.extend_from_slice(&r.to_le_bytes());
    }
    for v in st.master_peaks {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use ohmydaw_engine::tempo::Position;

    fn status() -> Status {
        Status {
            playing: true,
            frame: 48_000 * 3600 * 5,
            position: Position { bar: 12, beat: 3, fraction: 0.25 },
            recording: false,
            peaks: vec![0.5, 0.25],
            track_peaks: vec![[0.125, 1.5], [0.0, 0.75]],
            master_peaks: [0.9, 0.8],
            output_latency_ms: Some(5.5),
            input_latency_ms: None,
            dropouts: 3,
            buffer_frames: 128,
            laps: 2,
            disk_misses: 7,
            disk_mb: 134.5,
            render_block: 384,
            render_rt: true,
            render_late: 1,
            render_workers: 6,
            render_group: false,
        }
    }

    fn u32_at(b: &[u8], at: usize) -> u32 {
        u32::from_le_bytes(b[at..at + 4].try_into().unwrap())
    }
    fn f64_at(b: &[u8], at: usize) -> f64 {
        f64::from_le_bytes(b[at..at + 8].try_into().unwrap())
    }
    fn f32_at(b: &[u8], at: usize) -> f32 {
        f32::from_le_bytes(b[at..at + 4].try_into().unwrap())
    }

    #[test]
    fn indeling_zoals_beschreven() {
        let b = pack(&status());
        assert_eq!(b.len(), HEADER + 4 * (2 + 4 + 2));
        assert_eq!(&b[0..4], b"OMS1");
        assert_eq!(u32_at(&b, 4), 1 | 4 | 16);
        assert_eq!(u32_at(&b, 8), 128);
        assert_eq!(u32_at(&b, 12), 12);
        assert_eq!(u32_at(&b, 16), 3);
        assert_eq!(u32_at(&b, 20), 384);
        assert_eq!(u32_at(&b, 24), 6);
        assert_eq!(u32_at(&b, 28), 2);
        assert_eq!(u32_at(&b, 32), 2);
        assert_eq!(f64_at(&b, 40), 864_000_000.0);
        assert_eq!(f64_at(&b, 48), 0.25);
        assert_eq!(f64_at(&b, 56), 2.0);
        assert_eq!(f64_at(&b, 64), 3.0);
        assert_eq!(f64_at(&b, 72), 7.0);
        assert_eq!(f64_at(&b, 80), 134.5);
        assert_eq!(f64_at(&b, 88), 5.5);
        assert_eq!(f64_at(&b, 96), 0.0);
        assert_eq!(f64_at(&b, 104), 1.0);
        assert_eq!([f32_at(&b, 112), f32_at(&b, 116)], [0.5, 0.25]);
        assert_eq!([f32_at(&b, 120), f32_at(&b, 124), f32_at(&b, 128), f32_at(&b, 132)], [0.125, 1.5, 0.0, 0.75]);
        assert_eq!([f32_at(&b, 136), f32_at(&b, 140)], [0.9, 0.8]);
    }
}
