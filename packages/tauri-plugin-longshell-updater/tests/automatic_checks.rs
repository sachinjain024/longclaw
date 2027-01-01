//! When a check is made that nobody pressed for, counted by a local update
//! server that records every request. The request is Tauri's own updater's,
//! so what is counted is what would reach a real server.
//!
//! The window's part is played here as an app's window plays it: it asks for
//! a scheduled check when it opens, asks again when the plugin says the next
//! one is due, and stores the time of the last success.

mod support;

use support::{builder, open, Answer, Run, TestClock, UpdateServer, DAY, HOUR, NINE};
use tauri_plugin_longshell_updater::{Schedule, UpdateState};

/// What the app stores between runs: the person's choice, and when a check
/// last succeeded.
struct Stored {
    automatic: bool,
    last_success_at: Option<u64>,
}

impl Stored {
    fn new(automatic: bool) -> Self {
        Self {
            automatic,
            last_success_at: None,
        }
    }

    fn schedule(&self) -> Schedule {
        Schedule {
            automatic: self.automatic,
            last_success_at: self.last_success_at,
        }
    }

    /// What the window does when the app opens, and each time a check comes
    /// due: asks for a scheduled check, and stores a success.
    fn scheduled_check(&mut self, run: &Run) -> bool {
        let checked = run.updates.check_scheduled(&self.schedule());
        self.remember(run);
        checked.is_ok()
    }

    /// _Check now_.
    fn check_now(&mut self, run: &Run) -> bool {
        let checked = run.updates.check_now();
        self.remember(run);
        checked.is_ok()
    }

    fn remember(&mut self, run: &Run) {
        if let Some(at) = run.updates.status().last_success_at {
            self.last_success_at = Some(at);
        }
    }
}

/// The app opens having never checked, then a day passes on the test clock.
/// The window asks at both moments, whatever the settings are.
fn open_then_a_day(run: &Run, stored: &mut Stored, clock: &TestClock) {
    stored.scheduled_check(run);
    clock.advance(DAY);
    stored.scheduled_check(run);
}

#[test]
fn an_app_that_configures_nothing_makes_no_request_until_check_now() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock));
    let mut stored = Stored::new(true);

    assert!(!run.updates.status().automatic, "the choice is not shown");
    assert_eq!(run.updates.next_check_in(&stored.schedule()), None);
    open_then_a_day(&run, &mut stored, &clock);
    assert_eq!(server.requests(), 0);

    assert!(stored.check_now(&run));
    assert_eq!(server.requests(), 1);
}

#[test]
fn an_app_with_automatic_checks_off_refuses_a_scheduled_check_the_window_asks_for() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock).automatic_checks(false));
    // A window that claims the person has them on, and asks anyway.
    let mut stored = Stored::new(true);

    assert!(!run.updates.status().automatic, "the choice is not shown");
    open_then_a_day(&run, &mut stored, &clock);
    for _ in 0..3 {
        assert!(stored.scheduled_check(&run), "refused quietly");
    }
    assert_eq!(server.requests(), 0);

    assert!(stored.check_now(&run));
    assert_eq!(server.requests(), 1);
}

#[test]
fn a_person_with_automatic_checks_off_has_no_request_made_for_them() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock).automatic_checks(true));
    let mut stored = Stored::new(false);

    assert!(run.updates.status().automatic, "the choice is shown");
    assert_eq!(run.updates.next_check_in(&stored.schedule()), None);
    open_then_a_day(&run, &mut stored, &clock);
    assert_eq!(server.requests(), 0);

    assert!(stored.check_now(&run));
    assert_eq!(server.requests(), 1);
}

#[test]
fn with_both_on_there_is_one_request_on_opening_and_one_after_the_day() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock).automatic_checks(true));
    let mut stored = Stored::new(true);

    assert_eq!(run.updates.next_check_in(&stored.schedule()), Some(0));
    assert!(stored.scheduled_check(&run));
    assert_eq!(server.requests(), 1, "one on opening");
    assert_eq!(stored.last_success_at, Some(NINE));

    // The next one is due a day after it, to the millisecond, so it cannot
    // fall just short of a day and be skipped.
    assert_eq!(run.updates.next_check_in(&stored.schedule()), Some(DAY));
    clock.advance(DAY - 1);
    assert!(stored.scheduled_check(&run));
    assert_eq!(server.requests(), 1, "not yet");
    clock.advance(1);
    assert!(stored.scheduled_check(&run));
    assert_eq!(server.requests(), 2, "one after the day");

    // Check now is one more, whenever it is pressed.
    assert!(stored.check_now(&run));
    assert_eq!(server.requests(), 3);
}

#[test]
fn a_newer_version_is_found_by_the_real_request() {
    let server = UpdateServer::start();
    server.answer(Answer::Newer {
        file_host: "127.0.0.1",
    });
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock));

    let status = run.updates.check_now().expect("the check works");

    assert_eq!(status.state, UpdateState::Available);
    let release = status.available.expect("a version is on offer");
    assert_eq!(release.version, "99.0.0");
    assert_eq!(release.date.as_deref(), Some("2026-09-19"));
    assert_eq!(release.notes.as_deref(), Some("A fix."));
    assert!(!status.downloaded, "finding a version downloads nothing");
    assert_eq!(server.requests(), 1);
}

// With both on, five more cases.

