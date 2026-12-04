//! Projecten van OhMyDAW als gewone map op schijf, zoals in Pro Tools en Logic
//! (plan: docs/projectmappen.md). Los van Tauri, zodat alles hier getest kan
//! worden zonder venster.
//!
//! ```text
//! My Song/
//!   My Song.ohmydaw          het project (json)
//!   Audio Files/             takes en geïmporteerd geluid
//!   Bounces/                 exports
//!   Video/                   geïmporteerde video (videospoor)
//!   Session File Backups/    eerdere versies van het projectbestand
//!   .ohmydaw-lock            welke computer het project open heeft
//! ```
//!
//! Twee regels die overal gelden:
//! 1. Een projectbestand wordt nooit half overschreven: eerst een tijdelijk
//!    bestand, dan hernoemen. Er staat altijd een hele versie.
//! 2. Paden van het scherm worden nooit blind gevolgd. Alleen mappen die de
//!    gebruiker zelf koos (`Roots`) en binnen een project alleen de eigen submappen.

use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub mod mux;

use serde::{Deserialize, Serialize};

pub const EXT: &str = "ohmydaw";
pub const AUDIO: &str = "Audio Files";
pub const BOUNCES: &str = "Bounces";
pub const VIDEO: &str = "Video";
pub const BACKUPS: &str = "Session File Backups";
pub const LOCK: &str = ".ohmydaw-lock";
/// Zoveel eerdere versies blijven in `Session File Backups`.
pub const KEEP_BACKUPS: usize = 20;
/// Hoogstens zo vaak een nieuwe versie; opslaan gebeurt veel vaker.
pub const BACKUP_EVERY: Duration = Duration::from_secs(5 * 60);
/// Een slot dat zo lang niet ververst is, telt niet meer (de app crashte of de computer sliep).
pub const LOCK_STALE: Duration = Duration::from_secs(3 * 60);

pub type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Een naam die op Windows, macOS en Linux kan, en in elke cloudmap.
pub fn safe_name(s: &str) -> String {
    let mut out: String = s
        .chars()
        .map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    // Windows wil geen punt of spatie aan het eind.
    while out.ends_with('.') || out.ends_with(' ') {
        out.pop();
    }
    while out.starts_with('.') || out.starts_with(' ') {
        out.remove(0);
    }
    out = out.chars().take(80).collect::<String>().trim_end().to_string();
    if out.is_empty() {
        return "Untitled".into();
    }
    let upper = out.to_ascii_uppercase();
    let stem = upper.split('.').next().unwrap_or("");
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem)
        || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit());
    if reserved {
        out.push('_');
    }
    out
}

/// `base`, of `base 2`, `base 3`, ... als die al bestaat in `dir`. Met `ext` voor een bestand.
pub fn unique_in(dir: &Path, base: &str, ext: Option<&str>) -> PathBuf {
    let name = |n: usize| {
        let b = if n == 1 { base.to_string() } else { format!("{base} {n}") };
        match ext {
            Some(e) => format!("{b}.{e}"),
            None => b,
        }
    };
    (1..)
        .map(|n| dir.join(name(n)))
        .find(|p| !p.exists())
        .expect("altijd een vrije naam")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Created {
    /// De projectmap.
    pub dir: String,
    /// Het projectbestand daarin.
    pub file: String,
}

/// Een nieuw project in `parent`: map met submappen en het projectbestand.
pub fn create(parent: &Path, name: &str, json: &str) -> Result<Created> {
    check_json(json)?;
    let base = safe_name(name);
    fs::create_dir_all(parent).map_err(err)?;
    let dir = unique_in(parent, &base, None);
    fs::create_dir(&dir).map_err(err)?;
    for sub in [AUDIO, BOUNCES, BACKUPS] {
        fs::create_dir(dir.join(sub)).map_err(err)?;
    }
    let file = dir.join(format!("{base}.{EXT}"));
    atomic_write(&file, json.as_bytes())?;
    Ok(Created { dir: dir.to_string_lossy().into_owned(), file: file.to_string_lossy().into_owned() })
}

/// Het projectbestand in een map (de eerste `.ohmydaw`, op naam).
pub fn file_in(dir: &Path) -> Option<PathBuf> {
    let mut list: Vec<PathBuf> = fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().is_some_and(|x| x == EXT))
        .collect();
    list.sort();
    list.into_iter().next()
}

