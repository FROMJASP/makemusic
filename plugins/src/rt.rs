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
    }

    pub fn promote(_period: Duration, _computation: Duration) -> bool {
        let task: Vec<u16> = "Pro Audio".encode_utf16().chain(std::iter::once(0)).collect();
        let mut index = 0u32;
        unsafe { AvSetMmThreadCharacteristicsW(task.as_ptr(), &mut index) != 0 }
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
