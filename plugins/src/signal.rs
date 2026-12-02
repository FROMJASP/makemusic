//! Een seintje van de motor naar het hostproces: "er ligt een verzoek". Op
//! macOS en Linux een benoemde POSIX-semafoor, op Windows een benoemd event.
//! `post` mag in de audiothread (geen slot, geen allocatie); `wait` blokkeert
//! en draait alleen in de host.

#[cfg(unix)]
mod imp {
    use std::ffi::CString;

    pub struct Signal {
        sem: *mut libc::sem_t,
        name: CString,
        owner: bool,
    }

    unsafe impl Send for Signal {}
    unsafe impl Sync for Signal {}

    impl Signal {
        pub fn create(name: &str) -> std::io::Result<Signal> {
            let c = CString::new(name).map_err(std::io::Error::other)?;
            unsafe { libc::sem_unlink(c.as_ptr()) };
            let sem = unsafe { libc::sem_open(c.as_ptr(), libc::O_CREAT | libc::O_EXCL, 0o600 as libc::c_uint, 0 as libc::c_uint) };
            if sem == libc::SEM_FAILED {
                return Err(std::io::Error::last_os_error());
            }
            Ok(Signal { sem, name: c, owner: true })
        }

        pub fn open(name: &str) -> std::io::Result<Signal> {
            let c = CString::new(name).map_err(std::io::Error::other)?;
            let sem = unsafe { libc::sem_open(c.as_ptr(), 0) };
            if sem == libc::SEM_FAILED {
                return Err(std::io::Error::last_os_error());
            }
            Ok(Signal { sem, name: c, owner: false })
        }

        #[inline]
        pub fn post(&self) {
            unsafe { libc::sem_post(self.sem) };
        }

        pub fn wait(&self) {
            while unsafe { libc::sem_wait(self.sem) } != 0 {
                if std::io::Error::last_os_error().raw_os_error() != Some(libc::EINTR) {
                    break;
                }
            }
        }
    }

    impl Drop for Signal {
        fn drop(&mut self) {
            unsafe {
                libc::sem_close(self.sem);
                if self.owner {
                    libc::sem_unlink(self.name.as_ptr());
                }
            }
        }
    }
}

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::Threading::{CreateEventW, OpenEventW, SetEvent, WaitForSingleObject, EVENT_MODIFY_STATE, INFINITE, SYNCHRONIZATION_SYNCHRONIZE};

    pub struct Signal {
        h: HANDLE,
    }

    unsafe impl Send for Signal {}
    unsafe impl Sync for Signal {}

    fn wide(name: &str) -> Vec<u16> {
        format!("Local\\{}", name.trim_start_matches('/')).encode_utf16().chain(Some(0)).collect()
    }

    impl Signal {
        pub fn create(name: &str) -> std::io::Result<Signal> {
            let h = unsafe { CreateEventW(std::ptr::null(), 0, 0, wide(name).as_ptr()) };
            if h.is_null() {
                return Err(std::io::Error::last_os_error());
            }
            Ok(Signal { h })
        }

        pub fn open(name: &str) -> std::io::Result<Signal> {
            let h = unsafe { OpenEventW(SYNCHRONIZATION_SYNCHRONIZE | EVENT_MODIFY_STATE, 0, wide(name).as_ptr()) };
            if h.is_null() {
                return Err(std::io::Error::last_os_error());
            }
            Ok(Signal { h })
        }

        #[inline]
        pub fn post(&self) {
            unsafe { SetEvent(self.h) };
        }

        pub fn wait(&self) {
            unsafe { WaitForSingleObject(self.h, INFINITE) };
        }
    }

    impl Drop for Signal {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.h) };
        }
    }
}

pub use imp::Signal;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn een_seintje_komt_aan() {
        let name = format!("/omd-t{}", std::process::id());
        let a = Signal::create(&name).unwrap();
        let b = Signal::open(&name).unwrap();
        let t = std::thread::spawn(move || b.wait());
        a.post();
        t.join().unwrap();
    }
}
