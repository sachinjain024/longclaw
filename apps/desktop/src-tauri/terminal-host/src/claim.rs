//! Exactly one host (LC-291a, spec § The host, checklist 2.2).
//!
//! A host lives in one folder, private to the user (`0700`), which holds two
//! names: a lock file and the well-known socket the app connects to.
//!
//! **The lock comes first.** A host takes an exclusive `flock` on the lock file
//! before it touches the socket, and holds it until it exits; the kernel lets
//! go of it then, however the host ended. So a host that holds the lock knows
//! no other host is alive, and only then may it treat a socket that refuses a
//! connection as dead. Without the lock, a refusal proves little: a live host
//! whose backlog is full refuses too.
//!
//! **Claiming the socket** never leaves a moment with no socket at the name,
//! and never removes a live host's socket:
//!
//! 1. bind a private name beside the well-known one;
//! 2. hard-link it to the well-known name, which fails if the name is taken;
//! 3. if it is taken, prove the incumbent dead by connecting: only a refused or
//!    a missing connection proves it, never a timeout or a permission error;
//! 4. re-check that the entry is still the one that was proven dead, then
//!    rename the private name over it, which replaces it in one step.
//!
//! The well-known name is never unlinked, not to relink it and not on
//! shutdown: a client that finds a socket there that refuses, with the lock
//! free, knows the host is gone ([`probe`]).

use std::fs::{self, File, OpenOptions};
use std::io;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

/// The socket's name in the host's folder.
pub const SOCKET: &str = "host.sock";
/// The lock file's name in the host's folder.
pub const LOCK: &str = "host.lock";

/// How long a starting host keeps trying for the lock. A client's [`probe`]
/// holds it shared for an instant, and a host must not mistake that for
/// another host.
pub const LOCK_PATIENCE: Duration = Duration::from_millis(500);

/// How many times a claim starts over when another claimer changed the entry
/// under it.
const CLAIM_ATTEMPTS: usize = 5;

/// A claimed endpoint: the lock, held for as long as this lives, and the
/// listener at the well-known name.
pub struct Claim {
    pub listener: UnixListener,
    pub socket: PathBuf,
    _lock: File,
}

/// Why a host did not claim the endpoint.
#[derive(Debug)]
pub enum ClaimError {
    /// Another host holds the lock, or answers at the socket.
    AlreadyRunning,
    /// The incumbent socket could not be proven dead: it neither answered nor
    /// refused. Taking it over might strand a live host's terminals.
    CannotTell(io::Error),
    /// The folder is not one only this user can use.
    UnsafeFolder(String),
    Io(io::Error),
}

impl std::fmt::Display for ClaimError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ClaimError::AlreadyRunning => write!(f, "another terminal host is already running"),
            ClaimError::CannotTell(error) => {
                write!(f, "cannot tell whether the running host is alive: {error}")
            }
            ClaimError::UnsafeFolder(why) => write!(f, "the host's folder is not private: {why}"),
            ClaimError::Io(error) => write!(f, "{error}"),
        }
    }
}

impl From<io::Error> for ClaimError {
    fn from(error: io::Error) -> Self {
        ClaimError::Io(error)
    }
}

/// Claim the endpoint in `dir`, creating the folder if it is missing.
pub fn claim(dir: &Path) -> Result<Claim, ClaimError> {
    claim_within(dir, LOCK_PATIENCE)
}

/// [`claim`], waiting up to `patience` for the lock. A host that has just
/// received another's terminals waits for that host to exit, which it does
/// as soon as it has heard `received`.
pub fn claim_within(dir: &Path, patience: Duration) -> Result<Claim, ClaimError> {
    private_folder(dir)?;
    let lock = take_lock(&dir.join(LOCK), patience)?;
    let socket = dir.join(SOCKET);
    for _ in 0..CLAIM_ATTEMPTS {
        if let Some(listener) = claim_socket(dir, &socket)? {
            return Ok(Claim {
                listener,
                socket,
                _lock: lock,
            });
        }
    }
    Err(ClaimError::CannotTell(io::Error::other(
        "the socket kept changing while it was being claimed",
    )))
}