pub fn read(file: &Path) -> Result<String> {
    if file.extension().is_none_or(|x| x != EXT) {
        return Err("not a project file".into());
    }
    fs::read_to_string(file).map_err(err)
}

/// Is dit een geldig json-object? Zonder de boom op te bouwen (`IgnoredAny`): bij een
/// project van 2 MB scheelt dat 5 ms per opslag (`--example writebench`).
pub fn check_json(json: &str) -> Result<()> {
    let object = json.trim_start().starts_with('{');
    if object && serde_json::from_str::<serde::de::IgnoredAny>(json).is_ok() {
        Ok(())
    } else {
        Err("the project is not valid json".into())
    }
}

/// Eerst een tijdelijk bestand naast het doel, naar schijf, dan hernoemen. Een
/// crash of volle schijf halverwege laat het oude bestand heel.
pub fn atomic_write(file: &Path, bytes: &[u8]) -> Result<()> {
    let dir = file.parent().ok_or("no folder")?;
    let name = file.file_name().ok_or("no name")?.to_string_lossy();
    let tmp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    let res = (|| {
        let mut f = fs::File::create(&tmp).map_err(err)?;
        f.write_all(bytes).map_err(err)?;
        f.sync_all().map_err(err)?;
        drop(f);
        // Op Windows vervangt std::fs::rename een bestaand bestand ook.
        fs::rename(&tmp, file).map_err(err)
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

/// Het project opslaan. `stamp` is de lokale tijd voor de naam van een versie
/// (`2026-12-01 1530`); het scherm kent de tijdzone, de motor niet.
pub fn write(file: &Path, json: &str, stamp: &str) -> Result<()> {
    check_json(json)?;
    if file.extension().is_none_or(|x| x != EXT) {
        return Err("not a project file".into());
    }
    atomic_write(file, json.as_bytes())?;
    backup(file, stamp, SystemTime::now())
}

/// Een versie in `Session File Backups` als de laatste ouder is dan `BACKUP_EVERY`,
/// en daarna alleen de nieuwste `KEEP_BACKUPS` bewaren.
pub fn backup(file: &Path, stamp: &str, now: SystemTime) -> Result<()> {
    backup_if(file, stamp, now, false)
}

/// Meteen een versie, ook binnen `BACKUP_EVERY`: vlak voor een oude versie teruggezet wordt (docs/versions.md),
/// zodat wat er nu staat ook in de lijst komt.
pub fn backup_now(file: &Path, stamp: &str) -> Result<()> {
    if file.extension().is_none_or(|x| x != EXT) || !file.is_file() {
        return Err("not a project file".into());
    }
    backup_if(file, stamp, SystemTime::now(), true)
}

fn backup_if(file: &Path, stamp: &str, now: SystemTime, force: bool) -> Result<()> {
    let dir = file.parent().ok_or("no folder")?.join(BACKUPS);
    fs::create_dir_all(&dir).map_err(err)?;
    let mut list = backups(&dir);
    let newest = list.last().and_then(|p| p.metadata().ok()).and_then(|m| m.modified().ok());
    let due = force || newest.is_none_or(|t| now.duration_since(t).unwrap_or_default() >= BACKUP_EVERY);
    if due {
        let stem = file.file_stem().ok_or("no name")?.to_string_lossy();
        let stamp: String = stamp.chars().filter(|c| c.is_ascii_digit() || *c == '-' || *c == ' ').take(20).collect();
        let to = unique_in(&dir, &format!("{stem} {}", stamp.trim()), Some(EXT));
        fs::copy(file, &to).map_err(err)?;
        list = backups(&dir);
    }
    while list.len() > KEEP_BACKUPS {
        let _ = fs::remove_file(list.remove(0));
    }
    Ok(())
}

/// Een eerdere versie van het project, voor de lijst in het scherm (docs/versions.md).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Version {
    /// De bestandsnaam in `Session File Backups`.
    pub name: String,
    /// Wanneer hij gemaakt is, in milliseconden sinds 1970.
    pub modified: u64,
    pub bytes: u64,
}

/// De versies van een project, nieuwste eerst.
pub fn versions(file: &Path) -> Result<Vec<Version>> {
    if file.extension().is_none_or(|x| x != EXT) {
        return Err("not a project file".into());
    }
    let dir = file.parent().ok_or("no folder")?.join(BACKUPS);
    let mut out: Vec<Version> = backups(&dir)
        .into_iter()
        .filter_map(|p| {
            let m = p.metadata().ok()?;
            let at = m.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
            Some(Version { name: p.file_name()?.to_string_lossy().into_owned(), modified: at, bytes: m.len() })
        })
        .collect();
    out.reverse();
    Ok(out)
}

/// Een versie lezen. `name` moet een kale bestandsnaam in `Session File Backups` zijn: geen map, geen `..`.
pub fn read_version(file: &Path, name: &str) -> Result<String> {
    if file.extension().is_none_or(|x| x != EXT) {
        return Err("not a project file".into());
    }
    let p = Path::new(name);
    let plain = p.components().count() == 1 && matches!(p.components().next(), Some(Component::Normal(_)));
    if !plain || p.extension().is_none_or(|x| x != EXT) {
        return Err("not a version".into());
    }
    let f = file.parent().ok_or("no folder")?.join(BACKUPS).join(p);
    fs::read_to_string(f).map_err(err)
}

/// De versies, oudste eerst.
fn backups(dir: &Path) -> Vec<PathBuf> {
    let mut list: Vec<(SystemTime, PathBuf)> = fs::read_dir(dir)
        .map(|r| {
            r.flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|x| x == EXT))
                .map(|p| (p.metadata().and_then(|m| m.modified()).unwrap_or(UNIX_EPOCH), p))
                .collect()
        })
        .unwrap_or_default();
    list.sort();
    list.into_iter().map(|(_, p)| p).collect()
}

