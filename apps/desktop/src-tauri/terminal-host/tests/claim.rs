//! Keep these tests in a separate test binary that never spawns children.
//! A concurrent fork can keep a listener or flock alive until exec, even
//! after this process drops its last handle (LC-291a 2.5).

use longclaw_terminal_host::claim::{claim, probe, ClaimError, HostState};
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::os::unix::net::UnixStream;

#[test]
fn a_dead_hosts_socket_is_replaced_and_never_left_missing() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    let socket = {
        let dead = claim(dir).unwrap();
        dead.socket.clone()
        // The host ends here: its lock goes, its socket stays.
    };
    assert!(socket.exists(), "a host never removes its socket");
    assert_eq!(
        UnixStream::connect(&socket).unwrap_err().kind(),
        std::io::ErrorKind::ConnectionRefused
    );
    assert_eq!(probe(dir), HostState::Gone);
    let next = claim(dir).unwrap();
    UnixStream::connect(&next.socket).unwrap();
    assert_eq!(probe(dir), HostState::Alive);
}

#[test]
fn a_host_that_holds_the_lock_but_does_not_answer_is_unreachable_not_gone() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    {
        let host = claim(dir).unwrap();
        // Dropping just the listener leaves the claim's lock held until scope exit.
        drop(host.listener);
        let private = dir.join("private.sock");
        fs::rename(&host.socket, &private).unwrap();
        assert_eq!(probe(dir), HostState::Unreachable, "socket renamed away");
        fs::rename(private, &host.socket).unwrap();
        assert_eq!(probe(dir), HostState::Unreachable, "a socket that refuses");
    }
    assert_eq!(probe(dir), HostState::Gone);
}

/// A host that holds the lock is alive even while its socket refuses, as
/// one does whose backlog is full, or that has not started listening: a
/// refusal is proof of death only to a claimer that holds the lock.
#[test]
fn a_refusing_socket_is_not_taken_while_another_host_holds_the_lock() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    {
        let host = claim(dir).unwrap();
        drop(host.listener);
        let identity = || {
            let socket = fs::symlink_metadata(&host.socket).unwrap();
            (socket.dev(), socket.ino())
        };
        let before = identity();
        assert!(matches!(claim(dir), Err(ClaimError::AlreadyRunning)));
        assert_eq!(identity(), before, "untouched");
    }
    assert!(claim(dir).is_ok(), "and taken once that host is gone");
}
