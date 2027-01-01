//! Putting a verified update where the installed app is, on Linux, for an app
//! that is one AppImage file.
//!
//! **One rule: at every instant, a complete app is at the path the person
//! keeps it at.** The new version is written to a file beside the old one, in
//! the same folder and so on the same volume, and made durable there. Then
//! one `rename` puts it at the AppImage's path. A rename onto a name that is
//! taken replaces it in one step, so whoever opens the path gets the whole old
//! file or the whole new one. Nothing is moved away first, and nothing is
//! written in place.
//!
//! Tauri's updater moves the AppImage into a temporary folder and then writes
//! the new one at its path. While it writes, the path holds part of a file,
//! and a process that ends then leaves it so, with the old version in a
//! folder nobody looks in.
//!
//! **The app that is running is not disturbed.** It reads the old file, which
//! it holds open, and a file replaced this way stays whole for whoever has it
//! open.
//!
//! **Where it refuses.** Each of these leaves the old version at its path,
//! byte for byte, and no file beside it:
//!
//! - the download is not an AppImage;
//! - the AppImage is no longer at its path, or what is there is not a file
//!   or no longer starts as an AppImage does;
//! - the AppImage belongs to someone else. A new file belongs to whoever
//!   makes it, so replacing another person's file, in a folder both may write
//!   to, would hand it to this person and drop its group and its access
//!   list. This holds for the administrator too;
//! - the AppImage has an access list. With one, the permissions a file shows
//!   for its group are the most the list may give, and not what the group
//!   has. A new file has no list, so those permissions would become the
//!   group's own. The list is not carried over, so the file is left alone;
//! - its folder gives every new file an access list (a default list). The new
//!   file would then let in whoever that list names, whatever the old one
//!   allowed. The file is asked once it is whole and has its permissions, and
//!   is removed if it has a list or cannot be asked. A default list of the
//!   owner, the group and everyone else alone gives a new file no list, and
//!   stops nothing;
//! - its folder cannot be written to, as when it belongs to another user or
//!   the volume is read-only. Nothing asks for a password here;
//! - the volume has no room for a second copy, or cannot give the new file
//!   the old one's permissions.
//!
//! **What the new file has of the old one's.** Its owner, since someone
//! else's is refused. Its group, where the person belongs to that group. Its
//! permissions for the owner, the group and everyone else, without the
//! set-user, set-group and sticky marks. Where the group cannot be given, the
//! new file has another group. Every permission of the group is then taken
//! off it, and everyone else keeps only what the old group had as well,
//! since the old group's members are now among everyone else. So nobody but
//! the owner can do to the new file what they could not do to the old one.
//! That holds because neither file has an access list: an AppImage with one,
//! and a folder that would give the new file one, are refused, as above. An
//! access list here is one that `setfacl` makes: the lists of an NFSv4 volume
//! are kept elsewhere and are not asked about. Extended attributes are not
//! carried over.
//!
//! **A read-only AppImage is replaced, and the new one is read-only too.** A
//! file's own write permission guards what is in it, and nothing here writes
//! into the old file. Which file a name leads to is the folder's to allow,
//! and the person owns the file and pressed for the update.
//!
//! Tauri's updater still fetches and verifies. This module is handed bytes
//! that have already passed the signature check and never looks at a
//! signature itself.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};

use crate::Leftovers;

/// Which movement failed. Carried in the error so a report can say where,
/// which a sentence about a failed install alone cannot.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// Confirming the download is an AppImage at all.
    Check,
    /// Finding the installed AppImage at its path.
    Find,
    /// Creating the file beside it.
    Stage,
    /// Writing the new version into that file, with the old one's
    /// permissions and no access list, and making it durable.
    Write,
    /// The rename that puts it at the AppImage's path.
    Replace,
}

#[derive(Debug)]
pub struct ReplaceError {
    pub step: Step,
    pub source: io::Error,
}

impl std::fmt::Display for ReplaceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "AppImage replacement failed at {:?}: {}",
            self.step, self.source
        )
    }
}

impl std::error::Error for ReplaceError {}

/// Replaces the AppImage at `appimage` with `new_version`, which is the bytes
/// of a whole AppImage file.
///
/// On every return a complete AppImage is at `appimage`: the new one if this
/// returned `Ok`, the one that was there otherwise.
pub fn replace(new_version: &[u8], appimage: &Path, names: Leftovers) -> Result<(), ReplaceError> {
    replace_on(&System, new_version, appimage, names)
}

/// Deletes what an interrupted replacement left beside `appimage`, and
/// nothing else. Returns how many files it removed.
///
/// Only names this module derives from the AppImage's own name are touched: a
/// hidden prefix, the AppImage's name, the app's mark, and a 32-digit
/// lowercase token. A folder that cannot be read is a sweep that found
/// nothing.
pub fn sweep(appimage: &Path, names: Leftovers) -> usize {
    let (Some(parent), Some(name)) = (appimage.parent(), appimage.file_name()) else {
        return 0;
    };
    let name = name.to_string_lossy();
    let Ok(listing) = fs::read_dir(parent) else {
        return 0;
    };
    listing
        .flatten()
        .filter(|entry| is_leftover(names, &name, &entry.file_name().to_string_lossy()))
        .filter(|entry| fs::remove_file(entry.path()).is_ok())
        .count()
}

