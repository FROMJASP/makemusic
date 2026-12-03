//! Time-stretch en pitch-shift voor OhMyDAW (docs/stretch.md).
//!
//! Het algoritme is Signalsmith Stretch (MIT, `vendor/`): een phase vocoder die per
//! frequentieband de fase van de dichtstbijzijnde piek volgt (phase locking), met een
//! eigen behandeling van transiënten. Transponeren doet het algoritme ook, maar dat zat
//! bij lage tonen tot 11 cent ernaast (gemeten, docs/stretch.md); de motor transponeert
//! daarom met stretchen plus resamplen (de sinc van de tape-stand), dat is op de cent.
//! Voor drums is er ook een ritmische stand (`render_slices`): knippen op de aanslagen en elk
//! stuk op zijn plek zetten, zonder de klap uit te smeren. Wij geven het een `warp`: per punt een plek in de
//! uitvoer en de plek in de invoer die daar moet klinken. Tussen de punten rechte
//! lijnen; zo volgt een region een tempokaart met wisselingen en ramps.
//!
//! Alles hier is offline: alloceert, rekent sneller dan realtime, nooit op een
//! audiothread. De motor rekent een elastische region vooraf uit (engine/src/stretch.rs)
//! en speelt daarna gewoon monsters, zodat afspelen en exporteren hetzelfde klinken.

use std::os::raw::{c_double, c_float, c_int};

#[repr(C)]
struct Raw {
    _p: [u8; 0],
}

extern "C" {
    fn omd_stretch_new(channels: c_int, sample_rate: c_float, cheaper: c_int) -> *mut Raw;
    fn omd_stretch_free(h: *mut Raw);
    fn omd_stretch_input_latency(h: *mut Raw) -> c_int;
    fn omd_stretch_output_latency(h: *mut Raw) -> c_int;
    fn omd_stretch_block(h: *mut Raw) -> c_int;
    fn omd_stretch_interval(h: *mut Raw) -> c_int;
    fn omd_stretch_seek(h: *mut Raw, input: *const *const c_float, frames: c_int, rate: c_double);
    fn omd_stretch_process(h: *mut Raw, input: *const *const c_float, in_frames: c_int, output: *const *mut c_float, out_frames: c_int);
}

/// Eén stretcher (Signalsmith Stretch, vaste seed: dezelfde invoer geeft dezelfde uitvoer).
pub struct Stretcher {
    raw: *mut Raw,
    channels: usize,
}

unsafe impl Send for Stretcher {}

impl Stretcher {
    /// `cheaper`: kleiner venster, minder rekenwerk (voor voorbeelden en metingen).
    pub fn new(channels: usize, sample_rate: f32, cheaper: bool) -> Stretcher {
        let channels = channels.max(1);
        let raw = unsafe { omd_stretch_new(channels as c_int, sample_rate, cheaper as c_int) };
        assert!(!raw.is_null());
        Stretcher { raw, channels }
    }
    pub fn input_latency(&self) -> usize {
        unsafe { omd_stretch_input_latency(self.raw) as usize }
    }
    pub fn output_latency(&self) -> usize {
        unsafe { omd_stretch_output_latency(self.raw) as usize }
    }
    pub fn block(&self) -> usize {
        unsafe { omd_stretch_block(self.raw) as usize }
    }
    pub fn interval(&self) -> usize {
        unsafe { omd_stretch_interval(self.raw) as usize }
    }
    pub fn seek(&mut self, input: &[Vec<f32>], rate: f64) {
        let ptrs: Vec<*const f32> = input.iter().take(self.channels).map(|c| c.as_ptr()).collect();
        let n = input.first().map(|c| c.len()).unwrap_or(0);
        unsafe { omd_stretch_seek(self.raw, ptrs.as_ptr(), n as c_int, rate) }
    }
    /// `input` en `output` per kanaal; alle invoerkanalen even lang, net als de uitvoer.
    pub fn process(&mut self, input: &[Vec<f32>], in_frames: usize, output: &mut [Vec<f32>], out_frames: usize) {
        assert!(input.len() >= self.channels && output.len() >= self.channels);
        assert!(input.iter().take(self.channels).all(|c| c.len() >= in_frames));
        assert!(output.iter().take(self.channels).all(|c| c.len() >= out_frames));
        let ip: Vec<*const f32> = input.iter().take(self.channels).map(|c| c.as_ptr()).collect();
        let op: Vec<*mut f32> = output.iter_mut().take(self.channels).map(|c| c.as_mut_ptr()).collect();
        unsafe { omd_stretch_process(self.raw, ip.as_ptr(), in_frames as c_int, op.as_ptr(), out_frames as c_int) }
    }
}

