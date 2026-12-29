//! App write → disk → reload, and the refusals that protect a file the app
//! should not touch.

mod common;

use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::sync::Arc;
use std::time::{Duration, Instant};

use common::{
    assert_minted, copy_representative_project, project_reference, start_engine, ticket_path,
};
use longclaw_desktop_lib::core::storage::{self, NewTicket};
use longclaw_desktop_lib::core::ticket::{
    ChecklistToggle, NewChecklistItem, Priority, Status, TicketEdit, TicketProperties,
};
use longclaw_desktop_lib::core::{
    ErrorCode, ProjectEvent, RebuildReason, StreamEnvelope, TicketRow,
};

fn indexed<'a>(tickets: &'a [TicketRow], key: &str) -> &'a longclaw_desktop_lib::core::IndexedRow {
    match tickets
        .iter()
        .find(|row| row.key() == key)
        .unwrap_or_else(|| panic!("{key} should be in the index"))
    {
        TicketRow::Indexed(row) => row,
        TicketRow::Degraded(row) => panic!("{key} should be readable: {}", row.diagnostic.message),
    }
}

fn degraded<'a>(
    tickets: &'a [TicketRow],
    key: &str,
) -> &'a longclaw_desktop_lib::core::DegradedRow {
    match tickets
        .iter()
        .find(|row| row.key() == key)
        .unwrap_or_else(|| panic!("{key} should still be listed"))
    {
        TicketRow::Degraded(row) => row,
        TicketRow::Indexed(row) => panic!("{key} should be degraded, got {}", row.title),
    }
}

/// Puts a folder that is a perfectly good ticket of another project inside this
/// one, the way copying a directory between projects or renaming a project does.
/// Its directory name and its frontmatter key agree with each other, so nothing
/// about the file itself is wrong.
fn plant_foreign_ticket(root: &Path, key: &str) -> std::path::PathBuf {
    let source = fs::read_to_string(ticket_path(root, "LC-1")).expect("a ticket to copy");
    let raw: String = source
        .lines()
        .map(|line| {
            if line.starts_with("key:") {
                format!("key: {key}")
            } else {
                line.to_owned()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
        + "\n";
    let path = ticket_path(root, key);
    fs::create_dir_all(path.parent().expect("a ticket directory")).expect("the foreign directory");
    fs::write(&path, raw).expect("the foreign ticket");
    path
}

#[test]
fn an_app_write_reaches_disk_and_survives_a_restart() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let before = indexed(&engine.snapshot().tickets, "LC-1").clone();

    let result = engine
        .edit_ticket(
            "LC-1",
            &TicketEdit {
                status: Some(Status::InReview),
                checklist: vec![ChecklistToggle {
                    item_id: "ck_8e31".to_owned(),
                    checked: true,
                }],
                comment: Some("Handing this over for review.".to_owned()),
                ..TicketEdit::default()
            },
            &before.content_hash,
        )
        .expect("the write should be accepted");
    assert_eq!(result.changes.len(), 2);

    // The file on disk is what the write claimed.
    let raw = fs::read_to_string(ticket_path(&root, "LC-1")).expect("ticket.md");
    assert!(raw.contains("status: in_review\n"));
    assert!(raw
        .contains("- [x] Render the ticket in the desktop shell <!-- longclaw:item=ck_8e31 -->\n"));
    assert_eq!(raw.matches("## Activity").count(), 1);
    // One write appended one event, carrying the note with the change it explains.
    assert_eq!(raw.matches("kind: create").count(), 1);
    assert_eq!(raw.matches("kind: update").count(), 2);
    assert_eq!(raw.matches("kind: comment").count(), 0);
    assert!(raw.contains("### You updated this ticket\n\nHanding this over for review.\n"));

    // A second engine reading the same folder sees the same row.
    let after = indexed(&engine.snapshot().tickets, "LC-1").clone();
    let (restarted, _events) = start_engine(&root);
    let reloaded = indexed(&restarted.snapshot().tickets, "LC-1").clone();
    assert_eq!(reloaded, after);
    assert_eq!(reloaded.status, Status::InReview);
    assert_eq!(reloaded.checked_count, 2);
    let newest = reloaded.last_activity.expect("an appended event");
    assert_eq!(newest.kind, "update");
    assert_eq!(newest.actor.id.as_deref(), Some("local"));
}

/// The app's own create and edit refuse a disabled property and an undefined
/// value, the way the CLI's flags do (LC-227).
///
/// `TicketDocument::apply_as` holds a value to the format's own rule and
/// deliberately no further — it is handed a file, not a project — so until the
/// engine asked, the app could write a `type` no project defined, and an
/// undefined slug renders as its own text with no name and no colour. Every
/// refusal here lands before any bytes are placed: the file on disk is checked
/// afterwards and is the one that was there before.
#[test]
fn the_app_refuses_a_property_the_project_does_not_configure() {
    let (_temp, root) = copy_representative_project();
    // Types on with one value; the other three left off, which is what every
    // project file written before this build reads as.
    let project_file = root.join(".longclaw/longclaw.yaml");
    let mut configured = fs::read_to_string(&project_file).expect("the fixture project file");
    configured.push_str(concat!(
        "properties:\n",
        "  type:\n",
        "    enabled: true\n",
        "    values:\n",
        "      bug:\n",
        "        name: Bug\n",
        "        color: red\n",
    ));
    fs::write(&project_file, &configured).expect("the configured project file");

    let (engine, _events) = start_engine(&root);
    let before = indexed(&engine.snapshot().tickets, "LC-1").clone();
    let untouched = fs::read_to_string(ticket_path(&root, "LC-1")).expect("ticket.md");

    for (edit, expected) in [
        (
            // Enabled, and a slug this project never defined.
            TicketEdit {
                ticket_type: Some(Some("epic".to_owned())),
                ..TicketEdit::default()
            },
            "is not defined in this project",
        ),
        (
            // Off, so the app has no business writing it.
            TicketEdit {
                due: Some(Some("2026-09-28".to_owned())),
                ..TicketEdit::default()
            },
            "has not enabled the due property",
        ),
        (
            // And off is off for a clear as much as for a set: the value is
            // being hidden, not deleted, and the ticket still holds it.
            TicketEdit {
                estimate: Some(None),
                ..TicketEdit::default()
            },
            "has not enabled the estimate property",
        ),
    ] {
        let refused = engine
            .edit_ticket("LC-1", &edit, &before.content_hash)
            .expect_err("this project does not configure that property");
        assert_eq!(refused.code, ErrorCode::ParseFailed);
        assert!(refused.message.contains(expected), "{}", refused.message);
    }

    // The value the project does define is written, so the refusals above are
    // about the project's configuration and not about properties at all.
    engine
        .edit_ticket(
            "LC-1",
            &TicketEdit {
                ticket_type: Some(Some("bug".to_owned())),
                ..TicketEdit::default()
            },
            &before.content_hash,
        )
        .expect("bug is a type this project defines");
    assert!(fs::read_to_string(ticket_path(&root, "LC-1"))
        .expect("ticket.md")
        .contains("type: bug\n"));

    // A create is held to the same vocabulary, and refused before it claims a
    // directory: the next key is still free.
    let refused = engine
        .create_ticket(&NewTicket {
            title: "A ticket the project cannot describe".to_owned(),
            properties: TicketProperties {
                start: Some("2026-09-14".to_owned()),
                ..TicketProperties::default()
            },
            ..NewTicket::default()
        })
        .expect_err("this project has no start dates");
    assert!(
        refused
            .message
            .contains("has not enabled the start property"),
        "{}",
        refused.message
    );
    assert!(!ticket_path(&root, "LC-7").exists());

    // Four writes were asked for and one was accepted, so the history records
    // one. A refusal that had reached `apply_as` would have appended an event
    // for a change no file kept.
    let after = fs::read_to_string(ticket_path(&root, "LC-1")).expect("ticket.md");
    assert_eq!(
        after.matches("kind: update").count(),
        untouched.matches("kind: update").count() + 1
    );
}

#[test]
fn rebuilding_the_index_reproduces_the_same_visible_state() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let first = engine.snapshot();
    assert_eq!(first.tickets.len(), 6);
    assert_eq!(
        first.tickets.iter().filter(|row| row.is_degraded()).count(),
        2
    );

    let rebuilt = engine
        .rebuild(RebuildReason::Manual, false)
        .expect("the index should rebuild");
    assert_eq!(rebuilt.tickets, first.tickets);
    assert!(rebuilt.generation > first.generation);
    assert_eq!(rebuilt.project, first.project);
}

#[test]
fn a_degraded_ticket_stays_visible_and_is_never_rewritten() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);

    for (key, expects_read_only, fragment) in [
        ("LC-98", false, "status"),
        ("LC-99", true, "longclaw.ticket/v99"),
    ] {
        let path = ticket_path(&root, key);
        let original = fs::read(&path).expect("the broken fixture should be readable");
        let row = engine
            .snapshot()
            .tickets
            .into_iter()
            .find(|row| row.key() == key)
            .unwrap_or_else(|| panic!("{key} should still be listed"));
        let TicketRow::Degraded(row) = row else {
            panic!("{key} should be degraded");
        };
        assert_eq!(row.read_only, expects_read_only);
        assert!(row.diagnostic.message.contains(fragment));
        assert_eq!(row.byte_length, original.len());
        // This index has never seen either file parse, so it has no seat to lend
        // one: a file that has only ever been unreadable belongs to the
        // `Unreadable` group, which is the fallback D-50 names (LC-133).
        assert_eq!(row.last_known_status, None);

        // The raw file is available for the raw-file view, byte for byte.
        let detail = engine.detail(key).expect("a degraded ticket still reads");
        assert!(detail.ticket.is_none());
        assert_eq!(detail.raw.as_bytes(), original.as_slice());
        assert!(detail.diagnostic.is_some());

        // A write is refused rather than attempted.
        let error = engine
            .edit_ticket(
                key,
                &TicketEdit {
                    status: Some(Status::Done),
                    ..TicketEdit::default()
                },
                &row.content_hash,
            )
            .expect_err("an unreadable ticket must not be rewritten");
        assert_eq!(
            error.code,
            if expects_read_only {
                ErrorCode::UnsupportedVersion
            } else {
                ErrorCode::ParseFailed
            }
        );
        assert_eq!(fs::read(&path).expect("still there"), original);
    }
}