#[test]
fn a_failed_check_is_not_tried_again_in_the_same_session_until_a_day_has_passed() {
    let server = UpdateServer::start();
    server.answer(Answer::Fails);
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock).automatic_checks(true));
    let mut stored = Stored::new(true);

    assert!(!stored.scheduled_check(&run), "the check failed");
    assert_eq!(server.requests(), 1);
    assert_eq!(run.updates.next_check_in(&stored.schedule()), Some(DAY));

    clock.advance(DAY - 1);
    for _ in 0..3 {
        assert!(
            stored.scheduled_check(&run),
            "nothing asked, nothing failed"
        );
    }
    assert_eq!(server.requests(), 1, "no second request before the day");
    assert_eq!(stored.last_success_at, None, "Last checked is unchanged");

    clock.advance(1);
    assert!(!stored.scheduled_check(&run));
    assert_eq!(server.requests(), 2, "exactly one when it has");
    assert_eq!(stored.last_success_at, None, "and still unchanged");

    server.answer(Answer::NothingNewer);
    assert!(stored.check_now(&run));
    assert_eq!(
        stored.last_success_at,
        Some(NINE + DAY),
        "until one succeeds"
    );
}

#[test]
fn a_failed_check_is_tried_again_on_a_relaunch_within_the_day() {
    let server = UpdateServer::start();
    server.answer(Answer::Fails);
    let clock = TestClock::at_nine();
    let mut stored = Stored::new(true);

    let first = open(builder(&server, &clock).automatic_checks(true));
    assert!(!stored.scheduled_check(&first));
    assert_eq!(server.requests(), 1);
    drop(first);

    clock.advance(HOUR);
    let second = open(builder(&server, &clock).automatic_checks(true));
    assert_eq!(second.updates.next_check_in(&stored.schedule()), Some(0));
    stored.scheduled_check(&second);
    assert_eq!(server.requests(), 2, "one request on the relaunch");
}

#[test]
fn a_successful_check_is_not_made_again_on_a_relaunch_within_the_day() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let mut stored = Stored::new(true);

    let first = open(builder(&server, &clock).automatic_checks(true));
    assert!(stored.scheduled_check(&first));
    assert_eq!(server.requests(), 1);
    drop(first);

    clock.advance(HOUR);
    let second = open(builder(&server, &clock).automatic_checks(true));
    assert!(stored.scheduled_check(&second));
    assert_eq!(server.requests(), 1, "no request on the relaunch");
    assert_eq!(
        stored.last_success_at,
        Some(NINE),
        "Last checked still shows the successful one"
    );
    assert_eq!(
        second.updates.next_check_in(&stored.schedule()),
        Some(DAY - HOUR)
    );
}

#[test]
fn a_failed_check_now_does_not_move_last_checked_or_the_next_check() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let mut stored = Stored::new(true);

    // A successful check at 09:00.
    let first = open(builder(&server, &clock).automatic_checks(true));
    assert!(stored.scheduled_check(&first));
    assert_eq!(server.requests(), 1);

    // A failed Check now at 10:00.
    clock.set(NINE + HOUR);
    server.answer(Answer::Fails);
    assert!(!stored.check_now(&first));
    assert_eq!(server.requests(), 2);
    drop(first);

    // A relaunch at 10:05: no request on opening, and Last checked still
    // shows 09:00.
    clock.set(NINE + HOUR + 5 * 60 * 1000);
    let second = open(builder(&server, &clock).automatic_checks(true));
    assert!(stored.scheduled_check(&second));
    assert_eq!(server.requests(), 2, "no request on opening");
    assert_eq!(stored.last_success_at, Some(NINE));

    // One request at 09:00 the next day, and none a moment before.
    assert_eq!(
        second.updates.next_check_in(&stored.schedule()),
        Some(DAY - HOUR - 5 * 60 * 1000)
    );
    clock.set(NINE + DAY - 1);
    stored.scheduled_check(&second);
    assert_eq!(server.requests(), 2);
    clock.set(NINE + DAY);
    stored.scheduled_check(&second);
    assert_eq!(server.requests(), 3, "one at 09:00 the next day");
}

#[test]
fn turning_automatic_checks_on_again_after_the_due_time_checks_then() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock).automatic_checks(true));
    let mut stored = Stored::new(true);
    assert!(stored.scheduled_check(&run));
    assert_eq!(server.requests(), 1);

    // The person turns them off, and the due time passes.
    stored.automatic = false;
    assert_eq!(run.updates.next_check_in(&stored.schedule()), None);
    clock.advance(DAY + HOUR);
    assert!(stored.scheduled_check(&run));
    assert_eq!(server.requests(), 1, "no request while off");

    // Turned on again: the check is already overdue, so it runs now.
    stored.automatic = true;
    assert_eq!(run.updates.next_check_in(&stored.schedule()), Some(0));
    assert!(stored.scheduled_check(&run));
    assert_eq!(server.requests(), 2, "one when turned on");
}

#[test]
fn two_scheduled_checks_asked_for_at_once_are_one_request() {
    let server = UpdateServer::start();
    let clock = TestClock::at_nine();
    let run = open(builder(&server, &clock).automatic_checks(true));
    let schedule = Stored::new(true).schedule();

    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| run.updates.check_scheduled(&schedule).expect("a check"));
        }
    });

    assert_eq!(server.requests(), 1);
}