impl Drop for Stretcher {
    fn drop(&mut self) {
        unsafe { omd_stretch_free(self.raw) }
    }
}

/// Een warp: oplopende punten (uitvoer, invoer), beide in monsters. Voor het eerste en
/// na het laatste punt loopt de lijn door met de helling van het eerste of laatste stuk.
#[derive(Clone, Debug, PartialEq)]
pub struct Warp {
    pts: Vec<(f64, f64)>,
}

impl Warp {
    /// Minstens twee punten met oplopende uitvoer; anders None.
    pub fn new(mut pts: Vec<(f64, f64)>) -> Option<Warp> {
        pts.retain(|(a, b)| a.is_finite() && b.is_finite());
        pts.dedup_by(|b, a| b.0 <= a.0 + 1e-9);
        if pts.len() < 2 {
            return None;
        }
        Some(Warp { pts })
    }
    /// Een vaste verhouding: uitvoer `n` is invoer `from + n * ratio`.
    pub fn linear(from: f64, ratio: f64, len: f64) -> Warp {
        Warp { pts: vec![(0.0, from), (len.max(1.0), from + len.max(1.0) * ratio)] }
    }
    pub fn points(&self) -> &[(f64, f64)] {
        &self.pts
    }
    /// Welke plek in de invoer bij uitvoer `n` hoort.
    pub fn at(&self, n: f64) -> f64 {
        let p = &self.pts;
        let k = match p.iter().position(|q| q.0 > n) {
            Some(0) => 0,
            Some(i) => i - 1,
            None => p.len() - 2,
        };
        let (a, b) = (p[k], p[k + 1]);
        a.1 + (n - a.0) * (b.1 - a.1) / (b.0 - a.0)
    }
    /// Welke uitvoer bij invoer `f` hoort (de warp loopt op, dus dit is eenduidig).
    pub fn inv(&self, f: f64) -> f64 {
        let p = &self.pts;
        let k = match p.iter().position(|q| q.1 > f) {
            Some(0) => 0,
            Some(i) => i - 1,
            None => p.len() - 2,
        };
        let (a, b) = (p[k], p[k + 1]);
        if (b.1 - a.1).abs() < 1e-12 {
            return a.0;
        }
        a.0 + (f - a.1) * (b.0 - a.0) / (b.1 - a.1)
    }
    /// De helling (invoer per uitvoer) rond `n`.
    pub fn slope(&self, n: f64) -> f64 {
        (self.at(n + 1.0) - self.at(n)).max(1e-6)
    }
}

/// Hoeveel uitvoer per aanroep: hoe fijn een tempoverloop gevolgd wordt.
pub const CHUNK: usize = 256;

/// Rekent `len` monsters uitvoer: uitvoer `n` klinkt als invoer `warp.at(n)`, op dezelfde
/// toonhoogte. `read(from, bufs)` vult elk kanaal van `bufs` met invoer vanaf monster
/// `from` (buiten de opname: stilte). Zo komen ook de monsters vóór en na het stuk mee, en
/// begint en eindigt het zonder inzwaaien.
pub fn render(channels: usize, sample_rate: f32, warp: &Warp, len: usize, cheaper: bool, mut read: impl FnMut(i64, &mut [Vec<f32>])) -> Vec<Vec<f32>> {
    let ch = channels.max(1);
    let mut st = Stretcher::new(ch, sample_rate, cheaper);
    let lin = st.input_latency() as f64;
    let lout = st.output_latency();
    let pre = st.block() + st.interval();
    // Uitvoer `j` van de stroom klinkt als het midden van de invoer die er `lout` eerder
    // lag (dat is de invoerkop min `lin`). We voeren dus zo dat het midden bij `j` op
    // F(j - 2 lout) ligt, en gooien de eerste `2 lout` weg (nagemeten met de klap-test).
    let skip = 2 * lout;
    let total = len + skip;
    let need = |j: usize| (warp.at(j as f64 - lout as f64) + lin).round() as i64;
    let mut at = need(0);
    let mut buf: Vec<Vec<f32>> = (0..ch).map(|_| vec![0f32; pre]).collect();
    read(at - pre as i64, &mut buf);
    st.seek(&buf, warp.slope(-(skip as f64)));
    let mut out: Vec<Vec<f32>> = (0..ch).map(|_| vec![0f32; total]).collect();
    let mut tmp: Vec<Vec<f32>> = (0..ch).map(|_| vec![0f32; CHUNK]).collect();
    let mut j = 0;
    while j < total {
        let m = CHUNK.min(total - j);
        let to = need(j + m).max(at);
        let k = (to - at) as usize;
        for c in buf.iter_mut() {
            c.resize(k.max(1), 0.0);
        }
        if k > 0 {
            read(at, &mut buf);
        }
        st.process(&buf, k, &mut tmp, m);
        for (o, t) in out.iter_mut().zip(&tmp) {
            o[j..j + m].copy_from_slice(&t[..m]);
        }
        at = to;
        j += m;
    }
    for o in out.iter_mut() {
        o.drain(..skip);
    }
    out
}