/// A directory this engine has never seen parse, holding a file that opens no
/// frontmatter block at all: the shape LC-168 was filed for, on the cold path. The
/// live one — the same file broken under a running app, which is how it was found
/// — is `a_ticket_whose_frontmatter_is_taken_away_entirely_degrades_in_place_too`
/// in the watcher suite, and it is the seat that separates them.
#[test]
fn a_ticket_file_with_no_frontmatter_reaches_the_snapshot_as_a_degraded_row() {
    let (_temp, root) = copy_representative_project();
    let path = ticket_path(&root, "LC-97");
    fs::create_dir_all(path.parent().expect("a ticket directory")).expect("the directory");
    let raw = "Somebody's notes, in a directory that expected a ticket.\n";
    fs::write(&path, raw).expect("the planted file");

    let (engine, _events) = start_engine(&root);
    let snapshot = engine.snapshot();
    assert_eq!(snapshot.tickets.len(), 7);

    let row = degraded(&snapshot.tickets, "LC-97");
    assert_eq!(row.relative_path, ".longclaw/tickets/LC-97/ticket.md");
    assert_eq!(row.byte_length, raw.len());
    assert!(!row.read_only);
    assert!(row.diagnostic.message.contains("frontmatter delimiter"));
    // A line for the raw-file view to point at (D-52).
    assert_eq!(row.diagnostic.line, Some(1));
    // No seat to borrow — this engine never saw the directory parse — so the
    // surfaces group it under `Unreadable`, which is the fallback (D-50, LC-133).
    assert_eq!(row.last_known_status, None);

    // The raw file is available for the raw-file view, byte for byte.
    let detail = engine
        .detail("LC-97")
        .expect("a degraded ticket still reads");
    assert!(detail.ticket.is_none());
    assert!(detail.diagnostic.is_some());
    assert_eq!(detail.raw, raw);

    // A write is refused rather than attempted: never rewrite what could not be
    // parsed safely (`docs/agents/issue-tracker.md`).
    let error = engine
        .edit_ticket(
            "LC-97",
            &TicketEdit {
                status: Some(Status::Done),
                ..TicketEdit::default()
            },
            &row.content_hash,
        )
        .expect_err("an unreadable ticket must not be rewritten");
    assert_eq!(error.code, ErrorCode::ParseFailed);

    // A rebuild reaches the same visible state, and the bytes are never repaired.
    let rebuilt = engine
        .rebuild(RebuildReason::Manual, false)
        .expect("the index should rebuild");
    assert_eq!(rebuilt.tickets, snapshot.tickets);
    assert_eq!(fs::read_to_string(&path).expect("still there"), raw);
}

#[test]
fn a_ticket_directory_from_another_project_is_shown_and_never_claimed() {
    let (_temp, root) = copy_representative_project();
    let foreign = plant_foreign_ticket(&root, "ZZ-1");
    let original = fs::read(&foreign).expect("the planted ticket");

    let (engine, _events) = start_engine(&root);
    let snapshot = engine.snapshot();
    assert_eq!(snapshot.project.key, "LC");
    assert_eq!(snapshot.tickets.len(), 7);

    // The row stays visible, and its diagnostic names the key that is there and the
    // key this project uses, so a human can tell which folder is in the wrong place.
    let row = degraded(&snapshot.tickets, "ZZ-1");
    assert!(!row.read_only);
    assert!(row.diagnostic.message.contains("ZZ"));
    assert!(row.diagnostic.message.contains("LC"));
    assert_eq!(row.byte_length, original.len());

    // One foreign folder does not take the board down.
    for key in ["LC-1", "LC-2", "LC-3", "LC-4"] {
        indexed(&snapshot.tickets, key);
    }

    // The raw file is available for the raw-file view, byte for byte.
    let detail = engine
        .detail("ZZ-1")
        .expect("a degraded ticket still reads");
    assert!(detail.ticket.is_none());
    assert_eq!(detail.raw.as_bytes(), original.as_slice());

    // A write is refused before it is attempted, rather than rewriting the ticket
    // into this project's key.
    let error = engine
        .edit_ticket(
            "ZZ-1",
            &TicketEdit {
                status: Some(Status::Done),
                ..TicketEdit::default()
            },
            &row.content_hash,
        )
        .expect_err("a ticket of another project must not be rewritten");
    assert_eq!(error.code, ErrorCode::ParseFailed);
    assert!(error.message.contains("another project"));
    assert_eq!(fs::read(&foreign).expect("still there"), original);

    // A rebuild reaches the same visible state, degraded row included, and still
    // leaves the bytes alone.
    let first = engine
        .rebuild(RebuildReason::Manual, false)
        .expect("the index should rebuild");
    let second = engine
        .rebuild(RebuildReason::Manual, false)
        .expect("the index should rebuild again");
    assert_eq!(second.tickets, first.tickets);
    assert_eq!(
        second
            .tickets
            .iter()
            .filter(|row| row.is_degraded())
            .count(),
        3
    );
    assert_eq!(
        degraded(&second.tickets, "ZZ-1").content_hash,
        row.content_hash
    );
    assert_eq!(fs::read(&foreign).expect("still there"), original);

    // Read as its own project's ticket the same bytes are perfectly readable. The
    // file is not broken; it is somewhere it does not belong.
    let ticket = longclaw_desktop_lib::core::storage::read_ticket_file(&foreign, "ZZ")
        .expect("the file reads");
    assert!(ticket.parsed.is_ok());
}

