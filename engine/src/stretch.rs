//! Elastische regions: time-stretch en transponeren (docs/stretch.md).
//!
//! Een region met `elastic` (een warp, tijdbalk tegen bestand, en/of een toon) wordt vooraf uitgerekend,
//! buiten de audiothread, en daarna als gewone monsters gespeeld. Zo klinken afspelen,
//! export (`BounceJob`), freeze en bounce in place tot op het bitje hetzelfde: ze pakken
//! dezelfde uitgerekende take uit de cache.
//!
//! - Stretchen: Signalsmith Stretch (crate `ohmydaw-stretch`, MIT): phase vocoder met phase
//!   locking en transiëntbehandeling. De toon blijft, de lengte volgt de warp.
//! - Ritmisch (`mode: "rhythmic"`, drums): knippen op de aanslagen, elk stuk op zijn plek
//!   (`render_slices`): geen voor-echo, de klap blijft het origineel.
//! - Transponeren: stretchen met factor `m = 2^(halve tonen / 12)` en dan resamplen met `m`
//!   (de sinc van de tape-stand, `varispeed::Kernel`). Op de cent, ook bij lage tonen.
//!
//! De cache houdt een uitgerekende take vast zolang een arrangement hem gebruikt (Weak), zodat
//! een fader verschuiven of een export niets opnieuw rekent. Langer dan `DISK_SECONDS` gaat hij
//! (in de app) als float-wav naar de cachemap en speelt hij van schijf zoals een take (disk.rs):
//! honderd lange elastische sporen kosten dan geen gigabytes geheugen.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock, Weak};

use crate::arrange::{RegionSpec, Sample};
use crate::disk::DiskSource;
use crate::varispeed::Kernel;
use ohmydaw_stretch::Warp;

/// Transponeren tussen twee octaven omlaag en omhoog (de grenzen van de resampler).
pub const MAX_SEMITONES: f64 = 24.0;

/// Wat een elastische region nodig heeft, in monsters.
#[derive(Clone, Debug)]
pub struct Job {
    /// Punten (tijdbalk vanaf het begin van de region, plek in het bestand).
    pub warp: Vec<(f64, f64)>,
    /// Zoveel monsters op de tijdbalk.
    pub len: usize,
    pub semitones: f64,
    /// Knippen op de aanslagen in plaats van de phase vocoder (drums).
    pub rhythmic: bool,
}

impl Job {
    /// De opdracht voor region `r`, of None als hij gewoon speelt (niet elastisch, of een
    /// warp die precies een seconde per seconde is en geen toon). Zonder warp: de region
    /// zelf (`offset`, `length`) op zijn eigen snelheid.
    pub fn of(r: &RegionSpec, sr: f64) -> Option<Job> {
        let e = r.elastic.as_ref()?;
        let semitones = if e.pitch.is_finite() { e.pitch.clamp(-MAX_SEMITONES, MAX_SEMITONES) } else { 0.0 };
        let pts: Vec<(f64, f64)> = match &e.warp {
            w if w.len() >= 2 => w.iter().map(|(t, f)| (t * sr, f * sr)).collect(),
            _ => {
                let o = r.offset.max(0.0) * sr;
                vec![(0.0, o), (r.length.max(0.0) * sr, o + r.length.max(0.0) * sr)]
            }
        };
        let warp = Warp::new(pts)?;
        let pts = warp.points().to_vec();
        let len = pts.last()?.0.round() as i64;
        if len <= 0 {
            return None;
        }
        let plain = pts.iter().all(|(t, f)| (f - pts[0].1 - t).abs() < 0.25) && (pts[0].0).abs() < 0.25;
        if plain && semitones.abs() < 1e-6 {
            return None;
        }
        Some(Job { warp: pts, len: len as usize, semitones, rhythmic: e.mode.as_deref() == Some("rhythmic") })
    }