/// Whether `bytes` start as an AppImage does: a Linux program, marked as an
/// AppImage of the second type, which is the type every current tool makes.
pub fn is_appimage(bytes: &[u8]) -> bool {
    bytes.len() > 11 && bytes[..4] == *b"\x7fELF" && bytes[8..11] == *b"AI\x02"
}

fn leftover_name(names: Leftovers, appimage_name: &str, token: &str) -> String {
    format!(".{appimage_name}.{}-update-{token}", names.beside)
}

fn is_leftover(names: Leftovers, appimage_name: &str, entry: &str) -> bool {
    entry
        .strip_prefix(&leftover_name(names, appimage_name, ""))
        .is_some_and(|token| {
            token.len() == 32
                && token
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
}

/// The movements a replacement makes, so the suite can make any one of them
/// fail, or stop the process dead straight after it.
trait Disk {
    /// The user this process acts as, by number. A file it makes is theirs.
    fn person(&self) -> u32;
    /// Makes a new, empty file that only its owner can read. Never opens one
    /// that is already there.
    fn create(&self, path: &Path) -> io::Result<File>;
    /// Gives the file, which only its owner can read so far, to the group
    /// numbered `group`. Refused when the person is not in that group.
    fn regroup(&self, file: &File, group: u32) -> io::Result<()>;
    /// Whether the file has an access list besides its permissions.
    fn has_access_list(&self, path: &Path) -> io::Result<bool>;
    /// Writes all of `bytes` into the file.
    fn fill(&self, file: &mut File, bytes: &[u8]) -> io::Result<()>;
    /// Gives the file, now whole, `mode`, and makes it durable.
    fn release(&self, file: &File, mode: u32) -> io::Result<()>;
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
    fn remove(&self, path: &Path) -> io::Result<()>;
}

struct System;

impl Disk for System {
    fn person(&self) -> u32 {
        // SAFETY: it takes nothing, changes nothing and cannot fail.
        unsafe { libc::geteuid() }
    }

    fn create(&self, path: &Path) -> io::Result<File> {
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path)
    }

    fn regroup(&self, file: &File, group: u32) -> io::Result<()> {
        std::os::unix::fs::fchown(file, None, Some(group))
    }

    #[cfg(target_os = "linux")]
    fn has_access_list(&self, path: &Path) -> io::Result<bool> {
        use std::os::unix::ffi::OsStrExt;
        let path = std::ffi::CString::new(path.as_os_str().as_bytes())?;
        // SAFETY: both names end in a zero byte, and with no room given the
        // call writes nothing and answers with the size alone.
        let size = unsafe {
            libc::getxattr(
                path.as_ptr(),
                c"system.posix_acl_access".as_ptr(),
                std::ptr::null_mut(),
                0,
            )
        };
        if size >= 0 {
            return Ok(true);
        }
        let error = io::Error::last_os_error();
        match error.raw_os_error() {
            // No list, or a volume that has no such thing.
            Some(libc::ENODATA) | Some(libc::ENOTSUP) => Ok(false),
            _ => Err(error),
        }
    }

    /// Only Linux installs this way. Elsewhere the module is built for its
    /// tests alone, which say for themselves when a file has a list.
    #[cfg(not(target_os = "linux"))]
    fn has_access_list(&self, _path: &Path) -> io::Result<bool> {
        Ok(false)
    }

    fn fill(&self, file: &mut File, bytes: &[u8]) -> io::Result<()> {
        file.write_all(bytes)
    }

    /// Durable before the rename, so a power cut just after it cannot leave
    /// an empty file at the app's path.
    fn release(&self, file: &File, mode: u32) -> io::Result<()> {
        file.set_permissions(fs::Permissions::from_mode(mode))?;
        file.sync_all()
    }

    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }

    fn remove(&self, path: &Path) -> io::Result<()> {
        fs::remove_file(path)
    }
}

fn fail(step: Step) -> impl FnOnce(io::Error) -> ReplaceError {
    move |source| ReplaceError { step, source }
}

fn refused(why: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why)
}

