//! Realtime-voorrang voor eigen rekenthreads (stap 7 en 5 van docs/zware-sessies.md): de
//! rekenthread van de motor en de audiothread van een plug-in-host.
//! De callback van de geluidskaart krijgt die voorrang van het systeem; een thread die
//! we zelf starten niet. Zonder voorrang kan een gewone taak hem midden in een blok
//! wegduwen en is het blok te laat.
//!
//! - macOS: de tijdsplanning van Mach (THREAD_TIME_CONSTRAINT_POLICY), zoals Core Audio
//!   zijn eigen IO-thread instelt: elke `period` hooguit `computation` rekentijd, klaar
//!   binnen `constraint`.
//! - Windows: MMCSS met de taak "Pro Audio".
//! - Linux: SCHED_FIFO als dat mag (anders blijft hij gewoon).

use std::time::Duration;

/// De huidige thread realtime-voorrang geven voor werk dat elke `period` terugkomt en
/// hooguit `computation` kost. Geeft terug of het lukte.
pub fn promote(period: Duration, computation: Duration) -> bool {
    imp::promote(period, computation)
}

#[cfg(target_os = "macos")]
#[allow(deprecated)]
mod imp {
    use std::time::Duration;

    pub fn promote(period: Duration, computation: Duration) -> bool {
        unsafe {
            let mut tb = libc::mach_timebase_info { numer: 0, denom: 0 };
            if libc::mach_timebase_info(&mut tb) != 0 || tb.numer == 0 {
                return false;
            }
            let abs = |d: Duration| (d.as_nanos() as f64 * tb.denom as f64 / tb.numer as f64).min(u32::MAX as f64) as u32;
            // Het systeem weigert meer dan 50 ms rekentijd en minder dan een paar tienden van een ms.
            let period = period.clamp(Duration::from_micros(500), Duration::from_millis(100));
            let comp = computation.clamp(Duration::from_micros(100), Duration::from_millis(50)).min(period);
            let mut pol = libc::thread_time_constraint_policy { period: abs(period), computation: abs(comp), constraint: abs(period), preemptible: 1 };
            libc::thread_policy_set(
                libc::mach_thread_self(),
                libc::THREAD_TIME_CONSTRAINT_POLICY as libc::thread_policy_flavor_t,
                &mut pol as *mut _ as libc::thread_policy_t,
                libc::THREAD_TIME_CONSTRAINT_POLICY_COUNT,
            ) == libc::KERN_SUCCESS
        }
    }
}

#[cfg(windows)]
mod imp {
    use std::time::Duration;

    #[link(name = "avrt")]
    extern "system" {
        fn AvSetMmThreadCharacteristicsW(task: *const u16, index: *mut u32) -> isize;
        fn AvSetMmThreadPriority(handle: isize, priority: i32) -> i32;
    }

    /// AVRT_PRIORITY_HIGH: binnen de taak boven de gewone threads van "Pro Audio".
    const AVRT_PRIORITY_HIGH: i32 = 1;