    /// Zelfde take (takes veranderen nooit: bewerken maakt een nieuwe), zelfde lengte en
    /// kanalen, zelfde opdracht: zelfde geluid. Blijft gelijk na een herstart (schijfcache).
    fn key(&self, take: &str, sample: &Sample, sr: u32) -> u64 {
        let mut h = DefaultHasher::new();
        take.hash(&mut h);
        sample.frames().hash(&mut h);
        sample.channel_count().hash(&mut h);
        sr.hash(&mut h);
        self.len.hash(&mut h);
        self.semitones.to_bits().hash(&mut h);
        self.rhythmic.hash(&mut h);
        for (a, b) in &self.warp {
            a.to_bits().hash(&mut h);
            b.to_bits().hash(&mut h);
        }
        // De versie van het rekenwerk: verandert het, dan niet de oude bestanden pakken.
        VERSION.hash(&mut h);
        h.finish()
    }

    /// Op de tijdbalk (monsters vanaf het begin) waar plek `file` (in monsters) van het
    /// bestand klinkt; voor fades die in seconden van het bestand gegeven zijn.
    pub fn timeline_of(&self, file: f64) -> f64 {
        let p = &self.warp;
        let k = match p.iter().position(|q| q.1 > file) {
            Some(0) => 0,
            Some(i) => i - 1,
            None => p.len() - 2,
        };
        let (a, b) = (p[k], p[k + 1]);
        if (b.1 - a.1).abs() < 1e-12 {
            return a.0;
        }
        a.0 + (file - a.1) * (b.0 - a.0) / (b.1 - a.1)
    }
}

/// Verandert het rekenwerk (ander algoritme, andere instellingen), hoog dit dan op.
const VERSION: u32 = 1;

/// Langer dan dit (seconden) gaat een uitgerekende region naar schijf, als er een map is.
pub const DISK_SECONDS: f64 = 5.0;

fn cache() -> &'static Mutex<HashMap<u64, Weak<Sample>>> {
    static C: OnceLock<Mutex<HashMap<u64, Weak<Sample>>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

fn dir_slot() -> &'static Mutex<Option<PathBuf>> {
    static D: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();
    D.get_or_init(|| Mutex::new(std::env::var_os("OHMYDAW_STRETCH_DIR").map(PathBuf::from)))
}

/// Waar uitgerekende regions op schijf komen (de app: zijn cachemap). Dan staat er van een
/// lange region net als van een take alleen de komende seconden in het geheugen (disk.rs),
/// en na een herstart hoeft niets opnieuw. Bestanden ouder dan 14 dagen gaan weg.
pub fn set_cache_dir(dir: PathBuf) {
    let _ = std::fs::create_dir_all(&dir);
    let old = dir.clone();
    std::thread::spawn(move || {
        let Ok(entries) = std::fs::read_dir(&old) else { return };
        let limit = std::time::Duration::from_secs(14 * 24 * 3600);
        for e in entries.flatten() {
            let stale = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > limit);
            if stale {
                let _ = std::fs::remove_file(e.path());
            }
        }
    });
    *dir_slot().lock().unwrap() = Some(dir);
}

/// Zoveel keer liep `render` (voor tests en metingen).
pub static RENDERS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// De uitgerekende take van `job` uit `sample` (uit de cache, van schijf, of nu uitgerekend).
/// Alloceert en rekent: nooit op een audiothread.
pub fn get(take: &str, sample: &Arc<Sample>, job: &Job, sr: u32) -> Arc<Sample> {
    let key = job.key(take, sample, sr);
    if let Some(hit) = cache().lock().unwrap().get(&key).and_then(|w| w.upgrade()) {
        return hit;
    }
    // `OHMYDAW_STRETCH_DISK_SECONDS`: een andere grens (verify:parity zet hem laag).
    let min = std::env::var("OHMYDAW_STRETCH_DISK_SECONDS").ok().and_then(|v| v.parse().ok()).unwrap_or(DISK_SECONDS);
    let dir = dir_slot().lock().unwrap().clone().filter(|_| job.len as f64 > min * sr as f64);
    let file = dir.as_ref().map(|d| d.join(format!("{key:016x}.wav")));
    let out = Arc::new(match &file {
        Some(f) => match DiskSource::open(f, sr).ok().filter(|d| d.frames() == job.len) {
            // Al eens uitgerekend (ook in een vorige sessie): alleen even aanraken tegen opruimen.
            Some(d) => {
                let _ = std::fs::File::options().append(true).open(f).and_then(|h| h.set_modified(std::time::SystemTime::now()));
                Sample::from_disk(d)
            }
            None => {
                let ch = render(sample, job, sr);
                match write_wav(f, &ch, sr).and_then(|_| DiskSource::open(f, sr)) {
                    Ok(d) => Sample::from_disk(d),
                    Err(_) => Sample::mem(ch),
                }
            }
        },
        None => Sample::mem(render(sample, job, sr)),
    });
    let mut c = cache().lock().unwrap();
    c.retain(|_, w| w.strong_count() > 0);
    c.insert(key, Arc::downgrade(&out));
    out
}

