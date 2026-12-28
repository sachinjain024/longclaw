//! Putting a file at a path and keeping hold of the one that came off it,
//! which is what lets a replace see what it displaced.

use std::io;
use std::path::Path;

/// Whether this build has code that puts a file at a path and keeps the one
/// that came off it.
///
/// macOS gives us `renamex_np(RENAME_SWAP)`, and Linux gives us
/// `renameat2(RENAME_EXCHANGE)`: each exchanges two paths in one step. Windows
/// has no exchange, and gives us `ReplaceFileW`, which keeps the displaced file
/// as a backup and takes two steps to do it (`replace_keeping_backup`). Where
/// there is none of these the caller refuses the write rather than pretend.
/// This is what the compiler can know. [`REPLACE_REFUSED_ON`] is what a person
/// reads, and a test keeps the two in step for the systems the packages are
/// built for.
pub(crate) const SWAP_IMPLEMENTED: bool = cfg!(any(
    target_os = "macos",
    target_os = "linux",
    target_os = "windows"
));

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
/// None of the three is on it now. On any other system nobody has written an
/// exchange, and the replace refuses there with `platform` too, though the
/// list does not name it.
pub const REPLACE_REFUSED_ON: &[RefusingSystem] = &[];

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
/// do it, and Windows is one: it has no call that exchanges two paths, which
/// is why a replace there goes by `replace_keeping_backup` and not by this. On
/// a volume with no way to do it, ask [`volume_declares_swap`] first: on macOS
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

/// Windows has no call that says either: every volume there answers `None`,
/// and the answer of the replace itself is the one to go by.
///
/// **That answer does not depend on the volume in the way an exchange does.**
/// `ReplaceFileW` is built from two renames within one folder, which every
/// filesystem Windows writes to has, and a volume that will not do one of them
/// fails the call and leaves both files where they were. The tests ask every
/// volume the machine can attach and read the files back.
#[cfg(target_os = "windows")]
pub fn volume_declares_swap(_path: &Path) -> Option<bool> {
    None
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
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

/// On Windows, a filesystem with no way to do what it was asked answers "not
/// supported" or "incorrect function", and a system with no such call answers
/// "not implemented". [`swap_paths`] always fails there, with the last kind.
#[cfg(target_os = "windows")]
pub fn is_unsupported(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::Unsupported
        || matches!(
            error.raw_os_error(),
            Some(windows::ERROR_INVALID_FUNCTION)
                | Some(windows::ERROR_NOT_SUPPORTED)
                | Some(windows::ERROR_CALL_NOT_IMPLEMENTED)
        )
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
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

/// On Windows it is the answer of a system that has no such call. Every
/// Windows this is built for has it, so nothing is expected to give it.
#[cfg(target_os = "windows")]
pub(crate) fn is_the_systems_refusal(error: &io::Error) -> bool {
    error.raw_os_error() == Some(windows::ERROR_CALL_NOT_IMPLEMENTED)
}

/// A system with no exchange built refuses before it tries one, so no error
/// from an exchange is the system's here.
#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub(crate) fn is_the_systems_refusal(_error: &io::Error) -> bool {
    false
}

/// The error a system with no exchange call gives, for the hook that stands in
/// for one.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(crate) fn refused_by_the_system() -> io::Error {
    io::Error::from_raw_os_error(libc::ENOSYS)
}

#[cfg(target_os = "windows")]
pub(crate) fn refused_by_the_system() -> io::Error {
    io::Error::from_raw_os_error(windows::ERROR_CALL_NOT_IMPLEMENTED)
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub(crate) fn refused_by_the_system() -> io::Error {
    io::Error::from(io::ErrorKind::Unsupported)
}

/// The error a volume with no exchange gives, for the hook that stands in for
/// one.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(crate) fn refused_by_the_volume() -> io::Error {
    io::Error::from_raw_os_error(libc::EINVAL)
}