/// Een pad binnen het project dat het scherm noemt (`Audio Files/x.wav`). Alleen
/// in de eigen submappen, zonder `..` of een absoluut pad.
pub fn inside(dir: &Path, rel: &str) -> Result<PathBuf> {
    let r = Path::new(rel);
    let mut parts = r.components();
    let first = match parts.next() {
        Some(Component::Normal(s)) => s.to_string_lossy().into_owned(),
        _ => return Err("path outside the project".into()),
    };
    if first != AUDIO && first != BOUNCES && first != VIDEO {
        return Err("path outside the project".into());
    }
    let rest: Vec<_> = parts.collect();
    if rest.is_empty() || !rest.iter().all(|c| matches!(c, Component::Normal(_))) {
        return Err("path outside the project".into());
    }
    Ok(dir.join(r))
}

/// Geluid in `Audio Files` (of `Bounces`, of een video in `Video`) zetten onder een
/// leesbare, vrije naam. Geeft het pad binnen het project terug, met `/`.
pub fn audio_write(dir: &Path, sub: &str, name: &str, ext: &str, bytes: &[u8]) -> Result<String> {
    if sub != AUDIO && sub != BOUNCES && sub != VIDEO {
        return Err("unknown folder".into());
    }
    let ext: String = ext.chars().filter(|c| c.is_ascii_alphanumeric()).take(8).collect::<String>().to_ascii_lowercase();
    if ext.is_empty() {
        return Err("no extension".into());
    }
    let to_dir = dir.join(sub);
    fs::create_dir_all(&to_dir).map_err(err)?;
    let to = unique_in(&to_dir, &safe_name(name), Some(&ext));
    atomic_write(&to, bytes)?;
    Ok(format!("{sub}/{}", to.file_name().unwrap_or_default().to_string_lossy()))
}