fn replace_on(
    disk: &dyn Disk,
    new_version: &[u8],
    appimage: &Path,
    names: Leftovers,
) -> Result<(), ReplaceError> {
    if !is_appimage(new_version) {
        return Err(fail(Step::Check)(refused(
            "the download is not an AppImage",
        )));
    }

    // The file itself, and not a link to it: a rename onto a link would
    // replace the link and leave the old version where it is.
    let appimage = fs::canonicalize(appimage).map_err(fail(Step::Find))?;
    let installed = fs::metadata(&appimage).map_err(fail(Step::Find))?;
    if !installed.is_file() {
        return Err(fail(Step::Find)(refused(
            "the installed AppImage is not a file",
        )));
    }
    // What the app was at launch may not be what the path holds now. Only an
    // AppImage is replaced with one.
    let mut start = Vec::new();
    File::open(&appimage)
        .and_then(|file| file.take(16).read_to_end(&mut start))
        .map_err(fail(Step::Find))?;
    if !is_appimage(&start) {
        return Err(fail(Step::Find)(refused(
            "the installed file is not an AppImage",
        )));
    }
    // The new file will be this person's. Someone else's is left alone.
    if installed.uid() != disk.person() {
        return Err(fail(Step::Find)(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the installed AppImage belongs to someone else",
        )));
    }
    // With an access list, the permissions shown for the group are the most
    // the list may give. On a new file, which has no list, they would be the
    // group's own.
    if disk.has_access_list(&appimage).map_err(fail(Step::Find))? {
        return Err(fail(Step::Find)(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the installed AppImage has an access list",
        )));
    }
    let (parent, name) = parts_of(&appimage).map_err(fail(Step::Find))?;

    let token = uuid::Uuid::new_v4().simple().to_string();
    let staged = parent.join(leftover_name(names, &name, &token));
    // A folder that is not this person's to write to ends here. Nothing has
    // been touched.
    let mut file = disk.create(&staged).map_err(fail(Step::Stage))?;

    // Who may read and run it, as the old version had it, and nothing more.
    // The group's permissions are for the old file's group. A new file has
    // the group of the process or of the folder, so it is given the old
    // one's first, while only its owner can read it, unless it has that
    // group already. The set-user, set-group and sticky marks are dropped.
    let mode = carried_over(installed.permissions().mode());
    let in_group = file
        .metadata()
        .is_ok_and(|staged| staged.gid() == installed.gid())
        || disk.regroup(&file, installed.gid()).is_ok();
    let mode = if in_group {
        mode
    } else {
        without_the_group(mode)
    };
    // The permissions come last, when the file is whole: until then only its
    // owner can read it. Then the file is asked for an access list, which its
    // folder may have given it: with one, those permissions are the most the
    // list may give, and whoever it names is let in.
    let filled = disk
        .fill(&mut file, new_version)
        .and_then(|()| disk.release(&file, mode))
        .and_then(|()| {
            if disk.has_access_list(&staged)? {
                return Err(io::Error::new(
                    io::ErrorKind::PermissionDenied,
                    "the AppImage's folder gives new files an access list",
                ));
            }
            Ok(())
        });
    drop(file);
    if let Err(error) = filled {
        let _ = disk.remove(&staged);
        return Err(fail(Step::Write)(error));
    }

    if let Err(error) = disk.rename(&staged, &appimage) {
        let _ = disk.remove(&staged);
        return Err(fail(Step::Replace)(error));
    }

    // The new version is in place. Making the folder's own record durable is
    // tidying: if it fails, a power cut may bring the old version back whole,
    // and never part of either.
    let _ = File::open(&parent).and_then(|folder| folder.sync_all());
    Ok(())
}

/// What the new file has of the old one's `mode`: the permissions of the
/// owner, the group and everyone else, and no set-user, set-group or sticky
/// mark.
fn carried_over(mode: u32) -> u32 {
    mode & 0o777
}

/// The permissions of a new file that could not be given the old one's
/// group. The group it has was given nothing by the old file, so it has
/// nothing. The old group's members are now among everyone else, so everyone
/// else keeps only what the old group had too.
fn without_the_group(mode: u32) -> u32 {
    let group = (mode >> 3) & 0o7;
    mode & (0o700 | group)
}

