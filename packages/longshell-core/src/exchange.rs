//! Exchanging two paths in one step, which is what lets a replace see what it
//! displaced.

use std::io;
use std::path::Path;

/// Whether this build has code that exchanges two paths atomically.
///
/// macOS gives us `renamex_np(RENAME_SWAP)`. Where there is none the caller
/// refuses the write rather than pretend. This is what the compiler can know.
/// [`REPLACE_REFUSED_ON`] is what a person reads, and a test keeps the two in
/// step for the systems the packages are built for.
pub(crate) const SWAP_IMPLEMENTED: bool = cfg!(target_os = "macos");

/// Why a system is on [`REPLACE_REFUSED_ON`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RefusalStanding {
    /// Nobody has written the replace for this system yet. Not a finding about
    /// the system: it leaves the list when the replace is built and proven.
    NotBuiltYet,
}

/// A system on which [`atomic_replace`](crate::atomic_replace) always refuses,
/// with `unsupported` and `platform`, before it writes anything.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RefusingSystem {
    /// The system, as [`std::env::consts::OS`] spells it.
    pub os: &'static str,
    pub standing: RefusalStanding,
}

/// The one list of systems that refuse a conditional replace.
///
/// The replace reads it, the tests read it, and the platform labels repeat it
/// as a limit. A system not on it has a working exchange, and has to pass every
/// recovery test. So a system goes on it only with evidence that it has no
/// working exchange, and never to clear a failing test.
///
/// It covers the systems the packages are built for: macOS, Linux and Windows.
/// On any other system nobody has written an exchange, and the replace refuses
/// there with `platform` too, though the list does not name it.
pub const REPLACE_REFUSED_ON: &[RefusingSystem] = &[
    RefusingSystem {
        os: "linux",
        standing: RefusalStanding::NotBuiltYet,
    },
    RefusingSystem {
        os: "windows",
        standing: RefusalStanding::NotBuiltYet,
    },
];

/// Whether `os`, spelled as [`std::env::consts::OS`] spells it, is on
/// [`REPLACE_REFUSED_ON`].
pub fn replace_is_refused_on(os: &str) -> bool {
    REPLACE_REFUSED_ON.iter().any(|system| system.os == os)
}

/// Whether a replace is refused with `platform` in this build: the system is on
/// the list, or it is one nobody has written an exchange for.
pub(crate) fn replace_is_refused_here() -> bool {
    !SWAP_IMPLEMENTED || replace_is_refused_on(std::env::consts::OS)
}

/// Exchanges the contents of two existing paths in one atomic step. After it
/// returns, each path holds what the other held.
///
/// Fails with an error [`is_unsupported`] recognizes on a system with no way to
/// do it. On a volume with no way to do it, ask [`volume_declares_swap`] first:
/// the call's own answer cannot be trusted there.
#[cfg(target_os = "macos")]
pub fn swap_paths(left: &Path, right: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    /// `<sys/stdio.h>`. Not re-exported by every `libc` release, so it is named here.
    const RENAME_SWAP: libc::c_uint = 0x0002;

    let left = CString::new(left.as_os_str().as_bytes())?;
    let right = CString::new(right.as_os_str().as_bytes())?;
    // SAFETY: both pointers are valid, NUL-terminated, and live for the call.
    let outcome = unsafe { libc::renamex_np(left.as_ptr(), right.as_ptr(), RENAME_SWAP) };
    if outcome == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(not(target_os = "macos"))]
pub fn swap_paths(_left: &Path, _right: &Path) -> io::Result<()> {
    Err(io::Error::from(io::ErrorKind::Unsupported))
}

/// Whether the volume holding `path` says it can exchange two paths, or `None`
/// when it will not say.
///
/// **Ask before swapping, because the call's own answer cannot be trusted.**
/// macOS's FAT32 driver accepts `renamex_np(RENAME_SWAP)` and performs a plain
/// rename: two files "swap" with success and the displaced bytes are gone, and
/// two non-empty directories fail with `ENOTEMPTY` rather than `ENOTSUP`. The
/// volume's capability bits do tell the truth: APFS declares the swap, FAT32
/// and ExFAT declare that they lack it.
#[cfg(target_os = "macos")]
pub fn volume_declares_swap(path: &Path) -> Option<bool> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    #[repr(C)]
    struct Reply {
        length: u32,
        capabilities: libc::vol_capabilities_attr_t,
    }

    let path = CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut request = libc::attrlist {
        bitmapcount: libc::ATTR_BIT_MAP_COUNT,
        reserved: 0,
        commonattr: 0,
        volattr: libc::ATTR_VOL_INFO | libc::ATTR_VOL_CAPABILITIES,
        dirattr: 0,
        fileattr: 0,
        forkattr: 0,
    };
    // SAFETY: zeroed is a valid `Reply` (plain integers), and the kernel
    // writes at most `size_of::<Reply>()` bytes into it.
    let mut reply: Reply = unsafe { std::mem::zeroed() };
    // SAFETY: a valid NUL-terminated path, a request and a reply that live for
    // the call, and the reply's true size.
    let outcome = unsafe {
        libc::getattrlist(
            path.as_ptr(),
            (&mut request as *mut libc::attrlist).cast(),
            (&mut reply as *mut Reply).cast(),
            std::mem::size_of::<Reply>(),
            0,
        )
    };
    if outcome != 0 {
        return None;
    }
    let interfaces = libc::VOL_CAPABILITIES_INTERFACES;
    let flag = libc::VOL_CAP_INT_RENAME_SWAP;
    (reply.capabilities.valid[interfaces] & flag != 0)
        .then(|| reply.capabilities.capabilities[interfaces] & flag != 0)
}

#[cfg(not(target_os = "macos"))]
pub fn volume_declares_swap(_path: &Path) -> Option<bool> {
    None
}

/// Whether `error` says that [`swap_paths`] cannot work here, rather than that
/// it failed this time.
#[cfg(target_os = "macos")]
pub fn is_unsupported(error: &io::Error) -> bool {
    // `EINVAL` is what a filesystem without `RENAME_SWAP` returns for the flag.
    matches!(
        error.raw_os_error(),
        Some(libc::ENOTSUP) | Some(libc::EINVAL)
    )
}

#[cfg(not(target_os = "macos"))]
pub fn is_unsupported(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::Unsupported
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The list and the code agree: of the three systems, the ones with no
    /// exchange built are the ones on the list.
    #[test]
    fn the_list_of_refusing_systems_matches_what_is_built() {
        let here = std::env::consts::OS;
        let built = SWAP_IMPLEMENTED;
        if ["macos", "linux", "windows"].contains(&here) {
            assert_eq!(built, !replace_is_refused_on(here), "{here}");
        }
    }
}