/// Video-export (docs/videoexport.md): het beeld van `video` (pad binnen het project, in `Video`) met de mix uit `wav`
/// als `Bounces/<name>.mov`. Geeft het pad binnen het project.
pub fn video_export(dir: &Path, video: &str, name: &str, wav: &[u8]) -> Result<String> {
    let src = inside(dir, video)?;
    if Path::new(video).components().next() != Some(Component::Normal(VIDEO.as_ref())) {
        return Err("not a video".into());
    }
    let to_dir = dir.join(BOUNCES);
    fs::create_dir_all(&to_dir).map_err(err)?;
    let to = unique_in(&to_dir, &safe_name(name), Some("mov"));
    mux::mux(&src, wav, &to)?;
    Ok(format!("{BOUNCES}/{}", to.file_name().unwrap_or_default().to_string_lossy()))
}

/// Een export in een map die de gebruiker koos (de app controleert dat): in `dir`, of in de
/// submap `sub` (één naam, bijvoorbeeld "Song stems"). Nooit iets overschrijven: bestaat de
/// naam al, dan " 2" erachter. Geeft het volledige pad.
pub fn export_write(dir: &Path, sub: Option<&str>, name: &str, ext: &str, bytes: &[u8]) -> Result<PathBuf> {
    let ext: String = ext.chars().filter(|c| c.is_ascii_alphanumeric()).take(8).collect::<String>().to_ascii_lowercase();
    if ext.is_empty() {
        return Err("no extension".into());
    }
    let to_dir = match sub.map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => dir.join(safe_name(s)),
        None => dir.to_path_buf(),
    };
    fs::create_dir_all(&to_dir).map_err(err)?;
    let to = unique_in(&to_dir, &safe_name(name), Some(&ext));
    atomic_write(&to, bytes)?;
    Ok(to)
}

pub fn audio_read(dir: &Path, rel: &str) -> Result<Vec<u8>> {
    fs::read(inside(dir, rel)?).map_err(err)
}

/// Geluid echt weggooien (opruimen van ongebruikte opnames). Alleen in `Audio Files`,
/// nooit `Bounces` of iets daarbuiten. Een bestand dat al weg is telt als gelukt.
/// Geeft terug hoeveel bytes er vrijkwamen.
pub fn audio_delete(dir: &Path, rels: &[String]) -> Result<u64> {
    let mut freed = 0;
    for rel in rels {
        if !rel.starts_with(&format!("{AUDIO}/")) {
            return Err("alleen geluid in Audio Files".into());
        }
        let p = inside(dir, rel)?;
        if let Ok(m) = fs::metadata(&p) {
            if m.is_file() {
                fs::remove_file(&p).map_err(err)?;
                freed += m.len();
            }
        }
    }
    Ok(freed)
}

/// Welke van deze bestanden er niet (meer) zijn.
pub fn missing(dir: &Path, rels: &[String]) -> Vec<String> {
    rels.iter().filter(|r| inside(dir, r).map(|p| !p.is_file()).unwrap_or(true)).cloned().collect()
}