/// Float-wav, eerst onder een tijdelijke naam (een half bestand wordt nooit gelezen).
fn write_wav(path: &std::path::Path, channels: &[Vec<f32>], sr: u32) -> Result<(), String> {
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension(format!("tmp{}", std::process::id()));
    let spec = hound::WavSpec { channels: channels.len().max(1) as u16, sample_rate: sr, bits_per_sample: 32, sample_format: hound::SampleFormat::Float };
    {
        let mut w = hound::WavWriter::create(&tmp, spec).map_err(|e| e.to_string())?;
        let frames = channels.first().map(|c| c.len()).unwrap_or(0);
        for i in 0..frames {
            for c in channels {
                w.write_sample(c[i]).map_err(|e| e.to_string())?;
            }
        }
        w.finalize().map_err(|e| e.to_string())?;
    }
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// Alle elastische regions van een spec vooraf uitrekenen, verdeeld over de kernen.
/// Geeft de takes terug: houd ze vast tot het arrangement gebouwd is (dan staan ze in de
/// cache en kost `get` niets).
pub fn prepare(spec: &crate::arrange::ArrangementSpec, samples: &HashMap<String, Arc<Sample>>, sr: u32) -> Vec<Arc<Sample>> {
    let mut todo: Vec<(String, Arc<Sample>, Job)> = vec![];
    let mut hits = vec![];
    let mut seen = std::collections::HashSet::new();
    {
        let c = cache().lock().unwrap();
        for t in &spec.tracks {
            for r in &t.regions {
                let Some(s) = samples.get(&r.take_id) else { continue };
                let Some(job) = Job::of(r, sr as f64) else { continue };
                let key = job.key(&r.take_id, s, sr);
                if !seen.insert(key) {
                    continue;
                }
                // Al in het geheugen (een fader verschoven): geen thread nodig.
                match c.get(&key).and_then(|w| w.upgrade()) {
                    Some(hit) => hits.push(hit),
                    None => todo.push((r.take_id.clone(), s.clone(), job)),
                }
            }
        }
    }
    if todo.is_empty() {
        return hits;
    }
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 16).min(todo.len());
    let next = std::sync::atomic::AtomicUsize::new(0);
    let done = Mutex::new(hits);
    std::thread::scope(|sc| {
        for _ in 0..threads {
            sc.spawn(|| loop {
                let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let Some((id, s, job)) = todo.get(i) else { break };
                let out = get(id, s, job, sr);
                done.lock().unwrap().push(out);
            });
        }
    });
    done.into_inner().unwrap()
}