// ---------------------------------------------------------------------------- ritmisch

/// Hop voor het zoeken van aanslagen (monsters bij 48 kHz: ruim 5 ms).
const HOP: usize = 256;

/// Waar de aanslagen zitten (klappen, plukken, medeklinkers): plekken in `x` waar de energie
/// van de hoge kant (verschil tussen opeenvolgende monsters) ineens veel groter is dan net
/// daarvoor. Minstens `min_gap` monsters uit elkaar. Elke plek ligt een paar milliseconden
/// vóór de aanslag, in de stilte ervoor.
pub fn onsets(x: &[f32], sample_rate: f32) -> Vec<usize> {
    let hops = x.len() / HOP;
    if hops < 4 {
        return vec![];
    }
    let mut e = vec![0f64; hops];
    for (h, v) in e.iter_mut().enumerate() {
        let a = h * HOP;
        let mut acc = 0.0;
        for i in a.max(1)..a + HOP {
            let d = (x[i] - x[i - 1]) as f64;
            acc += d * d;
        }
        *v = acc / HOP as f64;
    }
    let peak = e.iter().cloned().fold(0.0, f64::max);
    let floor = peak * 1e-4 + 1e-10;
    let min_gap = (0.05 * sample_rate as f64) as usize / HOP;
    let mut out: Vec<usize> = vec![];
    let mut last: Option<usize> = None;
    for h in 2..hops {
        // Vergelijken met het gemiddelde van de 8 hops ervoor (een klap boven een vlak geluid).
        let from = h.saturating_sub(8);
        let before = e[from..h].iter().sum::<f64>() / (h - from) as f64;
        if e[h] > floor && e[h] > 6.0 * before + floor && e[h] >= e[h - 1] {
            if last.is_some_and(|l| h - l < min_gap.max(1)) {
                continue;
            }
            last = Some(h);
            // Binnen de hop: het eerste monster waar het verschil boven een kwart van de top komt,
            // en dan 1 ms terug.
            let a = (h - 1) * HOP;
            let top = (a + 1..(h + 1) * HOP).map(|i| (x[i] - x[i - 1]).abs()).fold(0.0f32, f32::max);
            let first = (a + 1..(h + 1) * HOP).find(|&i| (x[i] - x[i - 1]).abs() >= top * 0.25).unwrap_or(h * HOP);
            out.push(first.saturating_sub((sample_rate / 1000.0) as usize));
        }
    }
    out
}

