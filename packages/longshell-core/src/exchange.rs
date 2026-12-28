//! Exchanging two paths in one step, which is what lets a replace see what it
//! displaced.

use std::io;
use std::path::Path;

/// Whether this build has code that exchanges two paths atomically.
///
/// macOS gives us `renamex_np(RENAME_SWAP)`, and Linux gives us
/// `renameat2(RENAME_EXCHANGE)`. Windows has no such call, and what it has in
/// its place does not do ([`RefusalStanding::SystemReplaceLosesASave`]). Where
/// there is none the caller refuses the write rather than pretend. This is
/// what the compiler can know.
/// [`REPLACE_REFUSED_ON`] is what a person reads, and a test keeps the two in
/// step for the systems the packages are built for.
pub(crate) const SWAP_IMPLEMENTED: bool = cfg!(any(target_os = "macos", target_os = "linux"));

/// Why a system is on [`REPLACE_REFUSED_ON`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RefusalStanding {
    /// The system has no call that exchanges two paths, and the call it has
    /// for replacing a file while keeping the one displaced was tried and does
    /// not keep the guarantee.
    ///
    /// On Windows that call is `ReplaceFileW`, which keeps the displaced file
    /// as a backup. It takes two steps: the file at the path is renamed to the
    /// backup name, then the new file is renamed to the path. For the moment
    /// between them the path holds no file, and a file another program puts
    /// there in that moment is replaced by the second step, which reports
    /// success. That is another program's save deleted with nothing to check
    /// and nothing left to report, which is the one thing a conditional replace
    /// exists to prevent.
    ///
    /// This is a finding, and a test holds the evidence: on Windows it races
    /// the system's call and says how many saves landed between its two steps
    /// and how many of those the call replaced. The system leaves the list
    /// when a replace is built that keeps such a save, and proven.
    SystemReplaceLosesASave,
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
pub const REPLACE_REFUSED_ON: &[RefusingSystem] = &[RefusingSystem {
    os: "windows",
    standing: RefusalStanding::SystemReplaceLosesASave,
}];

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
/// on macOS the call's own answer cannot be trusted there.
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

/// On Linux the exchange is `renameat2(RENAME_EXCHANGE)`, which the kernel
/// performs under both names' locks or not at all.
///
/// It is called by number. The C library's own `renameat2` arrived in glibc
/// 2.28, years after the kernel's, and calling it would stop the crate loading
/// on a system that is otherwise able to do this.
#[cfg(target_os = "linux")]
pub fn swap_paths(left: &Path, right: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    let left = CString::new(left.as_os_str().as_bytes())?;
    let right = CString::new(right.as_os_str().as_bytes())?;
    // SAFETY: both pointers are valid, NUL-terminated, and live for the call,
    // and the arguments are the five `renameat2` takes.
    let outcome = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            left.as_ptr(),
            libc::AT_FDCWD,
            right.as_ptr(),
            libc::RENAME_EXCHANGE,
        )
    };
    if outcome == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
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

/// Linux has no call that says: every volume there answers `None`, and the
/// exchange's own answer is the one to go by.
///
/// **That answer can be trusted, which is what macOS's cannot.** The kernel
/// hands the flag to the filesystem's own rename, and one that does not
/// implement it has to reject it with `EINVAL`: exFAT, NTFS, NFS, SMB, 9p,
/// HFS+, the old 8.3 FAT and minix all do, as FAT with long names did before
/// Linux 6.0, when it gained a real exchange. None of them renames instead. A
/// FUSE volume is sent the flag in a request an older server does not know,
/// and the kernel turns that server's "no such request" into the same
/// `EINVAL`. What is left is a FUSE server that takes the request and ignores
/// the flag, which is a defect in that server and is not detected here.
#[cfg(target_os = "linux")]
pub fn volume_declares_swap(_path: &Path) -> Option<bool> {
    None
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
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

/// On Linux, `EINVAL` is the filesystem saying it has no exchange, and
/// `ENOSYS` is the system saying it has no `renameat2` at all: a kernel older
/// than 3.15, or a sandbox that filters the call.
///
/// `EINVAL` has other meanings for a rename, and none of them can arise from
/// exchanging two paths with this one flag unless one path is a folder that
/// holds the other.
#[cfg(target_os = "linux")]
pub fn is_unsupported(error: &io::Error) -> bool {
    matches!(
        error.raw_os_error(),
        Some(libc::EINVAL) | Some(libc::ENOSYS) | Some(libc::EOPNOTSUPP)
    )
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn is_unsupported(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::Unsupported
}

/// Whether an error from an exchange came from the system and not from the
/// volume: no volume on this system could have answered otherwise.
///
/// The replace asks this before it asks [`is_unsupported`]. On Linux the
/// answer is one that function recognizes too. On macOS it is not: the call
/// has been there since 10.12, nothing is expected to give this answer, and
/// [`is_unsupported`] is left as other callers know it.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(crate) fn is_the_systems_refusal(error: &io::Error) -> bool {
    error.raw_os_error() == Some(libc::ENOSYS)
}

/// A system with no exchange built refuses before it tries one, so no error
/// from an exchange is the system's here.
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn is_the_systems_refusal(_error: &io::Error) -> bool {
    false
}

/// The error a system with no exchange call gives, for the hook that stands in
/// for one.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(crate) fn refused_by_the_system() -> io::Error {
    io::Error::from_raw_os_error(libc::ENOSYS)
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn refused_by_the_system() -> io::Error {
    io::Error::from(io::ErrorKind::Unsupported)
}

/// The error a volume with no exchange gives, for the hook that stands in for
/// one.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(crate) fn refused_by_the_volume() -> io::Error {
    io::Error::from_raw_os_error(libc::EINVAL)
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn refused_by_the_volume() -> io::Error {
    io::Error::from(io::ErrorKind::Unsupported)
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

    /// The stand-in for a volume's refusal is one the replace reads as a
    /// volume's, on every system.
    #[test]
    fn the_stand_in_for_a_volumes_refusal_is_read_as_one() {
        let error = refused_by_the_volume();
        assert!(is_unsupported(&error));
        assert!(!is_the_systems_refusal(&error));
    }

    /// A system with no call to exchange with is not a disk that cannot
    /// exchange.
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn a_missing_system_call_is_the_systems_refusal_and_not_the_volumes() {
        let error = refused_by_the_system();
        assert_eq!(error.raw_os_error(), Some(libc::ENOSYS));
        assert!(is_the_systems_refusal(&error));
        // Only Linux can lack the call, and only there is it also an answer
        // of "cannot work here" to anyone else who asks.
        assert_eq!(is_unsupported(&error), cfg!(target_os = "linux"));
    }
}