/// Het eigenlijke rekenwerk: per kanaal (hoogstens twee, zoals een region klinkt).
pub fn render(sample: &Sample, job: &Job, sr: u32) -> Vec<Vec<f32>> {
    RENDERS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let ch = sample.channel_count().clamp(1, 2);
    let mut tap = sample.tap(true);
    let mut read = |from: i64, bufs: &mut [Vec<f32>]| {
        for (c, buf) in bufs.iter_mut().enumerate() {
            for (i, v) in buf.iter_mut().enumerate() {
                let p = from + i as i64;
                *v = if p >= 0 { tap.get(c, p as usize) } else { 0.0 };
            }
        }
    };
    let m = 2f64.powf(job.semitones / 12.0);
    let stretch = |warp: &Warp, len: usize, read: &mut dyn FnMut(i64, &mut [Vec<f32>])| {
        if job.rhythmic {
            ohmydaw_stretch::render_slices(ch, sr as f32, warp, len, read)
        } else {
            ohmydaw_stretch::render(ch, sr as f32, warp, len, false, read)
        }
    };
    if (m - 1.0).abs() < 1e-9 {
        let warp = Warp::new(job.warp.clone()).expect("warp");
        return stretch(&warp, job.len, &mut read);
    }
    // Transponeren: eerst `m` keer zo lang met dezelfde toon, dan `m` keer zo snel afspelen.
    // Met marge aan beide kanten voor het filter van de resampler.
    let kernel = Kernel::new(m);
    let m = kernel.rate;
    let margin = (crate::varispeed::HALF * m.max(1.0)).ceil() + 4.0;
    let pts: Vec<(f64, f64)> = job.warp.iter().map(|(t, f)| (t * m + margin, *f)).collect();
    let warp = Warp::new(pts).expect("warp");
    let leny = (job.len as f64 * m + 2.0 * margin).ceil() as usize + 1;
    let y = stretch(&warp, leny, &mut read);
    let mut out: Vec<Vec<f32>> = (0..ch).map(|_| vec![0f32; job.len]).collect();
    let mut v = [0f64; 2];
    for n in 0..job.len {
        kernel.read(&y, n as f64 * m + margin, &mut v);
        for (c, o) in out.iter_mut().enumerate() {
            o[n] = v[c] as f32;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: u32 = 48000;

    fn sine(freq: f64, n: usize) -> Vec<f32> {
        (0..n).map(|i| (0.5 * (2.0 * std::f64::consts::PI * freq * i as f64 / SR as f64).sin()) as f32).collect()
    }

    /// De sterkste frequentie rond `around` (fijn afgezocht, Hann-venster).
    fn peak(x: &[f32], around: f64) -> f64 {
        let mut best = (0.0, 0.0);
        let mut f = around * 0.97;
        while f < around * 1.03 {
            let w = 2.0 * std::f64::consts::PI * f / SR as f64;
            let (mut re, mut im) = (0.0, 0.0);
            for (i, v) in x.iter().enumerate() {
                let h = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / x.len() as f64).cos();
                re += *v as f64 * h * (w * i as f64).cos();
                im += *v as f64 * h * (w * i as f64).sin();
            }
            if re * re + im * im > best.1 {
                best = (f, re * re + im * im);
            }
            f += around * 0.0001;
        }
        best.0
    }

    fn region(warp: Option<Vec<(f64, f64)>>, pitch: Option<f64>) -> RegionSpec {
        let elastic = (warp.is_some() || pitch.is_some()).then(|| crate::arrange::Elastic { warp: warp.unwrap_or_default(), pitch: pitch.unwrap_or(0.0), mode: None });
        RegionSpec { take_id: "t".into(), start: 0.0, offset: 0.0, length: 2.0, fade_in: 0.0, fade_out: 0.0, fade_in_shape: None, fade_out_shape: None, gain_line: vec![], gain_db: 0.0, raw: false, rate: None, elastic }
    }

    #[test]
    fn een_gewone_region_heeft_geen_werk() {
        assert!(Job::of(&region(None, None), SR as f64).is_none());
        assert!(Job::of(&region(Some(vec![(0.0, 0.5), (2.0, 2.5)]), Some(0.0)), SR as f64).is_none());
        assert!(Job::of(&region(None, Some(0.5)), SR as f64).is_some());
        assert!(Job::of(&region(Some(vec![(0.0, 0.0), (3.0, 2.0)]), None), SR as f64).is_some());
    }

    #[test]
    fn transponeren_is_op_de_cent() {
        // Signalsmith zelf zat hier tot 11 cent naast (220 Hz, +1 en -3); stretchen plus
        // resamplen moet binnen 1 cent blijven.
        for (f0, semi) in [(220.0, 1.0), (220.0, -3.0), (261.63, -3.0), (440.0, 0.5), (110.0, 7.0), (1000.0, -12.0), (220.0, 0.37)] {
            let s = Arc::new(Sample::mem(vec![sine(f0, 2 * SR as usize)]));
            let job = Job::of(&region(None, Some(semi)), SR as f64).unwrap();
            let y = render(&s, &job, SR);
            assert_eq!(y[0].len(), 2 * SR as usize);
            let want = f0 * 2f64.powf(semi / 12.0);
            let got = peak(&y[0][12000..84000], want);
            let cents = 1200.0 * (got / want).log2();
            assert!(cents.abs() < 1.0, "{f0} Hz {semi:+}: {cents:.2} cent");
        }
    }

    #[test]
    fn langer_en_hoger_tegelijk() {
        // 330 Hz een kwint hoger en 1,5 keer zo lang.
        let s = Arc::new(Sample::mem(vec![sine(330.0, 2 * SR as usize)]));
        let job = Job::of(&region(Some(vec![(0.0, 0.0), (3.0, 2.0)]), Some(7.0)), SR as f64).unwrap();
        let y = render(&s, &job, SR);
        assert_eq!(y[0].len(), 3 * SR as usize);
        let want = 330.0 * 2f64.powf(7.0 / 12.0);
        let got = peak(&y[0][24000..120000], want);
        assert!((1200.0 * (got / want).log2()).abs() < 1.0, "{got}");
    }

    #[test]
    fn de_cache_rekent_een_keer() {
        let s = Arc::new(Sample::mem(vec![sine(200.0, SR as usize)]));
        let job = Job::of(&region(Some(vec![(0.0, 0.0), (1.5, 1.0)]), None), SR as f64).unwrap();
        let a = get("t", &s, &job, SR);
        let b = get("t", &s, &job, SR);
        assert!(Arc::ptr_eq(&a, &b));
        drop((a, b));
        // Niemand houdt hem vast: weg, en opnieuw is opnieuw rekenen (maar hetzelfde).
        let c = get("t", &s, &job, SR);
        assert_eq!(c.channels[0].len(), 72000);
    }

    #[test]
    fn lang_gaat_naar_schijf_en_blijft_gelijk() {
        let dir = std::env::temp_dir().join(format!("ohmydaw-stretch-test-{}", std::process::id()));
        set_cache_dir(dir.clone());
        let s = Arc::new(Sample::mem(vec![sine(300.0, 8 * SR as usize)]));
        let job = Job::of(&region(Some(vec![(0.0, 0.0), (7.0, 6.0)]), Some(1.0)), SR as f64).unwrap();
        let on_disk = get("lang", &s, &job, SR);
        assert!(on_disk.disk.is_some());
        let want = render(&s, &job, SR);
        let mut tap = on_disk.tap(true);
        assert!((0..job.len).all(|i| tap.get(0, i) == want[0][i]));
        // Weg uit het geheugen: het bestand blijft en wordt opnieuw gebruikt.
        drop(tap);
        drop(on_disk);
        let files = || std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(files(), 1);
        let again = get("lang", &s, &job, SR);
        assert!(again.disk.is_some());
        assert_eq!(files(), 1);
        assert_eq!(again.tap(true).get(0, 12345), want[0][12345]);
        *dir_slot().lock().unwrap() = None;
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn fades_in_het_bestand_naar_de_tijdbalk() {
        let job = Job::of(&region(Some(vec![(0.0, 1.0), (2.0, 2.0)]), None), 1.0).unwrap();
        assert_eq!(job.timeline_of(1.25), 0.5);
        assert_eq!(job.timeline_of(2.0), 2.0);
    }
}