/// Zoals `render`, maar ritmisch (Rhythmic in Pro Tools, Slicing in Logic): het geluid wordt
/// geknipt op de aanslagen en elk stuk speelt op zijn eigen snelheid op de plek die de warp
/// zegt. Een klap blijft een klap, zonder voor-echo. Langzamer: na een stuk even stil (met een
/// korte fade); sneller: het stuk wordt afgekapt (ook met een fade).
pub fn render_slices(channels: usize, sample_rate: f32, warp: &Warp, len: usize, mut read: impl FnMut(i64, &mut [Vec<f32>])) -> Vec<Vec<f32>> {
    let ch = channels.max(1);
    // Het stuk van de invoer dat meedoet, met een seconde marge voor de aanslag vóór het begin.
    let margin = sample_rate as f64;
    let i0 = (warp.at(0.0).min(warp.at(len as f64)) - margin).floor() as i64;
    let i1 = (warp.at(0.0).max(warp.at(len as f64)) + margin).ceil() as i64;
    let n = (i1 - i0).max(1) as usize;
    let mut src: Vec<Vec<f32>> = (0..ch).map(|_| vec![0f32; n]).collect();
    read(i0, &mut src);
    let mono: Vec<f32> = (0..n).map(|i| src.iter().map(|c| c[i]).sum::<f32>()).collect();
    let mut cuts: Vec<i64> = onsets(&mono, sample_rate).into_iter().map(|o| o as i64 + i0).collect();
    cuts.insert(0, i0);
    let fade = ((sample_rate * 0.004) as usize).max(1);
    let rise = ((sample_rate * 0.0005) as usize).max(1);
    let mut out: Vec<Vec<f32>> = (0..ch).map(|_| vec![0f32; len]).collect();
    for (k, &a) in cuts.iter().enumerate() {
        let b = cuts.get(k + 1).copied().unwrap_or(i1);
        // Waar dit stuk in de uitvoer begint en waar het volgende begint.
        let oa = warp.inv(a as f64).round() as i64;
        let ob = if k + 1 < cuts.len() { warp.inv(b as f64).round() as i64 } else { len as i64 };
        if ob <= 0 || oa >= len as i64 {
            continue;
        }
        // Hoeveel invoer er in het stuk zit, en hoeveel plek de uitvoer heeft.
        let room = (ob - oa).max(0) as usize;
        let own = (b - a).max(0) as usize;
        let play = room.min(own);
        for j in 0..play {
            let o = oa + j as i64;
            if o < 0 || o >= len as i64 {
                continue;
            }
            // Fade in (kort, tegen een tik) en fade uit aan het eind van wat er speelt.
            let mut g = 1.0f32;
            if k > 0 && j < rise {
                g = j as f32 / rise as f32;
            }
            let left = play - j;
            if left <= fade && (play < own || room > own) {
                g *= left as f32 / fade as f32;
            }
            let si = (a - i0) as usize + j;
            for (c, oc) in out.iter_mut().enumerate() {
                oc[o as usize] += src[c][si] * g;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: f32 = 48000.0;

    fn sine(freq: f64, n: usize) -> Vec<f32> {
        (0..n).map(|i| (0.5 * (2.0 * std::f64::consts::PI * freq * i as f64 / SR as f64).sin()) as f32).collect()
    }

    fn reader(x: &[f32]) -> impl FnMut(i64, &mut [Vec<f32>]) + '_ {
        move |from, bufs| {
            for c in bufs.iter_mut() {
                for (i, v) in c.iter_mut().enumerate() {
                    let p = from + i as i64;
                    *v = if p >= 0 && (p as usize) < x.len() { x[p as usize] } else { 0.0 };
                }
            }
        }
    }

    /// De grondtoon via nuldoorgangen (de toon is zuiver, dus dat volstaat).
    fn freq(x: &[f32]) -> f64 {
        let mut n = 0;
        let (mut first, mut last) = (None, 0);
        for i in 1..x.len() {
            if x[i - 1] < 0.0 && x[i] >= 0.0 {
                n += 1;
                first.get_or_insert(i);
                last = i;
            }
        }
        (n - 1) as f64 / ((last - first.unwrap()) as f64 / SR as f64)
    }

    fn rms(x: &[f32]) -> f64 {
        (x.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / x.len() as f64).sqrt()
    }

    #[test]
    fn langer_houdt_de_toon() {
        // 440 Hz anderhalf keer zo lang: nog steeds 440 Hz, even hard.
        let x = sine(440.0, 96000);
        let len = 144000;
        let y = render(1, SR, &Warp::linear(0.0, 96000.0 / len as f64, len as f64), len, false, reader(&x));
        assert_eq!(y[0].len(), len);
        let mid = &y[0][20000..120000];
        assert!((freq(mid) - 440.0).abs() < 1.0, "{}", freq(mid));
        assert!((rms(mid) / rms(&x[10000..80000]) - 1.0).abs() < 0.1, "{}", rms(mid));
    }

    #[test]
    fn korter_houdt_de_toon() {
        let x = sine(330.0, 96000);
        let len = 60000;
        let y = render(1, SR, &Warp::linear(0.0, 96000.0 / len as f64, len as f64), len, false, reader(&x));
        assert!((freq(&y[0][10000..50000]) - 330.0).abs() < 1.0);
    }

    #[test]
    fn een_klap_valt_waar_de_warp_hem_zet() {
        // Een tik op 1 s in de invoer; twee keer zo lang: hij hoort op 2 s.
        let mut x = vec![0f32; 96000];
        for (i, v) in x[48000..48048].iter_mut().enumerate() {
            *v = (1.0 - i as f32 / 48.0) * if i % 2 == 0 { 1.0 } else { -1.0 };
        }
        let len = 192000;
        let y = render(1, SR, &Warp::linear(0.0, 0.5, len as f64), len, false, reader(&x));
        let peak = y[0].iter().enumerate().max_by(|a, b| a.1.abs().total_cmp(&b.1.abs())).unwrap().0;
        let ms = (peak as f64 - 96000.0) / 48.0;
        assert!(ms.abs() < 12.0, "klap {ms} ms ernaast");
    }

    fn drums(n: usize) -> (Vec<f32>, Vec<usize>) {
        let mut x = vec![0f32; n];
        let mut s = 12345u32;
        let at: Vec<usize> = (0..n / 24000 - 1).map(|k| 4000 + k * 24000).collect();
        for &a in &at {
            for i in 0..4800 {
                s ^= s << 13;
                s ^= s >> 17;
                s ^= s << 5;
                x[a + i] += ((s as f32 / u32::MAX as f32) * 2.0 - 1.0) * (-(i as f32) / 400.0).exp();
            }
        }
        (x, at)
    }

    #[test]
    fn aanslagen_vinden() {
        let (x, at) = drums(192000);
        let found = onsets(&x, SR);
        assert_eq!(found.len(), at.len(), "{found:?}");
        for (f, a) in found.iter().zip(&at) {
            assert!(*a >= *f && a - f < 150, "{f} {a}");
        }
        // Een vlakke toon heeft er geen (behalve het begin).
        assert!(onsets(&sine(220.0, 96000), SR).len() <= 1);
    }

    #[test]
    fn ritmisch_houdt_klappen_heel() {
        // Anderhalf keer zo lang: elke klap op zijn plek (x 1,5), en vóór de klap stil.
        let (x, at) = drums(192000);
        let len = 288000;
        let w = Warp::linear(0.0, 192000.0 / len as f64, len as f64);
        let y = render_slices(1, SR, &w, len, reader(&x));
        let cuts = onsets(&x, SR);
        for (k, &a) in at.iter().enumerate().skip(1).take(at.len() - 2) {
            // Het stuk begint op zijn knip (net voor de klap), op de plek die de warp zegt, en
            // speelt dan op zijn eigen snelheid: de klap ligt minder dan een milliseconde later.
            let c = cuts[k];
            let o = (c as f64 * 1.5).round() as usize + (a - c);
            assert!((o as f64 - a as f64 * 1.5).abs() < 48.0);
            let pre: f64 = y[0][o - 1440..o - 100].iter().map(|v| (*v as f64).powi(2)).sum();
            let post: f64 = y[0][o..o + 480].iter().map(|v| (*v as f64).powi(2)).sum();
            assert!(10.0 * (pre / post).log10() < -60.0, "voor-echo bij {a}");
            // De klap zelf is het origineel, monster voor monster.
            assert_eq!(y[0][o + 10], x[a + 10]);
        }
        // Korter: ook op zijn plek.
        let len = 150000;
        let k = len as f64 / 192000.0;
        let w = Warp::linear(0.0, 192000.0 / len as f64, len as f64);
        let y = render_slices(1, SR, &w, len, reader(&x));
        let o = (cuts[3] as f64 * k).round() as usize + (at[3] - cuts[3]);
        assert_eq!(y[0][o + 10], x[at[3] + 10]);
    }

    #[test]
    fn de_warp_volgt_een_verloop() {
        // Eerst gelijk, dan twee keer zo traag: een tik op 1,5 s in de invoer komt op 2 s.
        let w = Warp::new(vec![(0.0, 0.0), (48000.0, 48000.0), (144000.0, 96000.0)]).unwrap();
        assert_eq!(w.at(96000.0), 72000.0);
        assert_eq!(w.at(200000.0), 124000.0);
        assert_eq!(w.at(-10.0), -10.0);
        assert_eq!(w.inv(72000.0), 96000.0);
        assert_eq!(w.inv(124000.0), 200000.0);
    }

    #[test]
    fn steeds_hetzelfde() {
        // Vaste seed: ook sterk vertraagd (met toeval in de fase) dezelfde uitvoer.
        let x = sine(500.0, 48000);
        let w = Warp::linear(0.0, 0.3, 160000.0);
        let a = render(1, SR, &w, 160000, false, reader(&x));
        let b = render(1, SR, &w, 160000, false, reader(&x));
        assert!(a == b);
    }
}
