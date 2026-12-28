//! Exchanging two paths in one step, which is what lets a replace see what it
//! displaced.

use std::io;
use std::path::Path;

/// Whether this build can exchange two paths atomically.
///
/// macOS gives us `renamex_np(RENAME_SWAP)`. The other systems have no
/// implementation yet, and rather than pretend, the caller refuses the write.
pub(crate) const SWAP_SUPPORTED: bool = cfg!(target_os = "macos");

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