    /// "Pro Audio" (zoals de WASAPI-thread van cpal en de ASIO-drivers), en binnen die taak
    /// hoog: zonder `AvSetMmThreadPriority` krijgt een thread de gewone stand van de taak,
    /// net onder wat audiodrivers zichzelf geven. De handle blijft open zolang de thread
    /// leeft (het systeem ruimt hem op als de thread stopt).
    pub fn promote(_period: Duration, _computation: Duration) -> bool {
        let task: Vec<u16> = "Pro Audio".encode_utf16().chain(std::iter::once(0)).collect();
        let mut index = 0u32;
        unsafe {
            let h = AvSetMmThreadCharacteristicsW(task.as_ptr(), &mut index);
            if h == 0 {
                return false;
            }
            AvSetMmThreadPriority(h, AVRT_PRIORITY_HIGH);
            true
        }
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
mod imp {
    use std::time::Duration;

    pub fn promote(_period: Duration, _computation: Duration) -> bool {
        unsafe {
            let p = libc::sched_param { sched_priority: 70 };
            libc::pthread_setschedparam(libc::pthread_self(), libc::SCHED_FIFO, &p) == 0
        }
    }
}

#[cfg(not(any(unix, windows)))]
mod imp {
    use std::time::Duration;
    pub fn promote(_period: Duration, _computation: Duration) -> bool {
        false
    }
}

/// Een audio-workgroup (macOS 11 en nieuwer; `OHMYDAW_WORKGROUP=0` zet hem uit): de rekenthread en de werkthreads van stap 5
/// samen, zodat het systeem weet dat ze per blok samen klaar moeten zijn en ze op de snelle
/// kernen zet. De rekenthread meldt per blok het begin en de deadline (`start`, `finish`).
/// Elders, of als het systeem het niet kent: None, dan gewoon de voorrang van `promote`.
#[derive(Clone)]
pub struct Group(std::sync::Arc<imp_group::Inner>);

/// Lid van een groep zolang dit bestaat (op dezelfde thread loslaten).
pub struct Member {
    group: Group,
    token: Box<imp_group::Token>,
}

impl Group {
    pub fn new() -> Option<Group> {
        imp_group::Inner::new().map(|i| Group(std::sync::Arc::new(i)))
    }

    /// De huidige thread erbij.
    pub fn join(&self) -> Option<Member> {
        let mut token = Box::new(imp_group::Token::default());
        self.0.join(&mut token).then(|| Member { group: self.clone(), token })
    }

    /// Een blok begint nu en moet over `deadline` klaar zijn (alleen vanaf een lid).
    pub fn start(&self, deadline: Duration) -> bool {
        self.0.start(deadline)
    }

    pub fn finish(&self) {
        self.0.finish()
    }
}

impl Drop for Member {
    fn drop(&mut self) {
        self.group.0.leave(&mut self.token);
    }
}

#[cfg(target_os = "macos")]
#[allow(deprecated)]
mod imp_group {
    use std::ffi::{c_char, c_int, c_void};
    use std::time::Duration;

    type Wg = *mut c_void;
    /// os_workgroup_join_token_opaque_s: een u32 en 36 bytes.
    #[repr(C)]
    pub struct Token {
        sig: u32,
        opaque: [u8; 36],
    }
    impl Default for Token {
        fn default() -> Token {
            Token { sig: 0, opaque: [0; 36] }
        }
    }

    type Create = unsafe extern "C" fn(*const c_char, u32, *const c_void) -> Wg;
    type Join = unsafe extern "C" fn(Wg, *mut Token) -> c_int;
    type Leave = unsafe extern "C" fn(Wg, *mut Token);
    type Start = unsafe extern "C" fn(Wg, u64, u64, *mut c_void) -> c_int;
    type Finish = unsafe extern "C" fn(Wg, *mut c_void) -> c_int;

    pub struct Inner {
        wg: Wg,
        join: Join,
        leave: Leave,
        start: Start,
        finish: Finish,
        numer: u32,
        denom: u32,
    }
    unsafe impl Send for Inner {}
    unsafe impl Sync for Inner {}

    const OS_CLOCK_MACH_ABSOLUTE_TIME: u32 = 32;

    unsafe fn sym<T>(handle: *mut c_void, name: &[u8]) -> Option<T> {
        let p = libc::dlsym(handle, name.as_ptr() as *const c_char);
        (!p.is_null()).then(|| std::mem::transmute_copy(&p))
    }

    impl Inner {
        pub fn new() -> Option<Inner> {
            // Eerst was hij trager: de deadline per blok was de hele ruimte in de ring (zie
            // `Pool::begin` in de motor). `OHMYDAW_WORKGROUP=0` om te vergelijken.
            if std::env::var("OHMYDAW_WORKGROUP").map(|v| v == "0").unwrap_or(false) {
                return None;
            }
            unsafe {
                let at = libc::dlopen(b"/System/Library/Frameworks/AudioToolbox.framework/AudioToolbox\0".as_ptr() as *const c_char, libc::RTLD_LAZY);
                if at.is_null() {
                    return None;
                }
                let create: Create = sym(at, b"AudioWorkIntervalCreate\0")?;
                let all = libc::RTLD_DEFAULT;
                let join: Join = sym(all, b"os_workgroup_join\0")?;
                let leave: Leave = sym(all, b"os_workgroup_leave\0")?;
                let start: Start = sym(all, b"os_workgroup_interval_start\0")?;
                let finish: Finish = sym(all, b"os_workgroup_interval_finish\0")?;
                let wg = create(b"ohmydaw-render\0".as_ptr() as *const c_char, OS_CLOCK_MACH_ABSOLUTE_TIME, std::ptr::null());
                if wg.is_null() {
                    return None;
                }
                let mut tb = libc::mach_timebase_info { numer: 0, denom: 0 };
                if libc::mach_timebase_info(&mut tb) != 0 || tb.numer == 0 {
                    return None;
                }
                Some(Inner { wg, join, leave, start, finish, numer: tb.numer, denom: tb.denom })
            }
        }
        pub fn join(&self, t: &mut Token) -> bool {
            unsafe { (self.join)(self.wg, t) == 0 }
        }
        pub fn leave(&self, t: &mut Token) {
            unsafe { (self.leave)(self.wg, t) }
        }
        pub fn start(&self, deadline: Duration) -> bool {
            unsafe {
                let now = libc::mach_absolute_time();
                let d = (deadline.as_nanos() as f64 * self.denom as f64 / self.numer as f64) as u64;
                (self.start)(self.wg, now, now + d.max(1), std::ptr::null_mut()) == 0
            }
        }
        pub fn finish(&self) {
            unsafe {
                (self.finish)(self.wg, std::ptr::null_mut());
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp_group {
    use std::time::Duration;
    #[derive(Default)]
    pub struct Token;
    pub struct Inner;
    impl Inner {
        pub fn new() -> Option<Inner> {
            None
        }
        pub fn join(&self, _t: &mut Token) -> bool {
            false
        }
        pub fn leave(&self, _t: &mut Token) {}
        pub fn start(&self, _d: Duration) -> bool {
            false
        }
        pub fn finish(&self) {}
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    /// Draait ook op Windows in CI (job plugins-windows): MMCSS moet de thread aannemen.
    #[test]
    fn rekenthread_krijgt_realtime_voorrang() {
        let ok = std::thread::spawn(|| {
            let ok = super::promote(Duration::from_millis(8), Duration::from_millis(4));
            #[cfg(windows)]
            {
                extern "system" {
                    fn GetCurrentThread() -> isize;
                    fn GetThreadPriority(t: isize) -> i32;
                }
                // MMCSS zet de thread in de realtime-band (boven THREAD_PRIORITY_HIGHEST, 2).
                let p = unsafe { GetThreadPriority(GetCurrentThread()) };
                println!("MMCSS: promote {ok}, threadprioriteit {p}");
                assert!(p > 2, "MMCSS gaf de thread geen hogere prioriteit ({p})");
            }
            ok
        })
        .join()
        .unwrap();
        // Op Linux mag SCHED_FIFO zonder rechten mislukken; op macOS en Windows niet.
        if cfg!(any(target_os = "macos", windows)) {
            assert!(ok, "geen realtime-voorrang");
        }
    }

    /// macOS: de workgroup bestaat, een thread kan erbij en een interval openen en sluiten.
    #[cfg(target_os = "macos")]
    #[test]
    fn workgroup_met_interval() {
        std::thread::spawn(|| {
            assert!(super::promote(Duration::from_millis(8), Duration::from_millis(4)));
            let g = super::Group::new().expect("workgroup");
            let _m = g.join().expect("lid van de workgroup");
            for _ in 0..3 {
                assert!(g.start(Duration::from_millis(4)), "interval");
                g.finish();
            }
        })
        .join()
        .unwrap();
    }
}