/// Make `dir` a folder only this user can use: created `0700` if missing,
/// tightened to `0700` if it is this user's, refused if it is anyone else's
/// or not a folder at all.
fn private_folder(dir: &Path) -> Result<(), ClaimError> {
    match fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)
    {
        Ok(()) => {}
        Err(error) => return Err(error.into()),
    }
    // `symlink_metadata`: a link planted in the folder's place is refused, not
    // followed.
    let metadata = fs::symlink_metadata(dir)?;
    if !metadata.is_dir() {
        return Err(ClaimError::UnsafeFolder(format!(
            "{} is not a folder",
            dir.display()
        )));
    }
    // SAFETY: geteuid cannot fail.
    let me = unsafe { libc::geteuid() };
    if metadata.uid() != me {
        return Err(ClaimError::UnsafeFolder(format!(
            "{} belongs to another user",
            dir.display()
        )));
    }
    if metadata.mode() & 0o777 != 0o700 {
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

fn open_lock(path: &Path, create: bool) -> io::Result<File> {
    OpenOptions::new()
        .read(true)
        .write(create)
        .create(create)
        .truncate(false)
        .mode(0o600)
        .open(path)
}

fn take_lock(path: &Path, patience: Duration) -> Result<File, ClaimError> {
    let file = open_lock(path, true)?;
    let started = Instant::now();
    loop {
        match flock(&file, libc::LOCK_EX | libc::LOCK_NB) {
            Ok(()) => return Ok(file),
            Err(error) if error.raw_os_error() == Some(libc::EWOULDBLOCK) => {
                if started.elapsed() >= patience {
                    return Err(ClaimError::AlreadyRunning);
                }
                thread::sleep(Duration::from_millis(20));
            }
            Err(error) => return Err(error.into()),
        }
    }
}

fn flock(file: &File, operation: libc::c_int) -> io::Result<()> {
    // SAFETY: a valid descriptor; flock takes no pointers.
    if unsafe { libc::flock(file.as_raw_fd(), operation) } == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// One pass of the claim. `None` means the entry changed under it and the
/// claim should start over.
fn claim_socket(dir: &Path, socket: &Path) -> Result<Option<UnixListener>, ClaimError> {
    let private = dir.join(format!(".{SOCKET}.{}", std::process::id()));
    // A private name left by a host that had this pid before is not live:
    // this process holds the lock.
    let _ = fs::remove_file(&private);
    let listener = UnixListener::bind(&private)?;
    let outcome = place(&private, socket);
    // The listener stays bound through whichever name is left; the private
    // one goes once the socket is in place or the claim is given up.
    let _ = fs::remove_file(&private);
    match outcome {
        Ok(true) => Ok(Some(listener)),
        Ok(false) => Ok(None),
        Err(error) => Err(error),
    }
}

/// Put the socket bound at `private` at `socket`: `true` once it is there.
fn place(private: &Path, socket: &Path) -> Result<bool, ClaimError> {
    match fs::hard_link(private, socket) {
        Ok(()) => return Ok(true),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error.into()),
    }
    // Someone's socket is at the name. Note which entry it is, prove it dead,
    // and replace it only if the entry is still that one.
    let Some(before) = identity(socket)? else {
        return Ok(false);
    };
    match reach(socket) {
        Reach::Answered => return Err(ClaimError::AlreadyRunning),
        Reach::CannotTell(error) => return Err(ClaimError::CannotTell(error)),
        Reach::Refused | Reach::Missing => {}
    }
    if identity(socket)? != Some(before) {
        return Ok(false);
    }
    fs::rename(private, socket)?;
    Ok(true)
}

/// The entry at `path` as (device, inode), or `None` when there is none.
fn identity(path: &Path) -> io::Result<Option<(u64, u64)>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => Ok(Some((metadata.dev(), metadata.ino()))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// What a connection to a socket proved.
#[derive(Debug)]
enum Reach {
    Answered,
    /// Nothing is listening on it: the one answer, with no entry at all, that
    /// proves a host gone.
    Refused,
    Missing,
    /// A timeout, a permission error, anything else: proves nothing.
    CannotTell(io::Error),
}

fn reach(socket: &Path) -> Reach {
    match UnixStream::connect(socket) {
        Ok(_) => Reach::Answered,
        Err(error) => match error.raw_os_error() {
            Some(libc::ECONNREFUSED) => Reach::Refused,
            Some(libc::ENOENT) => Reach::Missing,
            _ => Reach::CannotTell(error),
        },
    }
}

/// What a client can say about the host in `dir`.
#[derive(Debug, PartialEq, Eq)]
pub enum HostState {
    /// It answered.
    Alive,
    /// Proven gone: its socket refused or is missing, and nothing holds the
    /// lock. Only now may a client start a new host, or resume terminals the
    /// host was holding.
    Gone,
    /// Neither: it did not answer, but it was not proven gone. The app says it
    /// is reconnecting, and never resumes anything.
    Unreachable,
}

/// Ask whether the host in `dir` is alive, without changing anything there.
///
/// "Can't tell" is never "dead": a refused or missing socket means gone only
/// when nothing holds the lock, because a host that holds it is alive, if not
/// yet answering. A timeout or a permission error proves nothing at all.
pub fn probe(dir: &Path) -> HostState {
    match reach(&dir.join(SOCKET)) {
        Reach::Answered => HostState::Alive,
        Reach::CannotTell(_) => HostState::Unreachable,
        Reach::Refused | Reach::Missing => match lock_held(&dir.join(LOCK)) {
            Ok(false) => HostState::Gone,
            Ok(true) | Err(_) => HostState::Unreachable,
        },
    }
}

/// Whether a host holds the lock. Takes it shared for an instant to find out,
/// which a starting host waits through ([`LOCK_PATIENCE`]).
fn lock_held(path: &Path) -> io::Result<bool> {
    let file = match open_lock(path, false) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error),
    };
    match flock(&file, libc::LOCK_SH | libc::LOCK_NB) {
        Ok(()) => {
            flock(&file, libc::LOCK_UN)?;
            Ok(false)
        }
        Err(error) if error.raw_os_error() == Some(libc::EWOULDBLOCK) => Ok(true),
        Err(error) => Err(error),
    }
}