#[test]
fn a_foreign_prefix_directory_does_not_consume_this_project_s_next_key() {
    let (_temp, root) = copy_representative_project();
    plant_foreign_ticket(&root, "ZZ-98");
    let (engine, _events) = start_engine(&root);

    // The representative project's highest own key is LC-99, and ZZ-98 is not part
    // of that sequence however high its number is.
    let created = engine
        .create_ticket(&NewTicket {
            title: "The next key follows this project's own sequence".to_owned(),
            ..NewTicket::default()
        })
        .expect("a ticket should be created");
    assert_minted(created.ticket.key(), 100);
    assert!(ticket_path(&root, "ZZ-98").is_file());
}

#[test]
fn a_stale_write_is_a_conflict_that_names_who_changed_the_file() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let stale_hash = indexed(&engine.snapshot().tickets, "LC-2")
        .content_hash
        .clone();

    // Someone else saves first.
    let path = ticket_path(&root, "LC-2");
    let external = common::replace_title(
        &fs::read_to_string(&path).expect("ticket.md"),
        "An external edit landed first",
    );
    common::editor_atomic_replace(&path, &external, 1);
    let before = fs::read(&path).expect("the external version");

    let error = engine
        .edit_ticket(
            "LC-2",
            &TicketEdit {
                title: Some("A stale local edit".to_owned()),
                ..TicketEdit::default()
            },
            &stale_hash,
        )
        .expect_err("a stale write must not overwrite a newer file");
    assert_eq!(error.code, ErrorCode::Conflict);
    assert!(error.recoverable);
    assert_eq!(error.context["expectedHash"], stale_hash);
    assert_ne!(error.context["actualHash"], stale_hash);
    assert_eq!(error.context["conflictingActorType"], "agent");
    assert_eq!(error.context["conflictingActorName"], "Fixture Agent");
    assert_eq!(fs::read(&path).expect("untouched"), before);
}

/// The race the pre-write hash check cannot see.
///
/// Validation reads the file and approves the edit; the replacement happens some
/// microseconds later. A write that lands in between is displaced by a plain
/// `fs::rename` with nothing left to report, and the app's own self-write receipt
/// then swallows the watcher event, so the save looks clean.
///
/// The interleaving is driven, not waited for: `before_swap` runs after the
/// temporary file is durable and immediately before the replacement, so the
/// external write provably lands inside the window. A version of this test that
/// could pass by scheduling accident would be no evidence at all.
#[test]
fn an_external_write_inside_the_save_window_is_a_conflict_and_survives_it() {
    let _serial = common::serially();
    let (_temp, root) = copy_representative_project();
    let (engine, events) = start_engine(&root);
    let validated_hash = indexed(&engine.snapshot().tickets, "LC-2")
        .content_hash
        .clone();

    let path = ticket_path(&root, "LC-2");
    let external = common::replace_title(
        &fs::read_to_string(&path).expect("ticket.md"),
        "An external edit landed inside the window",
    );

    let interleaved = external.clone();
    storage::install_replace_seams(storage::ReplaceSeams {
        before_swap: Some(Arc::new(move |target: &Path| {
            common::editor_atomic_replace(target, &interleaved, 1);
        })),
        ..storage::ReplaceSeams::default()
    });
    let outcome = engine.edit_ticket(
        "LC-2",
        &TicketEdit {
            title: Some("A local edit built on the version validation saw".to_owned()),
            ..TicketEdit::default()
        },
        &validated_hash,
    );
    storage::clear_replace_seams();

    let error = outcome.expect_err("a write that displaced someone else's bytes is not a success");
    assert_eq!(error.code, ErrorCode::Conflict);
    assert!(error.recoverable);
    assert_eq!(error.context["expectedHash"], validated_hash);
    assert_ne!(error.context["actualHash"], validated_hash);
    assert_eq!(error.context["conflictingActorType"], "agent");
    assert_eq!(error.context["conflictingActorName"], "Fixture Agent");

    // The external write is still there. This is the assertion the whole plan is
    // for: before the fix, these bytes were gone and nothing said so.
    assert_eq!(
        fs::read_to_string(&path).expect("the external version"),
        external,
    );
    assert!(
        !fs::read_to_string(&path)
            .expect("ticket.md")
            .contains("built on the version validation saw"),
        "the refused local edit must not be on disk",
    );
    assert_eq!(
        leftover_temporaries(&path),
        Vec::<String>::new(),
        "a refused write leaves no debris in the user's repository",
    );

    // And the UI is not left believing the save was clean: the receipt for the
    // app's own bytes must not swallow the event carrying the external change.
    let changed = expect_ticket_changed(&events, "LC-2");
    assert_eq!(changed.title, "An external edit landed inside the window");
}

/// Two saves inside one: an agent's lands in the window, and a second lands while
/// the first is being put back. Neither is LongClaw's to delete. The second, the
/// newer, stays the ticket, the first is kept beside it, and the conflict the
/// banner shows names the file, because a file nobody is told about is a file
/// nobody finds.
///
/// The first save is read from the path the message names, not from where this
/// test expects it to be.
#[test]
fn a_second_save_inside_the_window_keeps_both_and_the_conflict_names_the_first() {
    let _serial = common::serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let validated_hash = indexed(&engine.snapshot().tickets, "LC-2")
        .content_hash
        .clone();
    let path = ticket_path(&root, "LC-2");
    let read = fs::read_to_string(&path).expect("ticket.md");
    let first = common::replace_title(&read, "The first save, inside the window");
    let second = common::replace_title(&read, "The second save, while the first was put back");

    let (landing_first, landing_second) = (first.clone(), second.clone());
    storage::install_replace_seams(storage::ReplaceSeams {
        before_swap: Some(Arc::new(move |target: &Path| {
            common::editor_atomic_replace(target, &landing_first, 1);
        })),
        before_put_back: Some(Arc::new(move |which, target: &Path| {
            if which == storage::PutBack::First {
                common::editor_atomic_replace(target, &landing_second, 2);
            }
        })),
        ..storage::ReplaceSeams::default()
    });
    let outcome = engine.edit_ticket(
        "LC-2",
        &TicketEdit {
            title: Some("A local edit that lost to two others".to_owned()),
            ..TicketEdit::default()
        },
        &validated_hash,
    );
    storage::clear_replace_seams();

    let error = outcome.expect_err("a save that displaced two others is not a success");
    assert_eq!(error.code, ErrorCode::Conflict);
    assert!(error.recoverable);
    assert_eq!(error.context["ticketKey"], "LC-2");
    assert_eq!(error.context["expectedHash"], validated_hash);
    // The ticket is the second save, and the conflict is read from it.
    assert_eq!(fs::read_to_string(&path).expect("the ticket"), second);
    assert_eq!(
        error.context["actualHash"],
        storage::content_hash(second.as_bytes())
    );
    assert_eq!(error.context["conflictingActorName"], "Fixture Agent");

    // The sentence the banner shows, and the path it names.
    let (fact, named) = error
        .message
        .split_once(" Another change that landed while you were saving was kept at ")
        .unwrap_or_else(|| panic!("the message names no recovered file: {}", error.message));
    assert_eq!(
        fact,
        "LC-2 changed on disk. Your version was not written over it."
    );
    let named = Path::new(named.strip_suffix('.').expect("a sentence"));
    assert_eq!(
        fs::read_to_string(named).expect("the file the message names"),
        first,
        "the recovered file holds the first save",
    );
    assert_eq!(error.context["recoveredPath"], named.display().to_string());
    assert_eq!(
        error.context["recoveredHash"],
        storage::content_hash(first.as_bytes())
    );

    // It is beside the ticket, it is the only thing left there, and nothing of
    // the refused local edit is anywhere.
    // (The engine works from the project's real path, and the temporary folder
    // is reached through a link.)
    assert_eq!(
        named.parent().map(|folder| folder.canonicalize().unwrap()),
        path.parent().map(|folder| folder.canonicalize().unwrap()),
    );
    let name = named.file_name().unwrap().to_str().unwrap().to_owned();
    assert!(
        name.starts_with(".ticket.md.longclaw-recovered-") && name.ends_with(".bak"),
        "{name}"
    );
    assert_eq!(leftover_temporaries(&path), [name]);
    for kept in [&path, named] {
        assert!(!fs::read_to_string(kept)
            .expect("a kept file")
            .contains("lost to two others"));
    }
}