#[cfg(target_os = "windows")]
pub(crate) fn refused_by_the_volume() -> io::Error {
    io::Error::from_raw_os_error(windows::ERROR_NOT_SUPPORTED)
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub(crate) fn refused_by_the_volume() -> io::Error {
    io::Error::from(io::ErrorKind::Unsupported)
}

/// What an exchange made for a replace left.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Landed<'a> {
    /// The path holds the file that was going in, and `off` holds the file
    /// that came off it.
    Whole { off: &'a Path },
    /// The file that came off the path is at `off`, the file that was going in
    /// is still at its own name, and the path holds neither: another program
    /// put a file there between the two steps, or the path is empty and the
    /// file could not be moved back. Only an exchange of two steps can end
    /// this way.
    Interrupted { off: &'a Path },
}

/// Puts `incoming` at `path` and keeps hold of the file that came off it, for
/// [`atomic_replace`](crate::atomic_replace).
///
/// Where the system exchanges two paths, that is one step, and the displaced
/// file ends at the name `incoming` had. On Windows it is `ReplaceFileW`, and
/// the displaced file ends at `spare`, a name beside the path that nothing
/// holds. Either way [`Landed`] says where it is.
///
/// An error means nothing moved: every file is at the name it had.
///
/// `between` is a test's hook. Given one, the exchange is made in two steps on
/// every system, with the hook run between them, because that is the only way
/// to put another program's save where `ReplaceFileW` leaves room for one.
pub(crate) fn exchange_for_replace<'a>(
    incoming: &'a Path,
    path: &Path,
    spare: &'a Path,
    between: Option<&dyn Fn()>,
) -> io::Result<Landed<'a>> {
    match between {
        Some(between) => exchange_in_two_steps(incoming, path, spare, between),
        None => exchange_as_the_system_does(incoming, path, spare),
    }
}

#[cfg(not(target_os = "windows"))]
fn exchange_as_the_system_does<'a>(
    incoming: &'a Path,
    path: &Path,
    _spare: &'a Path,
) -> io::Result<Landed<'a>> {
    swap_paths(incoming, path)?;
    Ok(Landed::Whole { off: incoming })
}

#[cfg(target_os = "windows")]
fn exchange_as_the_system_does<'a>(
    incoming: &'a Path,
    path: &Path,
    spare: &'a Path,
) -> io::Result<Landed<'a>> {
    match replace_keeping_backup(path, incoming, spare) {
        Ok(()) => Ok(Landed::Whole { off: spare }),
        // The one failure that leaves files moved: the displaced file is at
        // the spare name and the new one did not go in.
        Err(error) if error.raw_os_error() == Some(windows::ERROR_UNABLE_TO_MOVE_REPLACEMENT_2) => {
            after_the_new_file_did_not_go_in(path, spare, error)
        }
        Err(error) => Err(error),
    }
}

/// The two steps `ReplaceFileW` takes, made one at a time so that a test can
/// act between them: the file at the path moves to the spare name, and the
/// incoming file moves to the path if nothing is there.
fn exchange_in_two_steps<'a>(
    incoming: &'a Path,
    path: &Path,
    spare: &'a Path,
    between: &dyn Fn(),
) -> io::Result<Landed<'a>> {
    // Not `fs::rename`, which would replace a file at the spare name.
    move_without_replacing(path, spare)?;
    between();
    match move_without_replacing(incoming, path) {
        Ok(()) => Ok(Landed::Whole { off: spare }),
        Err(error) => after_the_new_file_did_not_go_in(path, spare, error),
    }
}

/// The displaced file is at the spare name and the new file did not go in. If
/// the path is still empty the displaced file goes back, and nothing has
/// changed. If another program's file is there now it is never replaced, and
/// the caller is told what it holds.
fn after_the_new_file_did_not_go_in<'a>(
    path: &Path,
    spare: &'a Path,
    error: io::Error,
) -> io::Result<Landed<'a>> {
    match move_without_replacing(spare, path) {
        Ok(()) => Err(error),
        Err(_) => Ok(Landed::Interrupted { off: spare }),
    }
}

/// Renames `from` to `to`, and fails if anything is at `to`.
#[cfg(target_os = "windows")]
fn move_without_replacing(from: &Path, to: &Path) -> io::Result<()> {
    windows::move_file(from, to)
}

/// Off Windows only the test's two steps come here, and a link that fails
/// where the name is taken, then the removal of the old name, is enough for
/// them.
#[cfg(not(target_os = "windows"))]
fn move_without_replacing(from: &Path, to: &Path) -> io::Result<()> {
    std::fs::hard_link(from, to)?;
    std::fs::remove_file(from)
}