/// Whether a peer may use the host: only the user the host runs as.
pub fn peer_allowed(stream: &UnixStream) -> bool {
    let (mut uid, mut gid) = (0, 0);
    // SAFETY: a valid socket descriptor and two valid out-pointers.
    let status = unsafe { libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) };
    // SAFETY: geteuid cannot fail.
    status == 0 && same_user(uid, unsafe { libc::geteuid() })
}

fn same_user(peer: libc::uid_t, me: libc::uid_t) -> bool {
    peer == me
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A fresh folder for one test, short enough for a socket path.
    fn folder() -> PathBuf {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "lcc-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn answers(socket: &Path) -> bool {
        UnixStream::connect(socket).is_ok()
    }

    #[test]
    fn a_claim_in_an_empty_place_makes_a_private_folder_and_listens() {
        let dir = folder();
        let claim = claim(&dir).unwrap();
        assert_eq!(fs::metadata(&dir).unwrap().mode() & 0o777, 0o700);
        assert!(answers(&claim.socket));
        assert_eq!(claim.socket, dir.join(SOCKET));
        let names: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        let mut names = names;
        names.sort();
        assert_eq!(names, [LOCK, SOCKET], "the private name is gone");
    }

    #[test]
    fn a_second_claim_while_the_first_lives_is_refused() {
        let dir = folder();
        let first = claim(&dir).unwrap();
        assert!(matches!(claim(&dir), Err(ClaimError::AlreadyRunning)));
        assert!(answers(&first.socket), "the first host still answers");
    }

    #[test]
    fn a_dead_hosts_socket_is_replaced_and_never_left_missing() {
        let dir = folder();
        let socket = {
            let dead = claim(&dir).unwrap();
            dead.socket.clone()
            // The host ends here: its lock goes, its socket stays.
        };
        assert!(socket.exists(), "a host never removes its socket");
        assert!(!answers(&socket));
        assert_eq!(probe(&dir), HostState::Gone);
        let next = claim(&dir).unwrap();
        assert!(answers(&next.socket));
        assert_eq!(probe(&dir), HostState::Alive);
    }

    /// A host from a build without the lock, still listening: the lock is free,
    /// but connecting proves it alive, so it is not replaced.
    #[test]
    fn a_live_socket_is_never_taken_over_even_with_the_lock_free() {
        let dir = folder();
        private_folder(&dir).unwrap();
        let socket = dir.join(SOCKET);
        let incumbent = UnixListener::bind(&socket).unwrap();
        assert!(matches!(claim(&dir), Err(ClaimError::AlreadyRunning)));
        drop(incumbent);
        assert!(socket.exists());
    }

    /// A socket the claimer may not connect to neither answers nor refuses.
    #[test]
    fn a_socket_that_cannot_be_reached_is_not_proven_dead() {
        let dir = folder();
        private_folder(&dir).unwrap();
        let socket = dir.join(SOCKET);
        let incumbent = UnixListener::bind(&socket).unwrap();
        fs::set_permissions(&socket, fs::Permissions::from_mode(0o000)).unwrap();
        assert!(matches!(claim(&dir), Err(ClaimError::CannotTell(_))));
        assert_eq!(probe(&dir), HostState::Unreachable, "never gone");
        let before = fs::symlink_metadata(&socket).unwrap().ino();
        assert_eq!(fs::symlink_metadata(&socket).unwrap().ino(), before);
        drop(incumbent);
    }

    #[test]
    fn a_host_that_holds_the_lock_but_does_not_answer_is_unreachable_not_gone() {
        let dir = folder();
        private_folder(&dir).unwrap();
        let lock = take_lock(&dir.join(LOCK), LOCK_PATIENCE).unwrap();
        assert_eq!(probe(&dir), HostState::Unreachable, "no socket yet");
        let stale = UnixListener::bind(dir.join(SOCKET)).unwrap();
        drop(stale);
        assert_eq!(probe(&dir), HostState::Unreachable, "a socket that refuses");
        drop(lock);
        assert_eq!(probe(&dir), HostState::Gone);
    }

    /// A host that holds the lock is alive even while its socket refuses, as
    /// one does whose backlog is full, or that has not started listening: a
    /// refusal is proof of death only to a claimer that holds the lock.
    #[test]
    fn a_refusing_socket_is_not_taken_while_another_host_holds_the_lock() {
        let dir = folder();
        private_folder(&dir).unwrap();
        let lock = take_lock(&dir.join(LOCK), LOCK_PATIENCE).unwrap();
        drop(UnixListener::bind(dir.join(SOCKET)).unwrap());
        let before = identity(&dir.join(SOCKET)).unwrap();
        assert!(matches!(claim(&dir), Err(ClaimError::AlreadyRunning)));
        assert_eq!(identity(&dir.join(SOCKET)).unwrap(), before, "untouched");
        drop(lock);
        assert!(claim(&dir).is_ok(), "and taken once that host is gone");
    }

    #[test]
    fn a_folder_that_is_too_open_is_made_private() {
        let dir = folder();
        fs::create_dir_all(&dir).unwrap();
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
        let _claim = claim(&dir).unwrap();
        assert_eq!(fs::metadata(&dir).unwrap().mode() & 0o777, 0o700);
    }

    #[test]
    fn a_link_in_the_folders_place_is_refused() {
        let dir = folder();
        let elsewhere = folder();
        fs::create_dir_all(&elsewhere).unwrap();
        std::os::unix::fs::symlink(&elsewhere, &dir).unwrap();
        assert!(matches!(claim(&dir), Err(ClaimError::UnsafeFolder(_))));
        fs::remove_file(&dir).unwrap();
    }

    #[test]
    fn probing_an_empty_place_says_gone_and_creates_nothing() {
        let dir = folder();
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(probe(&dir), HostState::Gone);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    }

    #[test]
    fn only_the_hosts_own_user_is_let_in() {
        assert!(same_user(501, 501));
        assert!(!same_user(502, 501));
        assert!(!same_user(0, 501), "not even root");
        let dir = folder();
        let claim = claim(&dir).unwrap();
        let client = UnixStream::connect(&claim.socket).unwrap();
        let (server, _) = claim.listener.accept().unwrap();
        assert!(peer_allowed(&server));
        drop(client);
    }
}