// ------------------------------------------------------------------ het slot

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Lock {
    /// Leesbare naam van de computer, voor de vraag "open op JASPER-PC".
    pub computer: String,
    /// Vaste id van deze installatie; namen kunnen gelijk zijn.
    pub id: String,
    /// Seconden sinds 1970, laatst ververst.
    pub at: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum LockState {
    /// Niemand heeft het open (of het slot is oud).
    Free,
    /// Deze computer.
    Mine,
    /// Een andere computer, `age` seconden geleden nog.
    Other { computer: String, age: u64 },
}

fn secs(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn read_lock(dir: &Path) -> Option<Lock> {
    serde_json::from_str(&fs::read_to_string(dir.join(LOCK)).ok()?).ok()
}

pub fn lock_state(dir: &Path, me: &str, now: SystemTime) -> LockState {
    match read_lock(dir) {
        None => LockState::Free,
        Some(l) if l.id == me => LockState::Mine,
        Some(l) => {
            let age = secs(now).saturating_sub(l.at);
            if age >= LOCK_STALE.as_secs() { LockState::Free } else { LockState::Other { computer: l.computer, age } }
        }
    }
}

/// Het slot zetten of verversen. Het scherm vraagt eerst `lock_state` en de
/// gebruiker beslist; dit overschrijft dus ook het slot van een ander.
pub fn lock_take(dir: &Path, me: &str, computer: &str, now: SystemTime) -> Result<()> {
    let l = Lock { computer: computer.chars().take(60).collect(), id: me.into(), at: secs(now) };
    atomic_write(&dir.join(LOCK), serde_json::to_string(&l).map_err(err)?.as_bytes())
}

/// Weghalen, maar alleen ons eigen slot.
pub fn lock_release(dir: &Path, me: &str) -> Result<()> {
    if read_lock(dir).is_some_and(|l| l.id == me) {
        fs::remove_file(dir.join(LOCK)).map_err(err)?;
    }
    Ok(())
}

// ------------------------------------------------------------------ toegestane mappen

/// De mappen waarin het scherm mag lezen en schrijven: de standaardmap en wat de
/// gebruiker zelf in een venster koos. Bewaard door de app, nooit door de pagina.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Roots {
    pub roots: Vec<PathBuf>,
}

impl Roots {
    pub fn load(file: &Path) -> Roots {
        fs::read_to_string(file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }

    pub fn save(&self, file: &Path) -> Result<()> {
        if let Some(d) = file.parent() {
            fs::create_dir_all(d).map_err(err)?;
        }
        atomic_write(file, serde_json::to_string_pretty(self).map_err(err)?.as_bytes())
    }

    pub fn add(&mut self, dir: &Path) {
        let d = dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf());
        if !self.roots.contains(&d) {
            self.roots.push(d);
        }
    }

    /// Of `path` (of, als het nog niet bestaat, de dichtstbijzijnde bestaande map erboven) binnen een gekozen map ligt.
    pub fn allows(&self, path: &Path) -> bool {
        if path.components().any(|c| matches!(c, Component::ParentDir)) {
            return false;
        }
        let mut p = path.to_path_buf();
        let real = loop {
            if let Ok(c) = p.canonicalize() {
                break c;
            }
            if !p.pop() {
                return false;
            }
        };
        self.roots.iter().any(|r| r.canonicalize().map(|r| real.starts_with(r)).unwrap_or(false))
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn export_schrijft_in_de_gekozen_map_zonder_te_overschrijven() {
        let d = std::env::temp_dir().join(format!("omd-export-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        let a = export_write(&d, None, "Song - Mix", "wav", b"a").unwrap();
        let b = export_write(&d, None, "Song - Mix", "wav", b"b").unwrap();
        assert_ne!(a, b);
        assert_eq!(fs::read(&a).unwrap(), b"a");
        let c = export_write(&d, Some("../Song stems"), "01: Kick", "flac", b"c").unwrap();
        assert!(c.starts_with(&d), "{c:?}");
        assert!(c.parent().unwrap().file_name().unwrap().to_string_lossy().contains("Song stems"));
        assert!(export_write(&d, None, "x", "", b"").is_err());
        let _ = fs::remove_dir_all(&d);
    }
    #[test]
    fn geluid_weggooien_alleen_in_audio_files() {
        let tmp = std::env::temp_dir().join(format!("ohmydaw-del-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(tmp.join(AUDIO)).unwrap();
        std::fs::create_dir_all(tmp.join(BOUNCES)).unwrap();
        std::fs::write(tmp.join(AUDIO).join("a.wav"), [0u8; 10]).unwrap();
        std::fs::write(tmp.join(BOUNCES).join("mix.wav"), [0u8; 5]).unwrap();
        // Bounces en paden naar buiten: nee.
        assert!(audio_delete(&tmp, &[format!("{BOUNCES}/mix.wav")]).is_err());
        assert!(audio_delete(&tmp, &[format!("{AUDIO}/../x.wav")]).is_err());
        assert!(tmp.join(BOUNCES).join("mix.wav").is_file());
        // Gewoon geluid: weg, en de vrije ruimte klopt; nog een keer is geen fout.
        assert_eq!(audio_delete(&tmp, &[format!("{AUDIO}/a.wav")]).unwrap(), 10);
        assert!(!tmp.join(AUDIO).join("a.wav").exists());
        assert_eq!(audio_delete(&tmp, &[format!("{AUDIO}/a.wav")]).unwrap(), 0);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    use super::*;

    /// Een lege map per test, onder de tijdelijke map van het systeem.
    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ohmydaw-project-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn namen_kunnen_overal() {
        assert_eq!(safe_name("My Song"), "My Song");
        assert_eq!(safe_name("AC/DC: Back in Black?"), "AC DC Back in Black");
        assert_eq!(safe_name("  ..verborgen.  "), "verborgen");
        assert_eq!(safe_name("con"), "con_");
        assert_eq!(safe_name("COM1.txt"), "COM1.txt_");
        assert_eq!(safe_name("COMPUTER"), "COMPUTER");
        assert_eq!(safe_name(""), "Untitled");
        assert_eq!(safe_name("\u{0}\t"), "Untitled");
        assert_eq!(safe_name(&"a".repeat(200)).len(), 80);
        assert_eq!(safe_name("Liedje é ü 日本"), "Liedje é ü 日本");
    }

    #[test]
    fn nieuw_project_met_submappen_en_vrije_naam() {
        let d = tmp("create");
        let a = create(&d, "My Song", r#"{"format":1}"#).unwrap();
        assert!(Path::new(&a.dir).join(AUDIO).is_dir());
        assert!(Path::new(&a.dir).join(BOUNCES).is_dir());
        assert!(Path::new(&a.dir).join(BACKUPS).is_dir());
        assert_eq!(read(Path::new(&a.file)).unwrap(), r#"{"format":1}"#);
        assert_eq!(file_in(Path::new(&a.dir)).unwrap(), PathBuf::from(&a.file));
        let b = create(&d, "My Song", "{}").unwrap();
        assert!(b.dir.ends_with("My Song 2"));
        assert!(b.file.ends_with("My Song 2/My Song.ohmydaw") || b.file.ends_with("My Song 2\\My Song.ohmydaw"));
        assert!(create(&d, "Kapot", "geen json").is_err());
        assert!(create(&d, "Lijst", "[1,2]").is_err());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn schrijven_laat_geen_halve_bestanden_achter() {
        let d = tmp("write");
        let p = create(&d, "S", r#"{"v":1}"#).unwrap();
        let f = PathBuf::from(&p.file);
        write(&f, r#"{"v":2}"#, "2026-12-01 1530").unwrap();
        assert_eq!(read(&f).unwrap(), r#"{"v":2}"#);
        // Ongeldige json wordt geweigerd en het oude blijft staan.
        assert!(write(&f, "{half", "x").is_err());
        assert!(write(&f, "[1,2]", "x").is_err(), "geen object");
        assert!(write(&f, r#"{"v":3} x"#, "x").is_err(), "rommel erachter");
        assert!(write(&f, r#"{"v":"\u12"}"#, "x").is_err(), "kapotte escape");
        assert_eq!(read(&f).unwrap(), r#"{"v":2}"#);
        // Geen tijdelijke bestanden over.
        let left: Vec<_> = fs::read_dir(&p.dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".tmp")).collect();
        assert!(left.is_empty());
        // Alleen .ohmydaw.
        assert!(write(&PathBuf::from(&p.dir).join("x.json"), "{}", "x").is_err());
        assert!(read(&PathBuf::from(&p.dir).join("x.json")).is_err());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn video_export_alleen_uit_video_naar_bounces() {
        let d = tmp("videoexport");
        assert!(video_export(&d, "../x.mp4", "Film", b"").is_err());
        assert!(video_export(&d, "Audio Files/x.wav", "Film", b"").is_err(), "alleen uit Video");
        assert!(video_export(&d, "Video/weg.mp4", "Film", b"").is_err());
        assert!(!d.join(BOUNCES).join("Film.mov").exists());
    }

    #[test]
    fn versies_lijst_lezen_en_nu_bewaren() {
        let d = tmp("versions");
        let f = d.join("Song.ohmydaw");
        fs::write(&f, r#"{"v":1}"#).unwrap();
        let now = SystemTime::now();
        backup(&f, "2026-12-04 1500", now).unwrap();
        // Binnen vijf minuten maakt `backup` niets, `backup_now` wel.
        fs::write(&f, r#"{"v":2}"#).unwrap();
        backup(&f, "2026-12-04 1501", now).unwrap();
        assert_eq!(versions(&f).unwrap().len(), 1);
        std::thread::sleep(Duration::from_millis(20));
        backup_now(&f, "2026-12-04 1502").unwrap();
        let list = versions(&f).unwrap();
        assert_eq!(list.iter().map(|v| v.name.as_str()).collect::<Vec<_>>(), ["Song 2026-12-04 1502.ohmydaw", "Song 2026-12-04 1500.ohmydaw"], "nieuwste eerst");
        assert!(list[0].modified >= list[1].modified);
        assert_eq!(list[0].bytes, 7);
        assert_eq!(read_version(&f, &list[0].name).unwrap(), r#"{"v":2}"#);
        assert_eq!(read_version(&f, &list[1].name).unwrap(), r#"{"v":1}"#);
        // Nooit buiten de map.
        for bad in ["../Song.ohmydaw", "/etc/passwd", "x/Song.ohmydaw", "Song 2026-12-04 1500.txt", ".."] {
            assert!(read_version(&f, bad).is_err(), "{bad}");
        }
        assert!(backup_now(&d.join("weg.ohmydaw"), "x").is_err());
        assert!(versions(&d.join("x.txt")).is_err());
    }

    #[test]
    fn versies_hoogstens_om_de_vijf_minuten_en_twintig_bewaard() {
        let d = tmp("backup");
        let p = create(&d, "S", "{}").unwrap();
        let f = PathBuf::from(&p.file);
        let bdir = PathBuf::from(&p.dir).join(BACKUPS);
        let now = SystemTime::now();
        backup(&f, "2026-12-01 1500", now).unwrap();
        backup(&f, "2026-12-01 1501", now).unwrap();
        assert_eq!(backups(&bdir).len(), 1, "binnen vijf minuten geen tweede versie");
        backup(&f, "2026-12-01 1510", now + BACKUP_EVERY + Duration::from_secs(1)).unwrap();
        assert_eq!(backups(&bdir).len(), 2);
        assert!(bdir.join("S 2026-12-01 1500.ohmydaw").is_file());
        // De stempel mag geen pad worden.
        backup(&f, "../../x", now + BACKUP_EVERY * 3).unwrap();
        assert!(!d.join("x.ohmydaw").exists());
        // Hooguit twintig: de oudste gaan eruit.
        for i in 0..30 {
            let name = bdir.join(format!("extra {i:02}.{EXT}"));
            fs::write(&name, "{}").unwrap();
        }
        backup(&f, "2026-12-01 1600", now + BACKUP_EVERY * 10).unwrap();
        assert_eq!(backups(&bdir).len(), KEEP_BACKUPS);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn audio_alleen_in_de_eigen_submappen() {
        let d = tmp("audio");
        let p = create(&d, "S", "{}").unwrap();
        let dir = PathBuf::from(&p.dir);
        let a = audio_write(&dir, AUDIO, "Guitar - Take 1", "wav", b"RIFF").unwrap();
        assert_eq!(a, "Audio Files/Guitar - Take 1.wav");
        let b = audio_write(&dir, AUDIO, "Guitar - Take 1", "WAV", b"RIFF2").unwrap();
        assert_eq!(b, "Audio Files/Guitar - Take 1 2.wav");
        assert_eq!(audio_read(&dir, &b).unwrap(), b"RIFF2");
        assert_eq!(audio_write(&dir, BOUNCES, "Mix", "wav", b"x").unwrap(), "Bounces/Mix.wav");
        assert_eq!(audio_write(&dir, VIDEO, "Scene 1", "mp4", b"v").unwrap(), "Video/Scene 1.mp4");
        assert_eq!(audio_read(&dir, "Video/Scene 1.mp4").unwrap(), b"v");
        assert!(audio_delete(&dir, &["Video/Scene 1.mp4".into()]).is_err());
        assert!(audio_write(&dir, "..", "x", "wav", b"x").is_err());
        assert!(audio_write(&dir, AUDIO, "x", "../", b"x").is_err());
        assert_eq!(audio_write(&dir, AUDIO, "../../buiten", "wav", b"x").unwrap(), "Audio Files/buiten.wav");
        for bad in ["../S.ohmydaw", "Audio Files/../../x", "/etc/passwd", "S.ohmydaw", "Audio Files", "Session File Backups/x.ohmydaw", "C:\\x", ""] {
            assert!(audio_read(&dir, bad).is_err(), "{bad} hoort geweigerd te worden");
        }
        assert_eq!(missing(&dir, &[a.clone(), "Audio Files/weg.wav".into(), "../x".into()]), vec!["Audio Files/weg.wav".to_string(), "../x".to_string()]);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn slot_van_een_andere_computer() {
        let d = tmp("lock");
        let now = SystemTime::now();
        assert_eq!(lock_state(&d, "mac", now), LockState::Free);
        lock_take(&d, "pc", "JASPER-PC", now).unwrap();
        assert_eq!(lock_state(&d, "pc", now), LockState::Mine);
        assert_eq!(lock_state(&d, "mac", now + Duration::from_secs(30)), LockState::Other { computer: "JASPER-PC".into(), age: 30 });
        // Oud slot telt niet.
        assert_eq!(lock_state(&d, "mac", now + LOCK_STALE), LockState::Free);
        // Een ander slot laten we staan bij afsluiten.
        lock_release(&d, "mac").unwrap();
        assert!(d.join(LOCK).exists());
        lock_release(&d, "pc").unwrap();
        assert!(!d.join(LOCK).exists());
        // Kapot slotbestand: vrij.
        fs::write(d.join(LOCK), "kapot").unwrap();
        assert_eq!(lock_state(&d, "mac", now), LockState::Free);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn alleen_gekozen_mappen() {
        let d = tmp("roots");
        let mine = d.join("Muziek");
        let other = d.join("Elders");
        fs::create_dir_all(&mine).unwrap();
        fs::create_dir_all(&other).unwrap();
        let mut r = Roots::default();
        assert!(!r.allows(&mine));
        r.add(&mine);
        assert!(r.allows(&mine));
        assert!(r.allows(&mine.join("Nieuw project/Nieuw project.ohmydaw")), "wat nog niet bestaat, onder een gekozen map");
        assert!(!r.allows(&other));
        assert!(!r.allows(&mine.join("../Elders")), "geen .. naar buiten");
        assert!(!r.allows(&d.join("Muziek-nep")), "een naam die er alleen mee begint telt niet");
        let file = d.join("roots.json");
        r.save(&file).unwrap();
        assert_eq!(Roots::load(&file), r);
        assert_eq!(Roots::load(&d.join("bestaat-niet.json")), Roots::default());
        #[cfg(unix)]
        {
            // Een symlink in een gekozen map die naar buiten wijst, telt niet.
            std::os::unix::fs::symlink(&other, mine.join("link")).unwrap();
            assert!(!r.allows(&mine.join("link")));
        }
        fs::remove_dir_all(d).unwrap();
    }
}