/// Two files kept, which only a replace made of two steps can leave: a third
/// save lands after one file has come off the ticket's path and before the
/// next has gone on. Windows's replace has that moment and macOS's has not, so
/// the package's hook makes this one two steps. The message names both files,
/// because a file nobody is told about is a file nobody finds.
#[test]
fn a_third_save_between_the_two_steps_keeps_two_files_and_the_conflict_names_both() {
    let _serial = common::serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let validated_hash = indexed(&engine.snapshot().tickets, "LC-2")
        .content_hash
        .clone();
    let path = ticket_path(&root, "LC-2");
    let read = fs::read_to_string(&path).expect("ticket.md");
    let first = common::replace_title(&read, "The first save, inside the window");
    let second = common::replace_title(&read, "The second save, while the first was put back");
    let third = common::replace_title(&read, "The third save, between the two steps");

    let (landing_first, landing_second, landing_third) =
        (first.clone(), second.clone(), third.clone());
    storage::install_replace_seams(storage::ReplaceSeams {
        before_swap: Some(Arc::new(move |target: &Path| {
            common::editor_atomic_replace(target, &landing_first, 1);
        })),
        before_put_back: Some(Arc::new(move |which, target: &Path| {
            if which == storage::PutBack::First {
                common::editor_atomic_replace(target, &landing_second, 2);
            }
        })),
        inside_exchange: Some(Arc::new(move |which, target: &Path| {
            if which == storage::WhichExchange::PutBack(storage::PutBack::First) {
                common::editor_atomic_replace(target, &landing_third, 3);
            }
        })),
        ..storage::ReplaceSeams::default()
    });
    let outcome = engine.edit_ticket(
        "LC-2",
        &TicketEdit {
            title: Some("A local edit that lost to three others".to_owned()),
            ..TicketEdit::default()
        },
        &validated_hash,
    );
    storage::clear_replace_seams();

    let error = outcome.expect_err("a save that displaced others is not a success");
    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(error.context["ticketKey"], "LC-2");
    // The ticket is the third save, the newest, and the conflict is read from it.
    assert_eq!(fs::read_to_string(&path).expect("the ticket"), third);
    assert_eq!(
        error.context["actualHash"],
        storage::content_hash(third.as_bytes())
    );

    // The sentence the banner shows, and the two paths it names.
    let (fact, named) = error
        .message
        .split_once(" Two other changes that landed while you were saving were kept at ")
        .unwrap_or_else(|| panic!("the message names no recovered files: {}", error.message));
    assert_eq!(
        fact,
        "LC-2 changed on disk. Your version was not written over it."
    );
    let (newer, older) = named
        .strip_suffix('.')
        .expect("a sentence")
        .split_once(" and ")
        .expect("two paths");
    let (newer, older) = (Path::new(newer), Path::new(older));
    assert_eq!(
        fs::read_to_string(newer).expect("the first file the message names"),
        second,
        "the file that came off the path last holds the second save",
    );
    assert_eq!(
        fs::read_to_string(older).expect("the second file the message names"),
        first,
        "the file that was going back holds the first save",
    );
    assert_eq!(error.context["recoveredPath"], newer.display().to_string());
    assert_eq!(
        error.context["recoveredHash"],
        storage::content_hash(second.as_bytes())
    );
    assert_eq!(
        error.context["alsoRecoveredPath"],
        older.display().to_string()
    );
    assert_eq!(
        error.context["alsoRecoveredHash"],
        storage::content_hash(first.as_bytes())
    );

    // Both are beside the ticket, they are all that is left there, and nothing
    // of the refused local edit is anywhere.
    let mut names: Vec<String> = [newer, older]
        .iter()
        .map(|kept| kept.file_name().unwrap().to_str().unwrap().to_owned())
        .collect();
    names.sort();
    for name in &names {
        assert!(
            name.starts_with(".ticket.md.longclaw-recovered-") && name.ends_with(".bak"),
            "{name}"
        );
    }
    assert_eq!(leftover_temporaries(&path), names);
    for kept in [path.as_path(), newer, older] {
        assert!(!fs::read_to_string(kept)
            .expect("a kept file")
            .contains("lost to three others"));
    }
}

/// What a save that failed part way tells the person, for the three ways the
/// package reports one that LongClaw has to turn into its own words. Each lands
/// an agent's save inside the window and then makes putting a file back fail.
/// In every one the file the error names holds the save that is not at the
/// ticket's path, read here from where the error says it is.
mod a_save_that_could_not_put_a_file_back {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;

    struct Refused {
        _temp: tempfile::TempDir,
        path: PathBuf,
        first: String,
        second: String,
        error: longclaw_desktop_lib::core::AppError,
    }

    /// Saves LC-2 while `first` lands inside the window and `before_put_back`
    /// does the rest. Permissions are given back before anything is asserted.
    fn save_with(
        before_put_back: impl Fn(storage::PutBack, &Path, &str) + Send + Sync + 'static,
    ) -> Refused {
        let (temp, root) = copy_representative_project();
        let (engine, _events) = start_engine(&root);
        let validated_hash = indexed(&engine.snapshot().tickets, "LC-2")
            .content_hash
            .clone();
        let path = ticket_path(&root, "LC-2");
        let read = fs::read_to_string(&path).expect("ticket.md");
        let first = common::replace_title(&read, "The first save, inside the window");
        let second = common::replace_title(&read, "The second save, while the first was put back");

        let (landing_first, landing_second) = (first.clone(), second.clone());
        storage::install_replace_seams(storage::ReplaceSeams {
            before_swap: Some(Arc::new(move |target: &Path| {
                common::editor_atomic_replace(target, &landing_first, 1);
            })),
            before_put_back: Some(Arc::new(move |which, target: &Path| {
                before_put_back(which, target, &landing_second);
            })),
            ..storage::ReplaceSeams::default()
        });
        let outcome = engine.edit_ticket(
            "LC-2",
            &TicketEdit {
                title: Some("A local edit that could not be saved".to_owned()),
                ..TicketEdit::default()
            },
            &validated_hash,
        );
        storage::clear_replace_seams();
        let folder = path.parent().expect("a ticket lives in a directory");
        fs::set_permissions(folder, fs::Permissions::from_mode(0o755)).expect("the folder");
        if path.exists() {
            fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).expect("the ticket");
        }

