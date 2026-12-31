//! A copy that cannot update itself says its updates are unavailable, and
//! asks nothing of the update server. So does one whose update address is on
//! a host the app does not allow.

mod support;

use longshell_core::{ErrorCode, UnsupportedReason};
use support::{builder, open, Answer, TestClock, UpdateServer, KEY, NAMES};
use tauri_plugin_longshell_updater::{Builder, InstallerType, Schedule, ThisCopy, UpdateState};

const ON: Schedule = Schedule {
    automatic: true,
    last_success_at: None,
};

#[test]
fn a_development_build_is_unavailable_and_the_server_sees_no_request() {
    let server = UpdateServer::start();
    server.answer(Answer::Newer {
        file_host: "127.0.0.1",
    });
    // What the plugin finds out for itself: a test binary is a development
    // build on every system.
    let run = open(
        Builder::new(NAMES, &["127.0.0.1"])
            .update_address(server.address())
            .public_key(KEY)
            .automatic_checks(true),
    );

    assert_eq!(ThisCopy::detect(), ThisCopy::Development);
    assert_eq!(run.updates.status().state, UpdateState::Unavailable);
    let now = run.updates.check_now().expect("not an error");
    assert_eq!(now.state, UpdateState::Unavailable);
    let scheduled = run.updates.check_scheduled(&ON).expect("not an error");
    assert_eq!(scheduled.state, UpdateState::Unavailable);
    assert_eq!(run.updates.next_check_in(&ON), None);

    // Calling download or install directly is refused, and changes nothing.
    for (operation, error) in [
        (
            "download",
            run.updates.download(&mut |_, _| {}).unwrap_err(),
        ),
        ("install", run.updates.install_and_restart().unwrap_err()),
    ] {
        assert_eq!(error.code, ErrorCode::Unsupported);
        assert_eq!(error.unsupported_reason(), Some(UnsupportedReason::Install));
        assert_eq!(
            error.context.get("operation").map(String::as_str),
            Some(operation)
        );
    }
    assert_eq!(server.requests(), 0);
}

#[test]
fn a_copy_that_can_only_check_downloads_and_installs_nothing() {
    let server = UpdateServer::start();
    server.answer(Answer::Newer {
        file_host: "127.0.0.1",
    });
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock));

    let status = run.updates.check_now().expect("checks work");
    assert_eq!(status.state, UpdateState::Available);
    assert_eq!(server.requests(), 1);

    let error = run.updates.download(&mut |_, _| {}).unwrap_err();
    assert_eq!(error.unsupported_reason(), Some(UnsupportedReason::Install));
    let error = run.updates.install_and_restart().unwrap_err();
    assert_eq!(error.unsupported_reason(), Some(UnsupportedReason::Install));
    assert_eq!(server.requests(), 1, "the file was never asked for");
    assert!(!run.updates.status().downloaded);
}

#[test]
fn an_update_address_on_a_host_the_app_does_not_allow_is_never_asked() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let reported = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let seen = reported.clone();
    // The server is at 127.0.0.1, and the app allows another host only.
    let run = open(
        Builder::new(NAMES, &["updates.example.com"])
            .update_address(server.address())
            .public_key(KEY)
            .automatic_checks(true)
            .clock(clock)
            .this_copy(ThisCopy::ChecksOnly)
            .on_failure(move |what| seen.lock().unwrap().push(what.to_owned())),
    );

    assert_eq!(run.updates.status().state, UpdateState::Unavailable);
    run.updates.check_now().expect("not an error");
    run.updates.check_scheduled(&ON).expect("not an error");
    assert_eq!(server.requests(), 0);
    assert_eq!(reported.lock().unwrap().len(), 1, "and the app is told why");
}

/// An address and no key would be a download nothing could ever verify, so
/// none is offered.
#[test]
fn an_app_with_an_update_address_and_no_public_key_is_unavailable_and_never_asks() {
    for key in [None, Some(""), Some("  ")] {
        let server = UpdateServer::start();
        server.answer(Answer::Newer {
            file_host: "127.0.0.1",
        });
        let reported = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let seen = reported.clone();
        let mut builder = Builder::new(NAMES, &["127.0.0.1"])
            .update_address(server.address())
            .automatic_checks(true)
            .clock(TestClock::at_nine())
            .this_copy(ThisCopy::ChecksOnly)
            .on_failure(move |what| seen.lock().unwrap().push(what.to_owned()));
        if let Some(key) = key {
            builder = builder.public_key(key);
        }
        let run = open(builder);

        assert_eq!(
            run.updates.status().state,
            UpdateState::Unavailable,
            "{key:?}"
        );
        run.updates.check_now().expect("not an error");
        run.updates.check_scheduled(&ON).expect("not an error");
        assert_eq!(server.requests(), 0, "{key:?}");
        assert_eq!(reported.lock().unwrap().len(), 1, "and the app is told why");
    }
}

#[test]
fn an_app_with_no_update_address_is_unavailable_and_still_launches() {
    let run = open(Builder::new(NAMES, &["127.0.0.1"]).this_copy(ThisCopy::ChecksOnly));

    assert_eq!(run.updates.status().state, UpdateState::Unavailable);
    run.updates.check_now().expect("not an error");
}

/// The update server names the file, so the file's address is held to the
/// same hosts. An installed copy is needed to get as far as a download: a
/// `.app`, an AppImage, or the folder an installer on Windows recorded.
#[test]
fn a_file_on_a_host_the_app_does_not_allow_is_not_downloaded() {
    let server = UpdateServer::start();
    server.answer(Answer::Newer {
        file_host: "localhost",
    });
    let clock = TestClock::at_nine();
    let folder = tempfile::tempdir().unwrap();
    let installed = if cfg!(windows) {
        let program = folder.path().join("notes.exe");
        std::fs::write(&program, b"the version that is installed").unwrap();
        program
    } else if cfg!(target_os = "macos") {
        let bundle = folder.path().join("Notes.app");
        std::fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
        bundle
    } else {
        let appimage = folder.path().join("Notes.AppImage");
        std::fs::write(&appimage, b"the version that is installed").unwrap();
        appimage
    };
    let copy = if cfg!(windows) {
        ThisCopy::InstalledBy(InstallerType::Nsis, folder.path().to_path_buf())
    } else {
        ThisCopy::Installed(installed.clone())
    };
    let run = open(builder(&server, &clock).this_copy(copy));

    run.updates.check_now().expect("the check works");
    assert_eq!(server.requests(), 1);
    let refused = run.updates.download(&mut |_, _| {}).unwrap_err();

    assert_eq!(
        refused.context.get("reason").map(String::as_str),
        Some("blocked")
    );
    assert_eq!(server.requests(), 1, "the file was never asked for");
    assert!(!run.updates.status().downloaded);
    if cfg!(target_os = "macos") {
        assert!(installed.join("Contents/MacOS").is_dir());
    } else {
        assert_eq!(
            std::fs::read(&installed).unwrap(),
            b"the version that is installed"
        );
    }
    let left: Vec<_> = std::fs::read_dir(folder.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(left.len(), 1, "nothing was touched: {left:?}");
}