/// Replaces the file at `replaced` with the file at `replacement`, and keeps
/// the file that was there at `backup`. It is Windows's `ReplaceFileW`.
///
/// **It is not an exchange, and it is not one step.** The system renames the
/// replaced file to the backup name, then renames the replacement to the
/// replaced file's name. For the moment between the two, the replaced name
/// holds no file. A program that opens it then finds nothing there, and a
/// program that saves there then puts its file where the replacement was about
/// to go. The second rename does not replace such a file: the call fails,
/// which is how [`atomic_replace`](crate::atomic_replace) comes to know of it,
/// and that save is kept.
///
/// The replacement takes on the replaced file's attributes, access control
/// list, creation time and alternate streams. A failure to carry one of those
/// over is ignored and does not fail the call, since by then the system does
/// not say which files have moved.
///
/// Both files have to be on one volume, `replaced` has to exist, and a file
/// already at `backup` is deleted. A path is passed to the system as it is, so
/// one longer than the system's short limit of 260 characters is refused
/// unless it carries the prefix that lifts the limit.
#[cfg(target_os = "windows")]
pub fn replace_keeping_backup(
    replaced: &Path,
    replacement: &Path,
    backup: &Path,
) -> io::Result<()> {
    windows::replace_file(replaced, replacement, backup)
}

/// The two calls into Windows this crate makes itself, and the answers of
/// theirs that it reads. Declared here because they are all it needs of the
/// system's interface.
#[cfg(target_os = "windows")]
mod windows {
    use std::ffi::c_void;
    use std::io;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    pub(super) const ERROR_INVALID_FUNCTION: i32 = 1;
    pub(super) const ERROR_NOT_SUPPORTED: i32 = 50;
    pub(super) const ERROR_CALL_NOT_IMPLEMENTED: i32 = 120;
    /// The replacement could not be moved in, and the replaced file is at the
    /// backup name.
    pub(super) const ERROR_UNABLE_TO_MOVE_REPLACEMENT_2: i32 = 1177;

    const REPLACEFILE_IGNORE_MERGE_ERRORS: u32 = 0x0000_0002;
    const REPLACEFILE_IGNORE_ACL_ERRORS: u32 = 0x0000_0004;

    #[link(name = "kernel32")]
    extern "system" {
        fn ReplaceFileW(
            replaced: *const u16,
            replacement: *const u16,
            backup: *const u16,
            flags: u32,
            exclude: *mut c_void,
            reserved: *mut c_void,
        ) -> i32;
        fn MoveFileExW(existing: *const u16, new: *const u16, flags: u32) -> i32;
    }

    /// A path as the system takes it: UTF-16, ended by a NUL.
    fn wide(path: &Path) -> io::Result<Vec<u16>> {
        let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
        if wide.contains(&0) {
            return Err(io::Error::from(io::ErrorKind::InvalidInput));
        }
        wide.push(0);
        Ok(wide)
    }

    pub(super) fn replace_file(
        replaced: &Path,
        replacement: &Path,
        backup: &Path,
    ) -> io::Result<()> {
        let replaced = wide(replaced)?;
        let replacement = wide(replacement)?;
        let backup = wide(backup)?;
        // SAFETY: the three pointers are valid, NUL-terminated, and live for
        // the call, and the two reserved arguments are null as they must be.
        let outcome = unsafe {
            ReplaceFileW(
                replaced.as_ptr(),
                replacement.as_ptr(),
                backup.as_ptr(),
                REPLACEFILE_IGNORE_MERGE_ERRORS | REPLACEFILE_IGNORE_ACL_ERRORS,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        if outcome != 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }

    /// With no flags the system fails the rename where the new name is taken.
    pub(super) fn move_file(from: &Path, to: &Path) -> io::Result<()> {
        let from = wide(from)?;
        let to = wide(to)?;
        // SAFETY: both pointers are valid, NUL-terminated, and live for the
        // call.
        let outcome = unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) };
        if outcome != 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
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

    /// On Windows the stand-in for a system with no such call is read as the
    /// system's refusal, and as "cannot work here" by anyone else who asks.
    #[cfg(target_os = "windows")]
    #[test]
    fn a_missing_system_call_is_the_systems_refusal_and_not_the_volumes() {
        let error = refused_by_the_system();
        assert!(is_the_systems_refusal(&error));
        assert!(is_unsupported(&error));
        let never = swap_paths(Path::new("left"), Path::new("right")).unwrap_err();
        assert!(is_unsupported(&never));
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