        Refused {
            _temp: temp,
            path,
            first,
            second,
            error: outcome.expect_err("a save that could not put a file back is not a success"),
        }
    }

    /// The package's row 6 with the ticket gone: a conflict, in the words
    /// LongClaw has for a removed ticket, and the sentence that names the file.
    #[test]
    fn a_ticket_removed_before_the_second_save_went_back_names_the_kept_save() {
        let _serial = common::serially();
        let refused = save_with(|which, target, second| match which {
            storage::PutBack::First => common::editor_atomic_replace(target, second, 2),
            storage::PutBack::Second => fs::remove_file(target).expect("the ticket"),
        });
        let error = &refused.error;

        assert_eq!(error.code, ErrorCode::Conflict);
        assert!(!refused.path.exists());
        let (fact, named) = error
            .message
            .split_once(" Another change that landed while you were saving was kept at ")
            .unwrap_or_else(|| panic!("the message names no recovered file: {}", error.message));
        assert_eq!(
            fact,
            "This ticket's file was removed while you were saving. Your version was not \
             written over whatever replaced it."
        );
        let named = Path::new(named.strip_suffix('.').expect("a sentence"));
        assert_eq!(
            fs::read_to_string(named).expect("the file the message names"),
            refused.second
        );
        assert_eq!(error.context["recoveredPath"], named.display().to_string());
        assert_eq!(error.context["ticketKey"], "LC-2");
    }

    /// The package's row 6 with a ticket nobody can read: LongClaw cannot say
    /// who changed it, so the failure is the read's own. It still carries where
    /// the second save was kept, which is what the failure's sentence reads.
    #[test]
    fn a_ticket_that_cannot_be_read_afterwards_still_says_where_the_save_was_kept() {
        let _serial = common::serially();
        let refused = save_with(|which, target, second| match which {
            storage::PutBack::First => common::editor_atomic_replace(target, second, 2),
            storage::PutBack::Second => {
                fs::set_permissions(target, fs::Permissions::from_mode(0o000)).expect("the ticket");
                let folder = target.parent().expect("a ticket lives in a directory");
                fs::set_permissions(folder, fs::Permissions::from_mode(0o555)).expect("the folder");
            }
        });
        let error = &refused.error;

        // The code the read gave, for a file nobody may read. Not a conflict.
        assert_eq!(error.code, ErrorCode::PermissionDenied, "{}", error.message);
        assert!(
            !error.message.contains("was kept at"),
            "the failure's own sentence names the file, so the message must not: {}",
            error.message
        );
        // The first save went back at the path before the folder was locked.
        assert_eq!(fs::read_to_string(&refused.path).unwrap(), refused.first);
        let kept = Path::new(&error.context["recoveredPath"]);
        assert_eq!(fs::read_to_string(kept).unwrap(), refused.second);
        assert_eq!(
            error.context["recoveredHash"],
            storage::content_hash(refused.second.as_bytes())
        );
    }

    /// The package's row 5, the `missing` case: not a conflict, and everything
    /// the package said about the file it kept reaches the webview.
    #[test]
    fn a_ticket_removed_before_the_first_save_went_back_keeps_what_the_package_said() {
        let _serial = common::serially();
        let refused = save_with(|_, target, _| fs::remove_file(target).expect("the ticket"));
        let error = &refused.error;

        assert_eq!(error.code, ErrorCode::Io);
        assert!(error.recoverable);
        assert_eq!(error.context["pathHolds"], "missing");
        assert_eq!(error.context["ticketKey"], "LC-2");
        assert!(!refused.path.exists());
        let kept = Path::new(&error.context["recoveredPath"]);
        assert_eq!(fs::read_to_string(kept).unwrap(), refused.first);
        assert_eq!(
            error.context["recoveredHash"],
            storage::content_hash(refused.first.as_bytes())
        );
    }
}

/// LC-283u. macOS's FAT32 driver accepts the exchange and renames instead, so a
/// save there used to write the new bytes, report a failure, and lose the
/// conflict check. The volume is asked first now, on a real FAT32 disk image:
/// the save is refused with the sentence LongClaw has always had for it, and
/// `ticket.md` is what it was.
#[cfg(target_os = "macos")]
#[test]
fn a_save_on_a_real_fat32_volume_is_refused_and_leaves_the_ticket_as_it_was() {
    let _serial = common::serially();
    let fat = common::Fat32::mount();
    let folder = fat.volume.join("LC-1");
    fs::create_dir(&folder).expect("a ticket directory");
    let path = folder.join("ticket.md");
    fs::write(&path, b"read").expect("ticket.md");
    // Read, not assumed: on FAT32 macOS keeps a file's extended attributes in a
    // second file beside it.
    let beside = leftover_temporaries(&path);

    let error = storage::atomic_replace(&path, b"mine", &storage::content_hash(b"read"))
        .expect_err("a volume that cannot exchange two files is refused");

    assert_eq!(error.code, ErrorCode::Io);
    assert!(error.recoverable);
    assert!(
        error
            .message
            .starts_with("This volume cannot exchange two files atomically"),
        "{}",
        error.message
    );
    assert!(error.message.contains("The ticket was left as it was."));
    assert_eq!(error.context["path"], path.display().to_string());
    assert_eq!(fs::read(&path).expect("untouched"), b"read");
    assert_eq!(leftover_temporaries(&path), beside);
    assert!(beside.iter().all(|name| !name.contains("longclaw-")));
}

/// Where the volume cannot exchange two paths atomically there is no way to learn
/// what a replacement displaced, so LongClaw refuses the write. Refusing costs the
/// user a save they can retry elsewhere; guessing costs them someone else's work.
#[test]
fn a_volume_without_an_atomic_swap_refuses_the_write_rather_than_risking_it() {
    let _serial = common::serially();
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let validated_hash = indexed(&engine.snapshot().tickets, "LC-2")
        .content_hash
        .clone();
    let path = ticket_path(&root, "LC-2");
    let before = fs::read(&path).expect("ticket.md");

    storage::install_replace_seams(storage::ReplaceSeams {
        forced_refusal: Some(storage::ForcedRefusal::PlatformBeforeWriting),
        ..storage::ReplaceSeams::default()
    });
    let outcome = engine.edit_ticket(
        "LC-2",
        &TicketEdit {
            title: Some("A save this volume cannot make safely".to_owned()),
            ..TicketEdit::default()
        },
        &validated_hash,
    );
    storage::clear_replace_seams();

    let error = outcome.expect_err("an unsafe replace is refused, not attempted");
    assert_eq!(error.code, ErrorCode::Io);
    assert!(error.recoverable, "moving the project is a way out");
    assert!(
        error.message.contains("left as it was"),
        "the message has to say the ticket is intact: {}",
        error.message,
    );
    assert_eq!(fs::read(&path).expect("untouched"), before);
    assert_eq!(leftover_temporaries(&path), Vec::<String>::new());

    // The next write on a volume that can swap still works, so the refusal is about
    // the volume and not a latch the app gets stuck behind.
    engine
        .edit_ticket(
            "LC-2",
            &TicketEdit {
                title: Some("A save on a volume that can swap".to_owned()),
                ..TicketEdit::default()
            },
            &validated_hash,
        )
        .expect("the refusal must not outlive the condition that caused it");
}

/// Every file left in a ticket directory that is not the ticket itself.
fn leftover_temporaries(ticket: &Path) -> Vec<String> {
    let directory = ticket.parent().expect("a ticket lives in a directory");
    let mut names: Vec<String> = fs::read_dir(directory)
        .expect("the ticket directory")
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name != "ticket.md")
        .collect();
    names.sort();
    names
}

/// Waits for the watcher to report `key` changing, ignoring anything else the
/// engine says on the way.
fn expect_ticket_changed(
    events: &Receiver<StreamEnvelope>,
    key: &str,
) -> longclaw_desktop_lib::core::IndexedRow {
    let deadline = Instant::now() + Duration::from_secs(10);
    while let Some(remaining) = deadline.checked_duration_since(Instant::now()) {
        let Ok(envelope) = events.recv_timeout(remaining) else {
            break;
        };
        if let ProjectEvent::TicketChanged { ticket, .. } = envelope.event {
            if ticket.key() == key {
                match *ticket {
                    TicketRow::Indexed(row) => return row,
                    TicketRow::Degraded(row) => {
                        panic!("{key} should be readable: {}", row.diagnostic.message)
                    }
                }
            }
        }
    }
    panic!("the external change to {key} never reached the UI");
}