fn parts_of(appimage: &Path) -> io::Result<(PathBuf, String)> {
    match (appimage.parent(), appimage.file_name()) {
        (Some(parent), Some(name)) => {
            Ok((parent.to_path_buf(), name.to_string_lossy().into_owned()))
        }
        _ => Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "not an AppImage path",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    const APPIMAGE: &str = "Notes.AppImage";
    const NAMES: Leftovers = Leftovers {
        beside: "nt",
        scratch: "notes",
    };

    /// Bytes that start as an AppImage does and then say which version they
    /// are.
    fn appimage_of(version: &str) -> Vec<u8> {
        let mut bytes = b"\x7fELF\x02\x01\x01\x00AI\x02\x00\x00\x00\x00\x00".to_vec();
        bytes.extend_from_slice(format!("version {version}").as_bytes());
        bytes
    }

    /// A folder with 1.0 in it, as a person keeps an AppImage: a file they
    /// can run.
    fn installed() -> (tempfile::TempDir, PathBuf) {
        let folder = tempfile::tempdir().unwrap();
        let appimage = folder.path().join(APPIMAGE);
        fs::write(&appimage, appimage_of("1.0")).unwrap();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o755)).unwrap();
        (folder, appimage)
    }

    fn entries(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    /// The real disk, with one movement made to fail.
    #[derive(Default)]
    struct Failing {
        fill: bool,
        rename: bool,
        /// The process ends before it can tidy up: nothing is removed.
        dead: bool,
        /// The process acts as a user who does not own the AppImage.
        someone_else: bool,
        /// The person is not in the old file's group.
        regroup: bool,
        regrouped: Cell<Option<u32>>,
        /// The AppImage has an access list.
        access_list: bool,
        /// The file beside the AppImage has one, as in a folder that gives
        /// every new file a list.
        staged_access_list: bool,
        /// Whether the file beside the AppImage has a list cannot be read.
        staged_list_unread: bool,
        /// The file beside the AppImage is said to have none, whatever it has.
        staged_list_missed: bool,
        /// Each movement in the order it was made, with the permissions the
        /// file beside the AppImage had when it began and how long it was.
        made: std::cell::RefCell<Vec<String>>,
        renames: Cell<usize>,
        creates: Cell<usize>,
        /// The permissions of the file beside the AppImage before anything
        /// was written to it.
        staged_mode: Cell<Option<u32>>,
    }

    impl Failing {
        fn note(&self, movement: &str, file: &File) {
            let now = file.metadata().unwrap();
            self.made.borrow_mut().push(format!(
                "{movement} at {:o} with {} bytes",
                now.permissions().mode() & 0o7777,
                now.len()
            ));
        }
    }

    impl Disk for Failing {
        fn person(&self) -> u32 {
            System.person() + u32::from(self.someone_else)
        }
        fn create(&self, path: &Path) -> io::Result<File> {
            self.creates.set(self.creates.get() + 1);
            self.made.borrow_mut().push("create".to_owned());
            System.create(path)
        }
        fn has_access_list(&self, path: &Path) -> io::Result<bool> {
            let staged = path.file_name().unwrap() != APPIMAGE;
            if staged && self.staged_list_unread {
                return Err(io::Error::other("the list could not be read"));
            }
            if staged && self.staged_list_missed {
                return Ok(false);
            }
            if (staged && self.staged_access_list) || (!staged && self.access_list) {
                return Ok(true);
            }
            System.has_access_list(path)
        }
        fn regroup(&self, file: &File, group: u32) -> io::Result<()> {
            self.note("regroup", file);
            self.regrouped.set(Some(group));
            if self.regroup {
                return Err(io::Error::from(io::ErrorKind::PermissionDenied));
            }
            System.regroup(file, group)
        }
        fn fill(&self, file: &mut File, bytes: &[u8]) -> io::Result<()> {
            self.note("fill", file);
            self.staged_mode
                .set(Some(file.metadata()?.permissions().mode() & 0o7777));
            if self.fill {
                // Half of it lands, as on a disk that fills up.
                file.write_all(&bytes[..bytes.len() / 2])?;
                return Err(io::Error::other("no space left on device"));
            }
            System.fill(file, bytes)
        }
        fn release(&self, file: &File, mode: u32) -> io::Result<()> {
            self.note("release", file);
            System.release(file, mode)
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            self.made.borrow_mut().push("rename".to_owned());
            self.renames.set(self.renames.get() + 1);
            if self.rename {
                return Err(io::Error::other("the rename was refused"));
            }
            System.rename(from, to)
        }
        fn remove(&self, path: &Path) -> io::Result<()> {
            if self.dead {
                return Err(io::Error::other("the process had ended"));
            }
            System.remove(path)
        }
    }

    #[test]
    fn the_new_version_takes_the_path_with_the_old_permissions_and_nothing_is_left_beside_it() {
        let (folder, appimage) = installed();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o750)).unwrap();

        replace(&appimage_of("2.0"), &appimage, NAMES).expect("replaced");

        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("2.0"));
        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
            0o750
        );
        assert_eq!(entries(folder.path()), [APPIMAGE]);
    }

    /// A running AppImage reads its own file for as long as it runs.
    #[test]
    fn whoever_holds_the_old_file_open_still_reads_the_whole_old_version() {
        let (_folder, appimage) = installed();
        let mut held = File::open(&appimage).unwrap();

        replace(&appimage_of("2.0"), &appimage, NAMES).expect("replaced");

        let mut read = Vec::new();
        held.read_to_end(&mut read).unwrap();
        assert_eq!(read, appimage_of("1.0"));
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("2.0"));
    }

    /// The rule itself: the path never holds part of a file, and never none.
    #[test]
    fn a_reader_of_the_path_only_ever_finds_a_whole_version() {
        let (_folder, appimage) = installed();
        // Long enough that a write in place would be caught halfway.
        let padded = |version: &str| {
            let mut bytes = appimage_of(version);
            bytes.resize(256 * 1024, version.as_bytes()[0]);
            bytes
        };
        let (one, two) = (padded("1.0"), padded("2.0"));
        fs::write(&appimage, &one).unwrap();
        let done = Arc::new(AtomicBool::new(false));

        let reader = {
            let (appimage, done) = (appimage.clone(), done.clone());
            let (one, two) = (one.clone(), two.clone());
            std::thread::spawn(move || {
                let mut reads = 0;
                while !done.load(Ordering::SeqCst) {
                    let found = fs::read(&appimage).expect("an app is at the path");
                    assert!(found == one || found == two, "part of a file was read");
                    reads += 1;
                }
                reads
            })
        };
        for round in 0..200 {
            let next = if round % 2 == 0 { &two } else { &one };
            replace(next, &appimage, NAMES).expect("replaced");
        }
        done.store(true, Ordering::SeqCst);

        assert!(reader.join().expect("every read was whole") > 0);
    }

    #[test]
    fn a_download_that_is_not_an_appimage_is_refused_before_anything_is_touched() {
        let (folder, appimage) = installed();
        let disk = Failing::default();
        let mut wrong_type = appimage_of("2.0");
        wrong_type[10] = 1;

        for not_one in [
            &b""[..],
            b"\x7fELF",
            b"an archive, or anything else that is not a program",
            &wrong_type,
        ] {
            let error = replace_on(&disk, not_one, &appimage, NAMES).unwrap_err();
            assert_eq!(error.step, Step::Check);
        }

        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!(disk.renames.get(), 0);
    }

    #[test]
    fn a_folder_that_cannot_be_written_to_refuses_and_the_old_version_stays() {
        let (folder, appimage) = installed();
        if fs::metadata(folder.path()).unwrap().uid() == 0 {
            // Nothing refuses the administrator, so there is nothing to see.
            panic!("run the tests as a person, not as the administrator");
        }
        fs::set_permissions(folder.path(), fs::Permissions::from_mode(0o555)).unwrap();

        let error = replace(&appimage_of("2.0"), &appimage, NAMES).unwrap_err();
        fs::set_permissions(folder.path(), fs::Permissions::from_mode(0o755)).unwrap();

        assert_eq!(error.step, Step::Stage);
        assert_eq!(error.source.kind(), io::ErrorKind::PermissionDenied);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
    }

    #[test]
    fn a_write_that_stops_halfway_leaves_the_old_version_and_no_file_beside_it() {
        let (folder, appimage) = installed();
        let disk = Failing {
            fill: true,
            ..Failing::default()
        };

        let error = replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Write);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!(disk.renames.get(), 0, "half a file is never moved in");
    }

    #[test]
    fn a_refused_rename_leaves_the_old_version_and_no_file_beside_it() {
        let (folder, appimage) = installed();
        let disk = Failing {
            rename: true,
            ..Failing::default()
        };

        let error = replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Replace);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
    }

    #[test]
    fn a_process_that_ends_before_the_rename_leaves_the_old_version_and_one_file_the_sweep_removes()
    {
        let (folder, appimage) = installed();
        let disk = Failing {
            rename: true,
            dead: true,
            ..Failing::default()
        };
        // What the sweep must leave alone: another app's file, a name with
        // the wrong mark, a token that is not one, and a folder.
        let token = "0123456789abcdef0123456789abcdef";
        let others = [
            format!(".Other.AppImage.nt-update-{token}"),
            format!(".{APPIMAGE}.other-update-{token}"),
            format!(".{APPIMAGE}.nt-update-{}", &token[1..]),
            format!(".{APPIMAGE}.nt-update-{}", token.to_uppercase()),
            format!("{APPIMAGE}.nt-update-{token}"),
        ];
        for other in &others {
            fs::write(folder.path().join(other), b"not ours").unwrap();
        }

        replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()).len(), others.len() + 2);

        assert_eq!(sweep(&appimage, NAMES), 1);

        let mut kept: Vec<String> = others.to_vec();
        kept.push(APPIMAGE.to_owned());
        kept.sort();
        assert_eq!(entries(folder.path()), kept);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(
            sweep(&appimage, NAMES),
            0,
            "and a second sweep finds nothing"
        );
    }

    #[test]
    fn an_appimage_reached_through_a_link_is_replaced_where_it_is_and_the_link_stays() {
        let (folder, appimage) = installed();
        let elsewhere = tempfile::tempdir().unwrap();
        let link = elsewhere.path().join("notes");
        std::os::unix::fs::symlink(&appimage, &link).unwrap();

        replace(&appimage_of("2.0"), &link, NAMES).expect("replaced");

        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("2.0"));
        assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!(entries(elsewhere.path()), ["notes"]);
    }

    #[test]
    fn an_appimage_that_is_no_longer_at_its_path_is_refused_and_nothing_is_made_there() {
        let (folder, appimage) = installed();
        fs::rename(&appimage, folder.path().join("Moved.AppImage")).unwrap();

        let error = replace(&appimage_of("2.0"), &appimage, NAMES).unwrap_err();
        assert_eq!(error.step, Step::Find);
        assert_eq!(entries(folder.path()), ["Moved.AppImage"]);

        // And a folder of that name is not an AppImage to replace.
        fs::create_dir(&appimage).unwrap();
        let error = replace(&appimage_of("2.0"), &appimage, NAMES).unwrap_err();
        assert_eq!(error.step, Step::Find);
        assert_eq!(entries(folder.path()), ["Moved.AppImage", APPIMAGE]);
    }

    /// While the new version is being written beside the old one, nobody
    /// else can read it or write to it, whatever the old one allowed.
    #[test]
    fn the_file_beside_the_appimage_is_its_owners_alone_until_it_is_whole() {
        let (_folder, appimage) = installed();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o777)).unwrap();
        let disk = Failing::default();

        replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).expect("replaced");

        assert_eq!(disk.staged_mode.get(), Some(0o600));
        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
            0o777
        );
    }

    /// A file already at the name is never opened: it is not written to, and
    /// not emptied.
    #[test]
    fn a_name_that_is_taken_is_never_written_over() {
        let folder = tempfile::tempdir().unwrap();
        let taken = folder.path().join("taken");
        fs::write(&taken, b"someone's file").unwrap();

        let error = System.create(&taken).unwrap_err();

        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read(&taken).unwrap(), b"someone's file");
    }

    /// A new file belongs to whoever makes it. Replacing another person's
    /// AppImage would hand it to this one, so it is left alone.
    #[test]
    fn an_appimage_that_belongs_to_someone_else_is_refused_before_anything_is_touched() {
        let (folder, appimage) = installed();
        let disk = Failing {
            someone_else: true,
            ..Failing::default()
        };

        let error = replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Find);
        assert_eq!(error.source.kind(), io::ErrorKind::PermissionDenied);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!((disk.creates.get(), disk.renames.get()), (0, 0));
    }

    /// A group of the person's other than the one `file` has now.
    fn another_group_of_the_person(file: &Path) -> u32 {
        let now = fs::metadata(file).unwrap().gid();
        let mut groups: [libc::gid_t; 256] = [0; 256];
        // SAFETY: the array is as long as the count says.
        let count = unsafe { libc::getgroups(256, groups.as_mut_ptr()) };
        assert!(count > 0, "the person's groups could not be read");
        groups[..count as usize]
            .iter()
            .copied()
            .find(|group| *group != now)
            .expect("run the tests as a person who is in two groups")
    }

    /// The group's permissions are for the old file's group, so the new file
    /// is in it too, and not in the group a new file is given.
    #[test]
    fn the_new_version_is_in_the_old_ones_group() {
        let (_folder, appimage) = installed();
        let group = another_group_of_the_person(&appimage);
        std::os::unix::fs::chown(&appimage, None, Some(group)).unwrap();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o770)).unwrap();
        let disk = Failing::default();

        replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).expect("replaced");

        let replaced = fs::metadata(&appimage).unwrap();
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("2.0"));
        assert_eq!(disk.regrouped.get(), Some(group));
        assert_eq!(replaced.gid(), group);
        assert_eq!(replaced.permissions().mode() & 0o7777, 0o770);
        assert_eq!(
            disk.staged_mode.get(),
            Some(0o600),
            "it changed group while only its owner could read it"
        );
    }

    /// The new file then has some other group, which the old file gave
    /// nothing to. It gets nothing: not to write, and not to read or run.
    #[test]
    fn where_the_old_group_cannot_be_given_no_group_has_any_permission() {
        // The old group's members are among everyone else on the new file, so
        // everyone else keeps only what that group had as well.
        for (old, new) in [
            (0o775, 0o705),
            (0o750, 0o700),
            (0o705, 0o700),
            (0o604, 0o600),
            (0o754, 0o704),
            (0o757, 0o705),
        ] {
            let (folder, appimage) = installed();
            let group = another_group_of_the_person(&appimage);
            std::os::unix::fs::chown(&appimage, None, Some(group)).unwrap();
            fs::set_permissions(&appimage, fs::Permissions::from_mode(old)).unwrap();
            let disk = Failing {
                regroup: true,
                ..Failing::default()
            };

            replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).expect("replaced");

            let replaced = fs::metadata(&appimage).unwrap();
            assert_eq!(fs::read(&appimage).unwrap(), appimage_of("2.0"));
            assert_eq!(disk.regrouped.get(), Some(group));
            assert_ne!(replaced.gid(), group);
            assert_eq!(replaced.permissions().mode() & 0o7777, new, "from {old:o}");
            assert_eq!(entries(folder.path()), [APPIMAGE]);
        }
    }

    /// A new file made beside the old one usually has its group already.
    #[test]
    fn a_file_that_is_already_in_the_old_ones_group_is_not_given_it_again() {
        let (_folder, appimage) = installed();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o775)).unwrap();
        let group = fs::metadata(&appimage).unwrap().gid();
        // Were it asked for, it would be refused, and the group would lose
        // its permissions.
        let disk = Failing {
            regroup: true,
            ..Failing::default()
        };

        replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).expect("replaced");

        let replaced = fs::metadata(&appimage).unwrap();
        assert_eq!(disk.regrouped.get(), None);
        assert_eq!(replaced.gid(), group);
        assert_eq!(replaced.permissions().mode() & 0o7777, 0o775);
    }

    /// The order that keeps the new version to its owner until it is whole:
    /// the group first, then every byte, and the permissions last.
    #[test]
    fn the_group_and_the_bytes_come_before_the_permissions_and_the_rename_last() {
        let (_folder, appimage) = installed();
        let group = another_group_of_the_person(&appimage);
        std::os::unix::fs::chown(&appimage, None, Some(group)).unwrap();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o775)).unwrap();
        let new_version = appimage_of("2.0");
        let disk = Failing::default();

        replace_on(&disk, &new_version, &appimage, NAMES).expect("replaced");

        assert_eq!(
            *disk.made.borrow(),
            [
                "create".to_owned(),
                "regroup at 600 with 0 bytes".to_owned(),
                "fill at 600 with 0 bytes".to_owned(),
                format!("release at 600 with {} bytes", new_version.len()),
                "rename".to_owned(),
            ]
        );
    }

    /// A program that ran as its owner or its group whoever started it does
    /// not hand that on to a file this process wrote.
    #[test]
    fn the_set_user_and_set_group_marks_are_not_carried_over() {
        let (_folder, appimage) = installed();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o6755)).unwrap();
        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
            0o6755,
            "the old file has both marks"
        );

        replace(&appimage_of("2.0"), &appimage, NAMES).expect("replaced");

        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
            0o755
        );
    }

    /// The mask alone, since macOS lets nobody but the administrator put the
    /// sticky mark on a file.
    #[test]
    fn no_mark_is_among_the_permissions_that_are_carried_over() {
        for (mark, name) in [
            (0o4000, "set-user"),
            (0o2000, "set-group"),
            (0o1000, "sticky"),
        ] {
            assert_eq!(carried_over(mark | 0o755), 0o755, "the {name} mark");
        }
        // Every permission is, and what kind of file it is, which the system
        // gives in the same number, is not.
        assert_eq!(carried_over(0o107777), 0o777);
    }

    /// With an access list the permissions shown for the group are the most
    /// the list may give, and a new file has no list.
    #[test]
    fn an_appimage_with_an_access_list_is_refused_before_anything_is_touched() {
        let (folder, appimage) = installed();
        let disk = Failing {
            access_list: true,
            ..Failing::default()
        };

        let error = replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Find);
        assert_eq!(error.source.kind(), io::ErrorKind::PermissionDenied);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!((disk.creates.get(), disk.renames.get()), (0, 0));
    }

    /// An entry of an access list as the system numbers it: whose it is, and
    /// what it gives.
    #[cfg(target_os = "linux")]
    type Entry = (u16, u16);

    /// The owner (all), one named user (all), the group (read and run), the
    /// most a named entry or the group may have (all), and everyone else
    /// (read and run).
    #[cfg(target_os = "linux")]
    const NAMES_ONE_MORE_USER: [Entry; 5] = [(0x01, 7), (0x02, 7), (0x04, 5), (0x10, 7), (0x20, 5)];

    /// The owner, the group and everyone else, and nobody by name.
    #[cfg(target_os = "linux")]
    const NAMES_NOBODY: [Entry; 3] = [(0x01, 7), (0x04, 5), (0x20, 5)];

    /// Puts a real list on `path`, under the system's name for the list of a
    /// file or for the one a folder gives to every new file. Where the volume
    /// keeps no lists the test fails, and does not pass unseen.
    #[cfg(target_os = "linux")]
    fn give_list(path: &Path, name: &std::ffi::CStr, entries: &[Entry]) {
        use std::os::unix::ffi::OsStrExt;
        let path = std::ffi::CString::new(path.as_os_str().as_bytes()).unwrap();
        // The list as the system stores it: its version, then the entries.
        let mut list = 2u32.to_le_bytes().to_vec();
        for (kind, may) in entries {
            // Only a named entry says who it is for.
            let who = if *kind == 0x02 {
                System.person()
            } else {
                u32::MAX
            };
            list.extend_from_slice(&kind.to_le_bytes());
            list.extend_from_slice(&may.to_le_bytes());
            list.extend_from_slice(&who.to_le_bytes());
        }
        // SAFETY: both names end in a zero byte and the length is the list's.
        let set = unsafe {
            libc::setxattr(
                path.as_ptr(),
                name.as_ptr(),
                list.as_ptr().cast(),
                list.len(),
                0,
            )
        };
        assert_eq!(
            set,
            0,
            "run the tests where a file and a folder can have an access list: {}",
            io::Error::last_os_error()
        );
    }

    /// The same with a real list, which a person may put on a file of their
    /// own: one more user may write, and the file then shows its group as
    /// able to write, which it is not.
    #[cfg(target_os = "linux")]
    #[test]
    fn an_appimage_with_a_real_access_list_is_refused_and_keeps_its_list() {
        let (folder, appimage) = installed();
        give_list(&appimage, c"system.posix_acl_access", &NAMES_ONE_MORE_USER);
        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o777,
            0o775,
            "the group is shown as able to write, and is not"
        );

        let error = replace(&appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Find);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert!(System.has_access_list(&appimage).unwrap());
    }

    /// A folder may give every new file a list. The new version would then let
    /// in whoever that list names, so it does not take the old one's place.
    #[test]
    fn a_new_file_that_is_given_an_access_list_is_removed_and_the_old_version_stays() {
        let (folder, appimage) = installed();
        let disk = Failing {
            staged_access_list: true,
            ..Failing::default()
        };

        let error = replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Write);
        assert_eq!(error.source.kind(), io::ErrorKind::PermissionDenied);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!((disk.creates.get(), disk.renames.get()), (1, 0));
    }

    /// A list that cannot be asked about may be there.
    #[test]
    fn a_new_file_whose_access_list_cannot_be_read_is_removed_and_the_old_version_stays() {
        let (folder, appimage) = installed();
        let disk = Failing {
            staged_list_unread: true,
            ..Failing::default()
        };

        let error = replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Write);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!(disk.renames.get(), 0);
    }

    /// The same with a real folder of that kind. The AppImage was there
    /// before the folder had its list, so it has none itself, and it shows
    /// its group as able to write: on a file with the folder's list, that
    /// would let the user the list names write to the program.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_real_folder_that_gives_every_new_file_an_access_list_refuses_and_the_old_version_stays() {
        let (folder, appimage) = installed();
        fs::set_permissions(&appimage, fs::Permissions::from_mode(0o775)).unwrap();
        give_list(
            folder.path(),
            c"system.posix_acl_default",
            &NAMES_ONE_MORE_USER,
        );
        assert!(!System.has_access_list(&appimage).unwrap());

        let error = replace(&appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Write);
        assert_eq!(error.source.kind(), io::ErrorKind::PermissionDenied);
        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("1.0"));
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert!(!System.has_access_list(&appimage).unwrap());
        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
            0o775
        );

        // Were the new file not asked, it would take the path with the
        // folder's list on it, and the named user could write to it.
        let not_asking = Failing {
            staged_list_missed: true,
            ..Failing::default()
        };
        replace_on(&not_asking, &appimage_of("2.0"), &appimage, NAMES).expect("replaced");
        assert!(System.has_access_list(&appimage).unwrap());
        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
            0o775
        );
    }

    /// A folder's list of the owner, the group and everyone else alone only
    /// says what a new file's permissions start as. The new file has no list, and is not refused.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_real_folder_whose_list_names_nobody_does_not_stop_the_update() {
        let (folder, appimage) = installed();
        give_list(folder.path(), c"system.posix_acl_default", &NAMES_NOBODY);

        replace(&appimage_of("2.0"), &appimage, NAMES).expect("replaced");

        assert_eq!(fs::read(&appimage).unwrap(), appimage_of("2.0"));
        assert_eq!(
            fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
            0o755
        );
        assert!(!System.has_access_list(&appimage).unwrap());
        assert_eq!(entries(folder.path()), [APPIMAGE]);
    }

    /// The file's own write permission guards what is in it, and nothing is
    /// written into it. The new version is as read-only as the old one was.
    #[test]
    fn a_read_only_appimage_of_the_persons_own_is_replaced_and_stays_read_only() {
        for mode in [0o444, 0o555] {
            let (folder, appimage) = installed();
            fs::set_permissions(&appimage, fs::Permissions::from_mode(mode)).unwrap();

            replace(&appimage_of("2.0"), &appimage, NAMES).expect("replaced");

            assert_eq!(fs::read(&appimage).unwrap(), appimage_of("2.0"));
            assert_eq!(
                fs::metadata(&appimage).unwrap().permissions().mode() & 0o7777,
                mode
            );
            assert_eq!(entries(folder.path()), [APPIMAGE]);
        }
    }

    /// The path held an AppImage at launch. If it holds something else now,
    /// that is not this app's to replace.
    #[test]
    fn a_file_at_the_path_that_is_not_an_appimage_is_refused_and_left_as_it_is() {
        let (folder, appimage) = installed();
        fs::write(&appimage, b"a note someone saved under the app's name").unwrap();
        let disk = Failing::default();

        let error = replace_on(&disk, &appimage_of("2.0"), &appimage, NAMES).unwrap_err();

        assert_eq!(error.step, Step::Find);
        assert_eq!(
            fs::read(&appimage).unwrap(),
            b"a note someone saved under the app's name"
        );
        assert_eq!(entries(folder.path()), [APPIMAGE]);
        assert_eq!((disk.creates.get(), disk.renames.get()), (0, 0));
    }

    #[test]
    fn only_a_program_marked_as_an_appimage_is_one() {
        assert!(is_appimage(&appimage_of("1.0")));
        assert!(!is_appimage(b"\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00"));
        assert!(!is_appimage(b"\x1f\x8b an archive"));
    }
}