#[test]
fn creating_tickets_allocates_keys_from_the_files_and_never_reuses_one() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);

    // LC-99 is the highest existing directory, so the next key follows it.
    let created = engine
        .create_ticket(&NewTicket {
            title: "Ship the storage engine".to_owned(),
            properties: TicketProperties::default(),
            description: "Written by the app.".to_owned(),
            status: Some(Status::Todo),
            priority: Some(Priority::P1),
            labels: vec!["backend".to_owned(), "reliability".to_owned()],
            checklist: vec![
                NewChecklistItem::open("Parse"),
                // Filed already ticked, which is what LC-242h added: a create
                // can describe work that is part done.
                NewChecklistItem {
                    text: "Write".to_owned(),
                    checked: true,
                },
            ],
        })
        .expect("creation should be accepted");
    // The number is this project's; the trailing character is drawn (LC-232).
    let key = created.ticket.key().to_owned();
    assert_minted(&key, 100);

    let raw = fs::read_to_string(ticket_path(&root, &key)).expect("the new ticket.md");
    assert!(raw.starts_with("---\nformat: longclaw.ticket/v1\n"));
    assert!(raw.contains(&format!("key: {key}\n")));
    assert!(raw.contains("kind: create\n"));
    let snapshot = engine.snapshot();
    let row = indexed(&snapshot.tickets, &key);
    assert_eq!(row.title, "Ship the storage engine");
    assert_eq!(row.checklist_count, 2);
    // The tick the create carried, read back off the index rather than the
    // request (LC-242h): this is the number the board card draws, and the whole
    // point of filing a row ticked is that it arrives that way.
    assert_eq!(row.checked_count, 1);
    assert_eq!(row.priority, Priority::P1);
    assert_eq!(row.labels, vec!["backend", "reliability"]);

    // Allocation reads the canonical directories, so the app never reuses a number
    // it issued: v0 has no delete operation. A directory removed outside the app is
    // no longer canonical state, and its number becomes available again — the honest
    // consequence of trusting the files rather than a device-local counter.
    fs::remove_dir_all(root.join(".longclaw/tickets").join(&key)).expect("remove the directory");
    let after_external_removal = engine
        .create_ticket(&NewTicket {
            title: "After a directory was removed outside the app".to_owned(),
            ..NewTicket::default()
        })
        .expect("creation should be accepted");
    let reissued = after_external_removal.ticket.key().to_owned();
    assert_minted(&reissued, 100);

    // Archiving is the app's own way of retiring a ticket, and it never frees a key.
    let archived = indexed(&engine.snapshot().tickets, &reissued)
        .content_hash
        .clone();
    engine
        .edit_ticket(
            &reissued,
            &TicketEdit {
                archived: Some(true),
                ..TicketEdit::default()
            },
            &archived,
        )
        .expect("archiving should be accepted");
    let next = engine
        .create_ticket(&NewTicket {
            title: "After an archive".to_owned(),
            ..NewTicket::default()
        })
        .expect("creation should be accepted");
    assert_minted(next.ticket.key(), 101);
}

#[test]
fn creation_scans_the_files_rather_than_trusting_the_index() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);

    // A directory that appears without the index noticing still spends its key.
    let unseen = root.join(".longclaw/tickets/LC-500");
    fs::create_dir_all(&unseen).expect("create the directory");
    fs::write(unseen.join("ticket.md"), "not a readable ticket").expect("write it");

    let created = engine
        .create_ticket(&NewTicket {
            title: "After an unindexed directory".to_owned(),
            ..NewTicket::default()
        })
        .expect("creation should be accepted");
    assert_minted(created.ticket.key(), 501);
}

/// The project-settings surface is Step 7's. What Step 6 owes it is a write that
/// touches one line and a reload that sees the result.
#[test]
fn a_theme_change_rewrites_one_line_of_the_project_file() {
    let (_temp, root) = copy_representative_project();
    let path = root.join(".longclaw/longclaw.yaml");
    let before = fs::read_to_string(&path).expect("longclaw.yaml");

    let mut document = storage::read_project(&root).expect("the project should be readable");
    let bytes = document.set_theme("clay").expect("clay is a preset id");
    storage::atomic_write("Saving project settings", &path, &bytes)
        .expect("the project file should be written");

    let after = fs::read_to_string(&path).expect("longclaw.yaml");
    assert_eq!(after, before.replace("theme: indigo", "theme: clay"));
    assert_eq!(project_reference(&root).theme, "clay");

    // An opened project reports the theme its file holds.
    let (engine, _events) = start_engine(&root);
    assert_eq!(engine.snapshot().project.theme, "clay");
}

#[test]
fn initializing_a_folder_writes_a_project_and_its_agent_contract() {
    let temp = tempfile::tempdir().expect("temporary folder");
    let root = temp.path().join("fresh");
    fs::create_dir_all(&root).expect("create the folder");

    let document =
        storage::initialize_project(&root, "Fresh Project", "FP", None, "2026-07-29T00:00:00Z")
            .expect("a new project should be created");
    assert_eq!(document.project().key, "FP");
    assert_eq!(document.project().theme, "indigo");

    let reference = project_reference(&root);
    assert_eq!(reference.name, "Fresh Project");
    assert!(reference.reachable);

    let contract = fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md");
    assert!(contract.contains("Fresh Project"));
    assert!(contract.contains("longclaw:item="));
    assert!(
        !root.join("AGENTS.md").exists(),
        "the repository root AGENTS.md is not ours"
    );

    // The pointer Claude Code reads, and the file that belongs to the user.
    let pointer = fs::read_to_string(storage::claude_pointer_path(&root)).expect("CLAUDE.md");
    assert!(pointer.contains("@AGENTS.md"), "{pointer}");
    assert!(
        !root.join("CLAUDE.md").exists(),
        "the repository root CLAUDE.md is not ours"
    );
    assert_eq!(
        fs::read_to_string(storage::project_instructions_path(&root)).expect("PROJECT.md"),
        "# Project instructions\n",
        "PROJECT.md arrives empty of instructions"
    );

    let error = storage::initialize_project(&root, "Again", "FP", None, "2026-07-29T00:00:00Z")
        .expect_err("an existing project must not be overwritten");
    assert_eq!(error.code, ErrorCode::InvalidProject);
}

/// A refused key must be refused before anything is created. The reported
/// onboarding bug left an empty `.longclaw/tickets/` in the user's own
/// repository and reported the refusal as an internal fault, so a user who hit a
/// validation rule was told the app had broken.
#[test]
fn a_refused_project_key_writes_nothing_and_reads_as_a_project_problem() {
    let temp = tempfile::tempdir().expect("temporary folder");
    let root = temp.path().join("repo");
    fs::create_dir_all(&root).expect("create the folder");

    let error =
        storage::initialize_project(&root, "30 July 4PM", "3J4", None, "2026-07-29T00:00:00Z")
            .expect_err("a digit-leading key must be refused");

    assert_eq!(error.code, ErrorCode::InvalidProject);
    assert!(
        error.recoverable,
        "the user can fix the key and try again, so the banner must say the files were left alone"
    );
    assert!(
        error.message.contains("start with a letter"),
        "the message is read in a create form, not by a format implementer: {}",
        error.message
    );

    assert!(
        !storage::tickets_root(&root).exists(),
        "a refusal must not leave a .longclaw/tickets/ behind in the chosen folder"
    );
    assert!(!storage::project_file_path(&root).exists());
    assert_eq!(
        fs::read_dir(&root).expect("the chosen folder").count(),
        0,
        "the chosen folder must be exactly as the user left it"
    );
}

/// Every field the create form collects is validated on the same pass, for the
/// same reason: whichever one the user got wrong, the folder they chose has to
/// look untouched while they fix it.
#[test]
fn every_refused_create_field_leaves_the_folder_untouched() {
    // One character past what renaming accepts.
    let too_long = "a".repeat(121);

    for (case, name, key, theme) in [
        ("a digit-leading key", "30 July 4PM", "3J4", None),
        ("a lowercase key", "My Project", "mp", None),
        ("an empty name", "   ", "MP", None),
        // A name creation accepts but renaming would refuse is the same drift as
        // the two key validators disagreeing.
        (
            "a name past the project file's limit",
            too_long.as_str(),
            "MP",
            None,
        ),
        (
            "a theme that is not a preset id",
            "Spaced Theme",
            "ST",
            Some("indigo dark"),
        ),
    ] {
        let temp = tempfile::tempdir().expect("temporary folder");
        let root = temp.path().join("repo");
        fs::create_dir_all(&root).expect("create the folder");

        let Err(error) =
            storage::initialize_project(&root, name, key, theme, "2026-07-29T00:00:00Z")
        else {
            panic!("{case} must be refused");
        };

        assert_eq!(error.code, ErrorCode::InvalidProject, "{case}");
        assert!(error.recoverable, "{case}");
        assert_eq!(
            fs::read_dir(&root).expect("the chosen folder").count(),
            0,
            "{case} left something behind"
        );
    }
}

/// The contract's worked example carries freshly minted ids on every render, so a
/// comparison of two renders has to ignore them and nothing else.
/// A project edit reprints what LongClaw generates and leaves alone what it does
/// not.
///
/// Both halves matter and they fail in opposite directions. AGENTS.md and
/// CLAUDE.md are derived from the project file, so a theme or a label that did
/// not reach them leaves an agent reading a description of a project that no
/// longer exists. PROJECT.md is the user's, so a reprint that reached it would
/// destroy the one file here nobody can regenerate — and it is reached by every
/// rename, label and property write, which is a lot of chances to be wrong once.
#[test]
fn a_project_edit_reprints_the_generated_files_and_never_project_md() {
    let temp = tempfile::tempdir().expect("temporary folder");
    let root = temp.path().join("edited");
    fs::create_dir_all(&root).expect("create the folder");
    storage::initialize_project(&root, "Edited", "ED", None, "2026-07-29T00:00:00Z")
        .expect("a new project");

    let mine = "# Project instructions\n\nCall them tickets, never issues.\n";
    fs::write(storage::project_instructions_path(&root), mine).expect("the user writes their own");
    let contract_before =
        fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md");
    let pointer_before =
        fs::read_to_string(storage::claude_pointer_path(&root)).expect("CLAUDE.md");

    // A write that changes nothing the generated files describe: the same bytes
    // come back, so a theme change is not three lines of churn (LC-66).
    let mut document = storage::read_project(&root).expect("the project should be readable");
    let bytes = document.set_theme("clay").expect("clay is a preset id");
    storage::atomic_write(
        "Saving project settings",
        &storage::project_file_path(&root),
        &bytes,
    )
    .expect("the project file should be written");
    storage::write_agent_instructions(&root, &document).expect("the reprint");

    assert_eq!(
        fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md"),
        contract_before,
        "a theme change describes nothing in the contract, so it changes nothing in it"
    );
    assert_eq!(
        fs::read_to_string(storage::claude_pointer_path(&root)).expect("CLAUDE.md"),
        pointer_before
    );

    // A write that does change what they describe reaches them, and reaches
    // only the lines it is about.
    let bytes = document
        .add_label("storage", "Storage", "blue")
        .expect("a label the grammar accepts");
    storage::atomic_write(
        "Saving project settings",
        &storage::project_file_path(&root),
        &bytes,
    )
    .expect("the project file should be written");
    storage::write_agent_instructions(&root, &document).expect("the reprint");

    let with_one_label =
        fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md");
    assert!(
        with_one_label.contains("| `storage` | Storage |"),
        "{with_one_label}"
    );

    // A second label moves exactly its own row, which is the diff a reviewer
    // should get: the meaning that changed and nothing else.
    let bytes = document
        .add_label("design", "Design", "orange")
        .expect("a second label");
    storage::atomic_write(
        "Saving project settings",
        &storage::project_file_path(&root),
        &bytes,
    )
    .expect("the project file should be written");
    storage::write_agent_instructions(&root, &document).expect("the reprint");

    let with_two_labels =
        fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md");
    let added: Vec<&str> = with_two_labels
        .lines()
        .filter(|line| !with_one_label.lines().any(|before| before == *line))
        .collect();
    assert_eq!(added, vec!["| `design` | Design |"], "{with_two_labels}");

    // Through all of it, the user's file is exactly as they left it.
    assert_eq!(
        fs::read_to_string(storage::project_instructions_path(&root)).expect("PROJECT.md"),
        mine
    );
}

/// A failed create tidies up after itself, and the folder it failed in was
/// already somebody's.
///
/// `PROJECT.md` is the path that makes this worth a test of its own: it is the
/// one file under `.longclaw/` a person may have written before LongClaw ever
/// ran here, and a cleanup that treated it as its own residue would delete
/// their instructions on the way out of a create that did not even succeed.
#[test]
fn a_failed_create_keeps_a_project_md_that_was_already_there() {
    let temp = tempfile::tempdir().expect("temporary folder");
    let root = temp.path().join("occupied");
    fs::create_dir_all(root.join(".longclaw")).expect("create the folder");
    let mine = "# Project instructions\n\nMine, written before any of this.\n";
    fs::write(storage::project_instructions_path(&root), mine).expect("the user's own file");

    let error =
        storage::initialize_project(&root, "30 July 4PM", "3J4", None, "2026-07-29T00:00:00Z")
            .expect_err("a digit-leading key must be refused");
    assert_eq!(error.code, ErrorCode::InvalidProject);

    assert_eq!(
        fs::read_to_string(storage::project_instructions_path(&root)).expect("PROJECT.md"),
        mine
    );
}

/// The generated files are brought back in step with a project file somebody
/// edited by hand.
///
/// This is the gap the reprint-on-every-write rule leaves: the app watches
/// `.longclaw/tickets/` and nothing else, so an edit to `longclaw.yaml` reaches
/// no watcher — and `longclaw help` names that file as where a project turns a
/// ticket property on, which makes the hand-edit the documented path rather than
/// an odd one. An agent then reads a contract describing the labels the project
/// used to have.
#[test]
fn a_hand_edited_project_file_brings_the_generated_instructions_back_in_step() {
    let temp = tempfile::tempdir().expect("temporary folder");
    let root = temp.path().join("drifted");
    fs::create_dir_all(&root).expect("create the folder");
    storage::initialize_project(&root, "Drifted", "DR", None, "2026-07-29T00:00:00Z")
        .expect("a new project");

    // Nothing has moved, so nothing is rewritten — the guard that keeps this out
    // of a loop with the watcher, and out of a reviewer's diff.
    let document = storage::read_project(&root).expect("the project should be readable");
    let untouched = fs::metadata(storage::agent_contract_path(&root))
        .and_then(|meta| meta.modified())
        .expect("mtime");
    assert!(storage::reconcile_agent_instructions(&root, &document).is_empty());
    assert_eq!(
        fs::metadata(storage::agent_contract_path(&root))
            .and_then(|meta| meta.modified())
            .expect("mtime"),
        untouched,
        "an in-step contract is not rewritten"
    );

    // Somebody adds a label the way the CLI cannot: by editing the file.
    let path = storage::project_file_path(&root);
    let raw = fs::read_to_string(&path).expect("longclaw.yaml");
    fs::write(
        &path,
        raw.replace(
            "labels: {}\n",
            "labels:\n  storage:\n    name: Storage\n    color: blue\n",
        ),
    )
    .expect("the hand edit");

    let document = storage::read_project(&root).expect("the edited project should be readable");
    let rewritten = storage::reconcile_agent_instructions(&root, &document);
    assert_eq!(rewritten, vec![storage::agent_contract_path(&root)]);
    let contract = fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md");
    assert!(contract.contains("| `storage` | Storage |"), "{contract}");

    // And it is in step now, so a second pass writes nothing.
    assert!(storage::reconcile_agent_instructions(&root, &document).is_empty());
}

/// A project made by a build that wrote only `AGENTS.md` gains the two files
/// that build never wrote, and keeps whatever the user has since put in them.
#[test]
fn reconciling_creates_the_files_an_older_project_never_had() {
    let temp = tempfile::tempdir().expect("temporary folder");
    let root = temp.path().join("older");
    fs::create_dir_all(&root).expect("create the folder");
    storage::initialize_project(&root, "Older", "OL", None, "2026-07-29T00:00:00Z")
        .expect("a new project");

    // Wind it back to what an older build left behind.
    fs::remove_file(storage::claude_pointer_path(&root)).expect("remove CLAUDE.md");
    fs::remove_file(storage::project_instructions_path(&root)).expect("remove PROJECT.md");

    let document = storage::read_project(&root).expect("the project should be readable");
    let rewritten = storage::reconcile_agent_instructions(&root, &document);
    assert_eq!(
        rewritten,
        vec![
            storage::claude_pointer_path(&root),
            storage::project_instructions_path(&root),
        ]
    );
    assert!(fs::read_to_string(storage::claude_pointer_path(&root))
        .expect("CLAUDE.md")
        .contains("@AGENTS.md"));

    // The user writes in the file that is theirs, and reconciling again leaves
    // it exactly as they left it — `PROJECT.md` is created, never restored.
    let mine = "# Project instructions\n\nCall them tickets.\n";
    fs::write(storage::project_instructions_path(&root), mine).expect("their own file");
    assert!(storage::reconcile_agent_instructions(&root, &document).is_empty());
    assert_eq!(
        fs::read_to_string(storage::project_instructions_path(&root)).expect("PROJECT.md"),
        mine
    );
}

/// Opening a project is where the app notices, because a hand-edited
/// `longclaw.yaml` produces no watcher event to notice it by.
#[test]
fn opening_a_project_refreshes_a_contract_that_no_longer_describes_it() {
    let (_temp, root) = copy_representative_project();
    let path = storage::project_file_path(&root);
    let raw = fs::read_to_string(&path).expect("longclaw.yaml");
    fs::write(
        &path,
        format!("{raw}properties:\n  due:\n    enabled: true\n"),
    )
    .expect("the hand edit");

    let before = fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md");
    assert!(!before.contains("| `due` |"), "{before}");

    let (_engine, _events) = start_engine(&root);

    let after = fs::read_to_string(storage::agent_contract_path(&root)).expect("AGENTS.md");
    assert!(
        after.contains("| `due` | a date, `YYYY-MM-DD` | `--due <date>`, `--clear-due` |"),
        "{after}"
    );
}

/// The example project committed for pilots and manual runs carries the same
/// contract a created project gets, so what a real agent reads there is not a
/// stale copy of what the app generates.
#[test]
fn the_example_projects_agent_contract_matches_the_generator() {
    let (_temp, root) = copy_representative_project();
    let document = storage::read_project(&root).expect("the fixture project");

    let committed = fs::read_to_string(storage::agent_contract_path(&root))
        .expect("the fixture should carry .longclaw/AGENTS.md");
    let generated = longclaw_desktop_lib::core::project::render_agent_contract(document.project());

    // Byte for byte, which the file only became capable of when its worked
    // example stopped minting ids (LC-66). The comparison used to mask every
    // `id:` line, and a mask over the fixture is a mask over the thing the
    // fixture is for.
    assert_eq!(committed, generated);
}

#[test]
fn search_matches_keys_titles_labels_and_descriptions() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);

    let by_key = engine.search("lc-2");
    assert_eq!(by_key.tickets.len(), 1);
    assert_eq!(by_key.tickets[0].key(), "LC-2");

    let by_title = engine.search("unknown frontmatter");
    assert_eq!(by_title.tickets.len(), 1);
    assert_eq!(by_title.tickets[0].key(), "LC-2");

    let by_label = engine.search("reliability");
    assert_eq!(
        by_label
            .tickets
            .iter()
            .map(TicketRow::key)
            .collect::<Vec<_>>(),
        vec!["LC-2", "LC-3", "LC-4"]
    );

    let by_description = engine.search("watcher coalescing");
    assert_eq!(by_description.tickets.len(), 1);
    assert_eq!(by_description.tickets[0].key(), "LC-3");

    // A degraded row has no trustworthy text, so only its key matches.
    let degraded = engine.search("LC-98");
    assert_eq!(degraded.tickets.len(), 1);
    assert!(degraded.tickets[0].is_degraded());
    assert!(engine.search("Broken fixture").tickets.is_empty());

    assert_eq!(engine.search("").tickets.len(), 6);
    assert!(engine.search("nothing here matches").tickets.is_empty());
}

/// Everything in the ticket's directory, so a write can be asked whether it
/// moved, added, or removed a file rather than only whether one still exists.
fn directory_listing(directory: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(directory)
        .expect("the ticket directory")
        .map(|entry| {
            entry
                .expect("an entry")
                .file_name()
                .to_string_lossy()
                .into()
        })
        .collect();
    names.sort();
    names
}

/// The V0-11 gate: archiving is a frontmatter flip and nothing else. The
/// directory never moves and never goes away (ADR 0004), and the workflow status
/// it had is still the status it has — Canceled and archived are distinct
/// (`file_format.md:406-408`).
#[test]
fn archiving_sets_archived_at_and_leaves_the_directory_where_it_is() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let path = ticket_path(&root, "LC-1");
    let directory = path.parent().expect("a ticket directory").to_owned();
    let before = indexed(&engine.snapshot().tickets, "LC-1").clone();
    let listed = directory_listing(&directory);

    let archived = engine
        .edit_ticket(
            "LC-1",
            &TicketEdit {
                archived: Some(true),
                ..TicketEdit::default()
            },
            &before.content_hash,
        )
        .expect("archiving should be accepted");

    let raw = fs::read_to_string(&path).expect("ticket.md is where it was");
    assert!(raw.contains("archived_at: "));
    assert_eq!(directory_listing(&directory), listed);
    let snapshot = engine.snapshot();
    let row = indexed(&snapshot.tickets, "LC-1");
    assert!(row.archived_at.is_some());
    assert_eq!(row.status, before.status);
    assert_eq!(row.title, before.title);
    // One flip, one activity event, and the history it already had is intact.
    assert_eq!(archived.changes.len(), 1);
    assert_eq!(raw.matches("kind: create").count(), 1);

    let restored = engine
        .edit_ticket(
            "LC-1",
            &TicketEdit {
                archived: Some(false),
                ..TicketEdit::default()
            },
            &row.content_hash,
        )
        .expect("unarchiving should be accepted");
    assert_eq!(restored.changes.len(), 1);

    let raw = fs::read_to_string(&path).expect("ticket.md is still where it was");
    assert!(!raw.contains("archived_at:"));
    assert_eq!(directory_listing(&directory), listed);
    let snapshot = engine.snapshot();
    let row = indexed(&snapshot.tickets, "LC-1");
    assert_eq!(row.archived_at, None);
    assert_eq!(row.status, before.status);
}

/// The other half of the gate: archived tickets "stay findable". `archived_at`
/// hides a ticket from ordinary views, and search is not one of them
/// (`file_format.md:406-408`). The `· archived` tag on a result belongs to the
/// search surface, which is V0-24.
#[test]
fn an_archived_ticket_is_still_found_by_search() {
    let (_temp, root) = copy_representative_project();
    let (engine, _events) = start_engine(&root);
    let hash = indexed(&engine.snapshot().tickets, "LC-2")
        .content_hash
        .clone();

    engine
        .edit_ticket(
            "LC-2",
            &TicketEdit {
                archived: Some(true),
                ..TicketEdit::default()
            },
            &hash,
        )
        .expect("archiving should be accepted");

    let by_title = engine.search("unknown frontmatter");
    assert_eq!(
        by_title
            .tickets
            .iter()
            .map(TicketRow::key)
            .collect::<Vec<_>>(),
        vec!["LC-2"]
    );
    // The row carries the date, so the surface that renders the tag has it.
    assert!(indexed(&by_title.tickets, "LC-2").archived_at.is_some());
    assert_eq!(engine.search("lc-2").tickets.len(), 1);
    assert_eq!(engine.search("").tickets.len(), 6);
}

#[test]
fn a_missing_project_folder_is_reported_and_its_files_are_left_alone() {
    let (temp, root) = copy_representative_project();
    let (engine, events) = start_engine(&root);
    let moved = temp.path().join("moved-elsewhere");
    fs::rename(&root, &moved).expect("move the project folder");

    let error = engine
        .rebuild(RebuildReason::Resume, true)
        .expect_err("a missing folder cannot be rebuilt");
    assert_eq!(error.code, ErrorCode::ProjectUnavailable);
    let event = events
        .recv_timeout(std::time::Duration::from_secs(2))
        .expect("an unavailable event");
    assert_eq!(
        serde_json::to_value(&event.event).expect("serializable")["type"],
        "projectUnavailable"
    );
    assert!(moved.join(".longclaw/longclaw.yaml").is_file());
}
