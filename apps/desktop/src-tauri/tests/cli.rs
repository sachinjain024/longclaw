//! The command-line creation surface, driven the way a caller drives it.
//!
//! These go through `cli::dispatch` rather than through the built binary: the
//! interesting behaviour is which core seam a command reaches and what it
//! refuses, and a subprocess would only add a spawn between the assertion and
//! the answer. What the binary adds on top — argv, stdout, the exit code — is
//! four lines in `src/bin/longclaw.rs`.
//!
//! Nothing here touches the project registry, and that is deliberate: the
//! registry lives in the user's application-support folder, and a test suite
//! that writes to a real one is a test suite that changes the machine it runs
//! on. `project init` is the one command that registers, so it is the one
//! command these tests do not drive.

mod common;

use std::fs;
use std::path::Path;

use longclaw_desktop_lib::cli::dispatch;
use longclaw_desktop_lib::core::storage;
use serde_json::Value;

/// The words of a command, as `env::args` would hand them over.
fn words(line: &[&str]) -> Vec<String> {
    line.iter().map(|word| (*word).to_owned()).collect()
}

fn run(root: &Path, line: &[&str]) -> Value {
    let mut arguments = words(line);
    arguments.push("--path".to_owned());
    arguments.push(root.display().to_string());
    dispatch(&arguments)
        .unwrap_or_else(|error| panic!("{line:?} should succeed, got {error:?}"))
        .expect("a command returns a value")
}

fn refuse(root: &Path, line: &[&str]) -> String {
    let mut arguments = words(line);
    arguments.push("--path".to_owned());
    arguments.push(root.display().to_string());
    match dispatch(&arguments) {
        Err(error) => error.message,
        Ok(value) => panic!("{line:?} should have been refused, got {value:?}"),
    }
}

fn read(root: &Path, key: &str) -> String {
    fs::read_to_string(common::ticket_path(root, key)).expect("the ticket should be readable")
}

/// The key a create returned. Nothing below composes one: a minted key carries
/// a trailing character drawn at random (LC-232), so the caller learns its key
/// from the surface that allocated it — which is the point of the surface.
fn key_of(created: &Value) -> String {
    created["key"]
        .as_str()
        .unwrap_or_else(|| panic!("a create returns a key, got {created:?}"))
        .to_owned()
}

fn defined_label(root: &Path, slug: &str) {
    run(root, &["label", "add", "--slug", slug, "--name", "Storage"]);
}

/// A hand-edited project file is picked up by the next command, whatever it is.
///
/// `longclaw help` names `.longclaw/longclaw.yaml` as the place a project turns
/// a ticket property on, because no command does it — so hand-editing that file
/// is the documented path, not a workaround, and it leaves the generated
/// contract describing a project that has moved on. Nothing watches it either:
/// the app's watcher covers `.longclaw/tickets/` alone. So the CLI checks when
/// it opens a project, which is every command.
#[test]
fn a_command_brings_a_hand_edited_projects_instructions_back_in_step() {
    let (_temp, root) = common::new_project("drifted", "DR");
    let contract = storage::agent_contract_path(&root);

    let path = storage::project_file_path(&root);
    let raw = fs::read_to_string(&path).expect("longclaw.yaml");
    fs::write(
        &path,
        format!("{raw}properties:\n  due:\n    enabled: true\n"),
    )
    .expect("the hand edit");
    assert!(!fs::read_to_string(&contract)
        .expect("AGENTS.md")
        .contains("| `due` |"));

    // A read is enough, and a read is the weakest command there is.
    run(&root, &["ticket", "list"]);

    let refreshed = fs::read_to_string(&contract).expect("AGENTS.md");
    assert!(
        refreshed.contains("| `due` | a date, `YYYY-MM-DD` | `--due <date>`, `--clear-due` |"),
        "{refreshed}"
    );
    // And the property it just learned about is one it will now write.
    let created = run(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Due soon",
            "--due",
            "2026-09-30",
        ],
    );
    assert!(read(&root, &key_of(&created)).contains("due: 2026-09-30"));

    // In step now, so the next command leaves the file alone.
    let settled = fs::metadata(&contract)
        .and_then(|meta| meta.modified())
        .expect("mtime");
    run(&root, &["ticket", "list"]);
    assert_eq!(
        fs::metadata(&contract)
            .and_then(|meta| meta.modified())
            .expect("mtime"),
        settled,
        "a contract that already describes the project is not rewritten"
    );
}

/// The whole reason the surface exists: LongClaw allocates the key, not its
/// caller. Nothing in the CLI composes one, so the numbers come out of the same
/// directory scan the app's own create uses.
#[test]
fn longclaw_allocates_the_key_and_the_caller_never_names_one() {
    let (_temp, root) = common::new_project("keys", "LC");

    let first = run(&root, &["ticket", "create", "--title", "First"]);
    let second = run(&root, &["ticket", "create", "--title", "Second"]);

    common::assert_minted(&key_of(&first), 1);
    common::assert_minted(&key_of(&second), 2);
    assert!(common::ticket_path(&root, &key_of(&first)).is_file());
    assert!(common::ticket_path(&root, &key_of(&second)).is_file());
    // The two keys differ in more than their number, which is the collision
    // this suffix exists to survive when the numbers agree.
    assert_ne!(key_of(&first), key_of(&second));
}

/// The format contract's rule, held at the surface that made it reachable: an
/// actor is declared. The agent flags are the declaration, and their absence
/// declares the person who typed the command.
#[test]
fn an_agent_is_recorded_as_an_agent_and_a_person_as_themselves() {
    let (_temp, root) = common::new_project("actors", "LC");

    let agent_ticket = run(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Written by an agent",
            "--agent-id",
            "claude-code",
            "--agent-name",
            "Claude Code",
        ],
    );
    let human_ticket = run(
        &root,
        &["ticket", "create", "--title", "Written by a person"],
    );

    let agent = read(&root, &key_of(&agent_ticket));
    assert!(agent.contains("actor:\n  type: agent\n"), "{agent}");
    assert!(agent.contains("  id: claude-code\n"), "{agent}");
    assert!(agent.contains("  name: Claude Code\n"), "{agent}");
    assert!(
        agent.contains("### Claude Code created this ticket"),
        "{agent}"
    );

    let person = read(&root, &key_of(&human_ticket));
    assert!(person.contains("actor:\n  type: human\n"), "{person}");
    assert!(person.contains("  id: local\n"), "{person}");
    assert!(person.contains("### You created this ticket"), "{person}");
}

/// The order is a thing an agent can put right, not only a thing a human drags
/// (LC-185). `--after` names the item the moved one now follows, and its absence
/// is the top of the list.
#[test]
fn an_item_moves_to_the_place_the_command_names() {
    let (_temp, root) = common::new_project("reorder", "LC");
    let created = run(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Ordered work",
            "--checklist",
            "first",
            "--checklist",
            "second",
            "--checklist",
            "third",
        ],
    );
    let key = key_of(&created);
    let ids: Vec<String> = created["ticket"]["checklist"]
        .as_array()
        .expect("a created checklist")
        .iter()
        .map(|item| item["id"].as_str().expect("an id").to_owned())
        .collect();
    let texts = |value: &Value| -> Vec<String> {
        value["ticket"]["checklist"]
            .as_array()
            .expect("a checklist")
            .iter()
            .map(|item| item["text"].as_str().expect("text").to_owned())
            .collect()
    };

    let moved = run(
        &root,
        &[
            "ticket",
            "edit",
            key.as_str(),
            "--move-item",
            &ids[2],
            "--after",
            &ids[0],
        ],
    );
    assert_eq!(texts(&moved), ["first", "third", "second"]);

    let promoted = run(
        &root,
        &["ticket", "edit", key.as_str(), "--move-item", &ids[1]],
    );
    assert_eq!(texts(&promoted), ["second", "first", "third"]);

    let raw = read(&root, &key);
    assert!(
        raw.contains(&format!("field: checklist.{}.moved", ids[1])),
        "{raw}"
    );

    assert_eq!(
        refuse(&root, &["ticket", "edit", key.as_str(), "--after", &ids[0]]),
        "--after needs --move-item"
    );
}

/// Rewording and removing a row are the same kind of thing as reordering one:
/// the line carries an id, and a hand-edit that retyped it would carry the id
/// away with the words (LC-215).
#[test]
fn an_item_can_be_reworded_and_removed_by_id() {
    let (_temp, root) = common::new_project("edit-items", "LC");
    let created = run(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Editable work",
            "--checklist",
            "first",
            "--checklist",
            "second",
        ],
    );
    let key = key_of(&created);
    let ids: Vec<String> = created["ticket"]["checklist"]
        .as_array()
        .expect("a created checklist")
        .iter()
        .map(|item| item["id"].as_str().expect("an id").to_owned())
        .collect();

    let reworded = run(
        &root,
        &[
            "ticket",
            "edit",
            key.as_str(),
            "--edit-item",
            &ids[0],
            "--item-text",
            "first, reworded",
        ],
    );
    let items = reworded["ticket"]["checklist"]
        .as_array()
        .expect("a checklist");
    assert_eq!(items[0]["text"], "first, reworded");
    // The id survives the rewording, which is the whole reason this is a
    // command rather than an edit to the line.
    assert_eq!(items[0]["id"], ids[0].as_str());

    let removed = run(
        &root,
        &["ticket", "edit", key.as_str(), "--remove-item", &ids[0]],
    );
    let left = removed["ticket"]["checklist"]
        .as_array()
        .expect("a checklist");
    assert_eq!(left.len(), 1);
    assert_eq!(left[0]["id"], ids[1].as_str());

    let raw = read(&root, &key);
    assert!(
        raw.contains(&format!("field: checklist.{}.removed", ids[0])),
        "{raw}"
    );
    assert!(!raw.contains(&format!("longclaw:item={}", ids[0])), "{raw}");

    assert_eq!(
        refuse(
            &root,
            &["ticket", "edit", key.as_str(), "--edit-item", &ids[1]]
        ),
        "--edit-item needs --item-text"
    );
    assert_eq!(
        refuse(
            &root,
            &["ticket", "edit", key.as_str(), "--item-text", "orphaned"]
        ),
        "--item-text needs --edit-item"
    );
}

/// An agent that edits is an agent in the history too, not only at creation.
#[test]
fn an_agent_edit_appends_an_agent_authored_event() {
    let (_temp, root) = common::new_project("agent-edit", "LC");
    let created = run(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Needs a second pass",
            "--checklist",
            "Prove it",
        ],
    );
    let key = key_of(&created);
    let item = created["ticket"]["checklist"][0]["id"]
        .as_str()
        .expect("a created checklist item carries an id")
        .to_owned();

    let edited = run(
        &root,
        &[
            "ticket",
            "edit",
            key.as_str(),
            "--check",
            &item,
            "--status",
            "done",
            "--comment",
            "Verified.",
            "--agent-id",
            "claude-code",
        ],
    );

    assert_eq!(edited["ticket"]["status"], "done");
    assert_eq!(edited["ticket"]["checklist"][0]["checked"], true);
    let raw = read(&root, &key);
    assert!(raw.contains("kind: update"), "{raw}");
    assert!(raw.contains("### claude-code updated this ticket"), "{raw}");
    assert!(raw.contains("Verified."), "{raw}");
}

/// A stale write is refused rather than landed. The CLI reads immediately
/// before it writes, so this is the race it cannot close by reading again —
/// `atomic_replace` confirms the bytes it displaces, and that is what makes a
/// command safe to run beside an open app.
#[test]
fn an_edit_built_from_bytes_that_moved_is_a_conflict() {
    let (_temp, root) = common::new_project("conflict", "LC");
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Contended"]));
    let stale = storage::read_ticket_detail(&root, "LC", &key)
        .expect("the ticket reads")
        .content_hash;

    run(&root, &["ticket", "edit", key.as_str(), "--priority", "p1"]);

    let error = storage::prepare_ticket_edit(
        &root,
        "LC",
        &key,
        &longclaw_desktop_lib::core::ticket::TicketEdit {
            title: Some("Written from a stale read".to_owned()),
            ..Default::default()
        },
        &stale,
        "2026-08-05T10:00:00Z",
    )
    .expect_err("a stale hash should be refused");
    assert_eq!(error.code, longclaw_desktop_lib::core::ErrorCode::Conflict);

    // And the file still holds what the edit that was not stale wrote.
    let raw = read(&root, &key);
    assert!(raw.contains("priority: p1"), "{raw}");
    assert!(raw.contains("title: Contended"), "{raw}");
}

/// A label a ticket carries that the project never defined renders as a bare
/// slug. The CLI refuses before it claims anything, so a typo costs no key.
#[test]
fn an_undefined_label_is_refused_before_a_key_is_spent() {
    let (_temp, root) = common::new_project("labels", "LC");
    defined_label(&root, "storage");

    let message = refuse(
        &root,
        &["ticket", "create", "--title", "Typo", "--label", "storgae"],
    );
    assert!(message.contains("storgae"), "{message}");
    assert!(message.contains("longclaw label add"), "{message}");
    assert!(storage::scan_ticket_paths(&root)
        .expect("the tickets folder reads")
        .is_empty());

    let created = run(
        &root,
        &[
            "ticket", "create", "--title", "Correct", "--label", "storage",
        ],
    );
    common::assert_minted(&key_of(&created), 1);
}

/// A description holding a reserved heading would come back truncated, so the
/// create is refused and the claimed directory goes back.
///
/// The number goes back with it. `prepare_new_ticket` and
/// `discard_claimed_ticket_directory` both say in prose that a discarded key
/// "stays spent", and allocation is a scan of directory names, so removing the
/// directory frees the number — LC-1 here is claimed twice. Recorded rather
/// than changed: no ticket ever carried the first LC-1, nothing links to it,
/// and "never reused" is a rule about tickets that existed.
#[test]
fn a_reserved_heading_in_a_description_is_refused_and_hands_the_directory_back() {
    let (_temp, root) = common::new_project("reserved", "LC");

    let message = refuse(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Reserved",
            "--description",
            "Context.\n\n## Checklist\n\n- [ ] smuggled",
        ],
    );
    assert!(message.contains("reserved heading"), "{message}");
    assert!(storage::scan_ticket_paths(&root)
        .expect("the tickets folder reads")
        .is_empty());

    let next = run(&root, &["ticket", "create", "--title", "After the refusal"]);
    common::assert_minted(&key_of(&next), 1);
    assert_eq!(next["ticket"]["title"], "After the refusal");
}

/// A description arrives whole, including the Markdown a backlog row is made
/// of. This is the import's own must-pass: 57 descriptions went through here.
#[test]
fn a_description_round_trips_through_the_file() {
    let (_temp, root) = common::new_project("description", "LC");
    let description = "**Why it exists:** FSEvents drops history over sleep.\n\n\
                       A closed lid is an ordinary event on a laptop; today it can\n\
                       leave the app confidently wrong.\n\n\
                       Source: `docs/backlog/v0-backlog.md` (V0-04).";

    let created = run(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Watcher recovery",
            "--description",
            description,
        ],
    );

    assert_eq!(created["ticket"]["description"], description);
    // `ticket show` takes the key the create handed back, suffix and all.
    let reread = run(&root, &["ticket", "show", key_of(&created).as_str()]);
    assert_eq!(reread["ticket"]["description"], description);
}

/// The projection half: every ticket, as the app's own row shape.
#[test]
fn list_reports_every_ticket_including_one_it_cannot_parse() {
    let (_temp, root) = common::new_project("list", "LC");
    let readable = key_of(&run(&root, &["ticket", "create", "--title", "Readable"]));
    // An unsuffixed directory alongside a suffixed one: both forms are keys, and
    // the older shape has to keep reading (LC-232).
    fs::create_dir_all(root.join(".longclaw/tickets/LC-2")).expect("a second ticket directory");
    fs::write(common::ticket_path(&root, "LC-2"), "not a ticket at all")
        .expect("the degraded ticket writes");

    let rows = run(&root, &["ticket", "list"]);
    let rows = rows.as_array().expect("list returns an array");

    assert_eq!(rows.len(), 2);
    assert!(rows
        .iter()
        .any(|row| row["key"] == readable.as_str() && row["title"] == "Readable"));
    assert!(rows
        .iter()
        .any(|row| row["key"] == "LC-2" && row["diagnostic"].is_object()));
}

/// The fallback the suffix leaves behind (LC-232). One character makes two
/// branches agree about 4% of the time; this is what a person runs when they do.
#[test]
fn renumber_rekeys_one_of_a_pair_and_reports_what_still_names_the_old_key() {
    let (_temp, root) = common::new_project("renumber", "LC");
    let created = run(&root, &["ticket", "create", "--title", "The survivor"]);
    let key = key_of(&created);
    let id = created["ticket"]["id"]
        .as_str()
        .expect("a ticket carries an id")
        .to_owned();

    // A file that quotes the key, a file that quotes a key the old one is a
    // prefix of, and a file that quotes neither.
    fs::write(root.join("plan.md"), format!("See {key} for the rest.\n"))
        .expect("a referencing file");
    fs::write(
        root.join("longer.md"),
        format!("{key}9 and {key}z are other keys.\n"),
    )
    .expect("a near-miss file");
    fs::write(root.join("unrelated.md"), "Nothing to do with it.\n").expect("a quiet file");

    let renumbered = run(
        &root,
        &["ticket", "renumber", key.as_str(), "--id", id.as_str()],
    );
    let new_key = renumbered["to"].as_str().expect("a new key").to_owned();

    assert_eq!(renumbered["from"], key.as_str());
    assert_ne!(new_key, key);
    // The number is kept and only the trailing character moves, so a reference
    // that names the number is still pointing at the right work.
    assert_eq!(common::number_of(&new_key), common::number_of(&key));
    common::assert_minted(&new_key, common::number_of(&key));

    // The directory moved rather than being copied.
    assert!(!root.join(".longclaw/tickets").join(&key).exists());
    let raw = read(&root, &new_key);
    assert!(raw.contains(&format!("key: {new_key}\n")), "{raw}");
    assert!(raw.contains(&format!("id: {id}\n")), "{raw}");
    // The history names the key it used to carry, so someone following a link to
    // the old one lands in a file that says what happened.
    assert!(
        raw.contains(&format!("### You renumbered this ticket from {key}")),
        "{raw}"
    );
    assert!(raw.contains(&format!("    from: {key}\n")), "{raw}");
    assert!(raw.contains(&format!("    to: {new_key}\n")), "{raw}");

    // The references are reported, not rewritten: they are not this app's files.
    let references: Vec<&str> = renumbered["references"]
        .as_array()
        .expect("a reference list")
        .iter()
        .map(|path| path.as_str().expect("a path"))
        .collect();
    assert!(references.contains(&"plan.md"), "{references:?}");
    assert!(!references.contains(&"longer.md"), "{references:?}");
    assert!(!references.contains(&"unrelated.md"), "{references:?}");
    assert_eq!(
        fs::read_to_string(root.join("plan.md")).unwrap(),
        format!("See {key} for the rest.\n")
    );
    assert_eq!(renumbered["referencesTruncated"], false);
    // Nothing here was too big to open, so the report says so rather than
    // leaving "no more references" to mean "none in the files I chose to read".
    assert_eq!(
        renumbered["referencesUnread"].as_array().map(Vec::len),
        Some(0)
    );

    // The renumbered ticket's own file names the old key on purpose, so it is not
    // reported as a reference that needs following.
    assert!(
        !references.iter().any(|path| path.contains(&new_key)),
        "{references:?}"
    );

    // And the key it left behind is free again, which is the whole point: the
    // other half of the collision keeps the key every reference already names.
    fs::create_dir_all(root.join(".longclaw/tickets").join(&key))
        .expect("the freed key is available");
}

/// A file the scan will not open is named rather than passed over. "No
/// references left" has to mean the scan looked, and a 2 MB cap means there are
/// files it did not — so those come back in their own list.
#[test]
fn renumber_names_the_files_its_reference_scan_would_not_open() {
    let (_temp, root) = common::new_project("renumber-big", "LC");
    let created = run(&root, &["ticket", "create", "--title", "Watched"]);
    let key = key_of(&created);
    let id = created["ticket"]["id"].as_str().expect("an id").to_owned();

    // Over the scan's file limit, and holding the key — so a silent skip would
    // report a clean sweep over a file that still names it.
    let padding = "This line is filler for a file the scan will not open.\n".repeat(45_000);
    fs::write(
        root.join("huge.log"),
        format!("{padding}{key} is in here.\n"),
    )
    .expect("a file past the scan's limit");

    let renumbered = run(
        &root,
        &["ticket", "renumber", key.as_str(), "--id", id.as_str()],
    );
    let unread: Vec<&str> = renumbered["referencesUnread"]
        .as_array()
        .expect("a list of files the scan did not open")
        .iter()
        .map(|path| path.as_str().expect("a path"))
        .collect();
    assert!(unread.contains(&"huge.log"), "{unread:?}");
    assert!(
        !renumbered["references"]
            .as_array()
            .expect("a reference list")
            .iter()
            .any(|path| path == "huge.log"),
        "a file the scan did not open is not a file it found the key in"
    );
}

/// The id is what says *which* of the two, and a mismatch is refused rather than
/// resolved. Two collided tickets share a key and a path; the id is the only
/// thing that tells them apart.
#[test]
fn renumber_refuses_a_ticket_whose_id_is_not_the_one_named() {
    let (_temp, root) = common::new_project("renumber-id", "LC");
    let created = run(&root, &["ticket", "create", "--title", "Not this one"]);
    let key = key_of(&created);

    let message = refuse(
        &root,
        &[
            "ticket",
            "renumber",
            key.as_str(),
            "--id",
            "00000000-0000-4000-8000-000000000000",
        ],
    );
    assert!(message.contains(&key), "{message}");
    assert!(
        message.contains("00000000-0000-4000-8000-000000000000"),
        "{message}"
    );
    // Nothing moved.
    assert!(common::ticket_path(&root, &key).is_file());

    assert_eq!(
        refuse(&root, &["ticket", "renumber", key.as_str()]),
        "--id is required"
    );
}

/// Both forms are keys, so the command takes the ones minted before the suffix
/// existed as readily as the ones minted after it (LC-232).
#[test]
fn renumber_takes_a_key_that_was_minted_before_the_suffix() {
    let (_temp, root) = common::new_project("renumber-old", "LC");
    let created = run(&root, &["ticket", "create", "--title", "Older shape"]);
    let minted = key_of(&created);

    // The shape `LC-1` … `LC-233` are in: a directory and a frontmatter key with
    // no trailing character.
    let unsuffixed = "LC-1";
    let raw = read(&root, &minted).replace(&format!("key: {minted}"), "key: LC-1");
    fs::create_dir_all(root.join(".longclaw/tickets").join(unsuffixed)).expect("the old shape");
    fs::write(common::ticket_path(&root, unsuffixed), &raw).expect("the old ticket writes");
    fs::remove_dir_all(root.join(".longclaw/tickets").join(&minted)).expect("only one of them");

    let id = created["ticket"]["id"].as_str().expect("an id").to_owned();
    let renumbered = run(
        &root,
        &["ticket", "renumber", unsuffixed, "--id", id.as_str()],
    );
    let new_key = renumbered["to"].as_str().expect("a new key");
    common::assert_minted(new_key, 1);
    assert!(common::ticket_path(&root, new_key).is_file());
    assert!(!common::ticket_path(&root, unsuffixed).exists());
}

/// A key with nowhere to go is refused rather than silently reused. Every
/// trailing character on the number is taken, so the answer is to renumber one of
/// the others first.
#[test]
fn renumber_refuses_when_the_whole_number_is_taken() {
    let (_temp, root) = common::new_project("renumber-full", "LC");
    let created = run(&root, &["ticket", "create", "--title", "Crowded"]);
    let key = key_of(&created);
    let id = created["ticket"]["id"].as_str().expect("an id").to_owned();

    for character in "abcdefghijklmnopqrstuvwxyz".chars() {
        let taken = root
            .join(".longclaw/tickets")
            .join(format!("LC-1{character}"));
        if !taken.exists() {
            fs::create_dir_all(&taken).expect("a taken key");
        }
    }

    let message = refuse(
        &root,
        &["ticket", "renumber", key.as_str(), "--id", id.as_str()],
    );
    assert!(message.contains("already taken"), "{message}");
    assert!(common::ticket_path(&root, &key).is_file(), "nothing moved");
}

/// A folder that is not a project says so, rather than being turned into one by
/// a command that was only asked to read.
#[test]
fn a_folder_that_is_not_a_project_is_not_quietly_made_one() {
    let temp = tempfile::tempdir().expect("an empty folder");
    let message = refuse(temp.path(), &["ticket", "create", "--title", "Nowhere"]);
    assert!(!temp.path().join(".longclaw").exists(), "{message}");
}

#[test]
fn an_unknown_command_names_itself() {
    let error = dispatch(&words(&["ticket", "destroy"])).expect_err("there is no destroy");
    assert!(error.message.contains("ticket destroy"), "{error:?}");
    assert!(
        dispatch(&[])
            .expect("no command is not a failure")
            .is_none(),
        "an empty command line asks for usage"
    );
}

// ------------------------------------------------------- the four properties

/// Turns properties on the way a person does today: by editing the project
/// file. There is no `longclaw properties` command, and this suite is about the
/// ticket commands rather than about inventing one.
fn enable_properties(root: &Path, block: &str) {
    let path = root.join(".longclaw").join("longclaw.yaml");
    let mut raw = fs::read_to_string(&path).expect("the project file should be readable");
    raw.push_str(block);
    fs::write(&path, raw).expect("the project file should be writable");
}

const EVERYTHING_ON: &str = concat!(
    "properties:\n",
    "  type:\n",
    "    enabled: true\n",
    "    values:\n",
    "      bug: { name: Bug, color: red }\n",
    "  due:\n",
    "    enabled: true\n",
    "  start:\n",
    "    enabled: true\n",
    "  estimate:\n",
    "    enabled: true\n",
    "    system: duration\n",
);

/// The default project. Properties ship all off, so every one of these flags is
/// a flag for something this project does not have.
#[test]
fn a_property_the_project_has_not_enabled_is_refused_rather_than_written() {
    let (_temp, root) = common::new_project("properties-off", "LC");

    for flag in ["--type", "--due", "--start", "--estimate"] {
        let refused = refuse(
            &root,
            &["ticket", "create", "--title", "Refused", flag, "bug"],
        );
        assert!(refused.contains("has not enabled"), "{refused}");
        assert!(refused.contains("longclaw.yaml"), "{refused}");
    }
    // And nothing was written on the way to refusing.
    let listed = run(&root, &["ticket", "list"]);
    assert_eq!(listed.as_array().expect("a list").len(), 0);
}

#[test]
fn an_enabled_property_is_written_on_create_and_cleared_on_edit() {
    let (_temp, root) = common::new_project("properties-on", "LC");
    enable_properties(&root, EVERYTHING_ON);

    let created = run(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Filed with every property",
            "--type",
            "bug",
            "--due",
            "2026-09-28",
            "--start",
            "2026-09-14",
            "--estimate",
            "1.5d",
        ],
    );
    let key = key_of(&created);
    let raw = read(&root, &key);
    assert!(
        raw.contains("type: bug\ndue: 2026-09-28\nstart: 2026-09-14\nestimate: 1.5d\n"),
        "{raw}"
    );

    // Cleared, one property, leaving the other three where they were.
    run(&root, &["ticket", "edit", &key, "--clear-due"]);
    let raw = read(&root, &key);
    assert!(!raw.contains("due: 2026-09-28"), "{raw}");
    assert!(raw.contains("start: 2026-09-14"), "{raw}");
    assert!(
        raw.contains("field: due"),
        "the clear is in the history: {raw}"
    );
}

/// The refusal `known_labels` makes, one property over: a value nothing defines
/// renders as itself, and writing one is how that happens by accident.
#[test]
fn an_undefined_type_is_refused_and_names_what_the_project_defines() {
    let (_temp, root) = common::new_project("undefined-type", "LC");
    enable_properties(&root, EVERYTHING_ON);

    let refused = refuse(
        &root,
        &["ticket", "create", "--title", "Refused", "--type", "epic"],
    );
    assert!(refused.contains("\"epic\""), "{refused}");
    assert!(refused.contains("It defines bug."), "{refused}");
}

#[test]
fn an_estimate_the_projects_system_cannot_read_is_refused() {
    let (_temp, root) = common::new_project("estimate-system", "LC");
    enable_properties(&root, EVERYTHING_ON);

    // A t-shirt size, in a project on durations.
    let refused = refuse(
        &root,
        &["ticket", "create", "--title", "Refused", "--estimate", "m"],
    );
    assert!(refused.contains("duration"), "{refused}");
    assert!(refused.contains("2h"), "{refused}");

    // And a compound, which is refused under durations too: one number, one
    // unit, because two of them depend on a conversion the project can change.
    let refused = refuse(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Refused",
            "--estimate",
            "1d4h",
        ],
    );
    assert!(refused.contains("1d4h"), "{refused}");
}

#[test]
fn a_date_that_is_not_a_day_is_refused_before_a_ticket_is_claimed() {
    let (_temp, root) = common::new_project("bad-date", "LC");
    enable_properties(&root, EVERYTHING_ON);

    let refused = refuse(
        &root,
        &[
            "ticket",
            "create",
            "--title",
            "Refused",
            "--due",
            "28 Sep 2026",
        ],
    );
    assert!(refused.contains("YYYY-MM-DD"), "{refused}");
    assert_eq!(run(&root, &["ticket", "list"]).as_array().unwrap().len(), 0);
}

#[test]
fn setting_and_clearing_one_property_in_one_command_disagree() {
    let (_temp, root) = common::new_project("disagree", "LC");
    enable_properties(&root, EVERYTHING_ON);
    let created = run(&root, &["ticket", "create", "--title", "A ticket"]);
    let key = key_of(&created);

    let refused = refuse(
        &root,
        &["ticket", "edit", &key, "--due", "2026-09-28", "--clear-due"],
    );
    assert!(refused.contains("disagree"), "{refused}");
}

// ------------------------------------------------------------ ticket attach

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0";

/// A file somewhere outside the project, the way an agent has one: written to
/// a scratch folder, then attached.
fn scratch_file(dir: &Path, name: &str, bytes: &[u8]) -> String {
    let path = dir.join(name);
    fs::write(&path, bytes).expect("a scratch file");
    path.display().to_string()
}

fn attachments_of(root: &Path, key: &str) -> Vec<String> {
    let folder = common::ticket_path(root, key)
        .parent()
        .unwrap()
        .join("attachments");
    match fs::read_dir(folder) {
        Ok(entries) => entries
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect(),
        Err(_) => Vec::new(),
    }
}

/// LC-206's agent surface: one command copies, checks and registers a file,
/// and prints the record and the link to paste — the link form, always.
#[test]
fn attach_registers_a_file_and_prints_the_link_to_paste() {
    let (_temp, root) = common::new_project("attach", "LC");
    let scratch = tempfile::tempdir().unwrap();
    let key = key_of(&run(
        &root,
        &["ticket", "create", "--title", "Has a screenshot"],
    ));

    let shot = scratch_file(scratch.path(), "Failure state.png", PNG);
    let printed = run(
        &root,
        &[
            "ticket",
            "attach",
            &key,
            &shot,
            "--agent-id",
            "claude-code",
            "--agent-name",
            "Claude Code",
        ],
    );
    let attachment = &printed["attachment"];
    let id = attachment["id"].as_str().expect("an id");
    let file = attachment["file"].as_str().expect("a file");
    assert_eq!(file, format!("attachments/{id}-failure-state.png"));
    assert_eq!(attachment["name"], "Failure state.png");
    assert_eq!(attachment["mediaType"], "image/png");
    assert_eq!(attachment["size"], PNG.len());
    assert_eq!(attachment["addedBy"]["type"], "agent");
    assert_eq!(attachment["addedBy"]["id"], "claude-code");
    // `cli.attach.markdown`: the link form even for an image (review 1). The
    // renderer decides from the registry how it looks.
    assert_eq!(
        printed["markdown"],
        format!("[Failure state.png](./{file})")
    );

    let raw = read(&root, &key);
    assert!(raw.contains(&format!("id: {id}\n")), "{raw}");
    assert!(raw.contains(&format!("attachments.{id}.added")), "{raw}");
    assert!(raw.contains("### Claude Code updated this ticket"), "{raw}");
    assert_eq!(attachments_of(&root, &key), vec![file[12..].to_owned()]);
    // The source is copied, never moved.
    assert!(Path::new(&shot).is_file());

    // `ticket show` carries the registry and its state.
    let shown = run(&root, &["ticket", "show", &key]);
    assert_eq!(shown["ticket"]["attachments"][0]["id"], id);
    assert_eq!(shown["missingAttachments"], serde_json::json!([]));
    assert_eq!(shown["orphanAttachments"], serde_json::json!([]));
    assert_eq!(shown["missingReferences"], serde_json::json!([]));
}

#[test]
fn attach_takes_a_display_name_and_links_text_without_the_bang() {
    let (_temp, root) = common::new_project("attach-name", "LC");
    let scratch = tempfile::tempdir().unwrap();
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Has a log"]));
    let log = scratch_file(scratch.path(), "out.txt", b"line one\n");

    let printed = run(
        &root,
        &["ticket", "attach", &key, &log, "--name", "Build log.txt"],
    );
    let file = printed["attachment"]["file"].as_str().unwrap();
    assert!(file.ends_with("-build-log.txt"), "{file}");
    assert_eq!(printed["attachment"]["name"], "Build log.txt");
    assert_eq!(printed["attachment"]["mediaType"], "text/plain");
    // `attach.link.file`, and the person who typed it when no agent is named.
    assert_eq!(printed["markdown"], format!("[Build log.txt](./{file})"));
    assert_eq!(printed["attachment"]["addedBy"]["type"], "human");
}

#[test]
fn attach_refuses_in_the_deck_s_words_and_leaves_nothing_behind() {
    let (_temp, root) = common::new_project("attach-refuse", "LC");
    let scratch = tempfile::tempdir().unwrap();
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Refuses"]));
    let before = read(&root, &key);

    // Over the limit, judged from its size before a byte of it is read: a
    // sparse file is 10 MB to the file system and nothing on the disk.
    let huge = scratch.path().join("huge.mov");
    fs::File::create(&huge)
        .unwrap()
        .set_len(10_000_001)
        .unwrap();
    let message = refuse(&root, &["ticket", "attach", &key, huge.to_str().unwrap()]);
    assert_eq!(
        message,
        "huge.mov is 10.0 MB. Attachments can be up to 10 MB."
    );

    let pdf = scratch_file(scratch.path(), "spec.pdf", b"%PDF-1.7\n");
    let message = refuse(&root, &["ticket", "attach", &key, &pdf]);
    assert_eq!(
        message,
        "spec.pdf can’t be attached. Only images, text files and videos are supported."
    );

    let gone = scratch.path().join("gone.png");
    let message = refuse(&root, &["ticket", "attach", &key, gone.to_str().unwrap()]);
    assert!(message.contains("gone.png"), "{message}");
    let message = refuse(
        &root,
        &["ticket", "attach", &key, scratch.path().to_str().unwrap()],
    );
    assert!(message.contains("folder"), "{message}");

    assert_eq!(read(&root, &key), before);
    assert!(attachments_of(&root, &key).is_empty());
}

#[test]
fn attach_without_its_arguments_says_how_it_is_called() {
    let (_temp, root) = common::new_project("attach-usage", "LC");
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Usage"]));
    let usage = "Usage: longclaw ticket attach <KEY> <FILE> [--name <NAME>] \
                 --agent-id <ID> [--agent-name <NAME>]";
    assert_eq!(refuse(&root, &["ticket", "attach"]), usage);
    assert_eq!(refuse(&root, &["ticket", "attach", &key]), usage);
}

/// LC-206's other agent verb: a doc written for a ticket is recorded where it
/// is, by its own name, attributed — and never copied or touched.
#[test]
fn reference_records_a_doc_where_it_is_and_prints_the_record() {
    let (_temp, root) = common::new_project("reference", "LC");
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Has a spec"]));
    fs::create_dir_all(root.join("docs/specs")).unwrap();
    let spec = root.join("docs/specs/LC-1-round-trip.md");
    fs::write(&spec, "# The round trip\n").unwrap();

    let printed = run(
        &root,
        &[
            "ticket",
            "reference",
            &key,
            spec.to_str().unwrap(),
            "--agent-id",
            "claude-code",
            "--agent-name",
            "Claude Code",
        ],
    );
    let reference = &printed["reference"];
    let id = reference["id"].as_str().expect("an id");
    assert!(id.starts_with("ref_"), "{id}");
    // Inside the project, so stored relative to it: it travels with the repo.
    assert_eq!(reference["path"], "docs/specs/LC-1-round-trip.md");
    assert_eq!(reference["addedBy"]["type"], "agent");
    assert_eq!(reference["addedBy"]["id"], "claude-code");

    let raw = read(&root, &key);
    assert!(raw.contains(&format!("references.{id}.added")), "{raw}");
    assert_eq!(fs::read_to_string(&spec).unwrap(), "# The round trip\n");
    let shown = run(&root, &["ticket", "show", &key]);
    assert_eq!(shown["ticket"]["references"][0]["id"], id);
    assert_eq!(shown["missingReferences"], serde_json::json!([]));
}

#[test]
fn reference_to_a_file_outside_the_project_keeps_its_absolute_path() {
    let (_temp, root) = common::new_project("reference-outside", "LC");
    let scratch = tempfile::tempdir().unwrap();
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Elsewhere"]));
    let flows = scratch_file(scratch.path(), "flows v2.pdf", b"%PDF-1.7\n");

    let printed = run(&root, &["ticket", "reference", &key, &flows]);
    // Any kind of file: a reference is pointed at, not opened or judged.
    let stored = printed["reference"]["path"].as_str().unwrap();
    assert!(Path::new(stored).is_absolute(), "{stored}");
    assert!(stored.ends_with("flows v2.pdf"), "{stored}");
    assert_eq!(printed["reference"]["addedBy"]["type"], "human");
}

#[test]
fn reference_refuses_what_is_not_a_file_and_writes_nothing() {
    let (_temp, root) = common::new_project("reference-refuse", "LC");
    let scratch = tempfile::tempdir().unwrap();
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Refuses"]));
    let before = read(&root, &key);

    let gone = scratch.path().join("gone.md");
    let message = refuse(
        &root,
        &["ticket", "reference", &key, gone.to_str().unwrap()],
    );
    assert!(message.contains("gone.md"), "{message}");
    let message = refuse(
        &root,
        &[
            "ticket",
            "reference",
            &key,
            scratch.path().to_str().unwrap(),
        ],
    );
    assert!(message.contains("folder"), "{message}");
    assert_eq!(read(&root, &key), before);
}

#[test]
fn reference_without_its_arguments_says_how_it_is_called() {
    let (_temp, root) = common::new_project("reference-usage", "LC");
    let key = key_of(&run(&root, &["ticket", "create", "--title", "Usage"]));
    // `cli.reference.usage`.
    let usage = "Usage: longclaw ticket reference <KEY> <PATH> --agent-id <ID> \
                 [--agent-name <NAME>]";
    assert_eq!(refuse(&root, &["ticket", "reference"]), usage);
    assert_eq!(refuse(&root, &["ticket", "reference", &key]), usage);
}

/// `longclaw terminal agent-event` (LC-291a 6.1), driven as an agent's hook
/// drives it: the built binary, the hook's JSON on standard input, and the
/// terminal's environment. Unlike the commands above it is run as a
/// subprocess, because what it must never do — print on standard output, or
/// exit non-zero — is exactly what an agent reads of it.
#[cfg(feature = "terminals")]
mod agent_event {
    use std::io::Write;
    use std::os::unix::net::UnixListener;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Output, Stdio};
    use std::sync::mpsc;
    use std::thread;
    use std::time::Duration;

    use longclaw_terminal_host::protocol::{
        read_frame, write_frame, Agent, AgentEvent, Message, Request, TerminalId,
    };

    /// A stub host: every request it is sent, answered as the host answers
    /// an agent event.
    fn stub(dir: &Path) -> (PathBuf, mpsc::Receiver<Request>) {
        let socket = dir.join("host.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        let (sender, requests) = mpsc::channel();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                while let Ok(Some(frame)) = read_frame(&mut stream) {
                    let request: Request = frame.decode().unwrap();
                    if let Request::AgentEvent { id, .. } = &request {
                        let noted = Message::AgentNoted { id: id.clone() };
                        write_frame(&mut stream, &noted, b"").unwrap();
                    }
                    let _ = sender.send(request);
                }
            }
        });
        (socket, requests)
    }

    fn hook(env: &[(&str, &Path)], input: &str) -> Output {
        let mut command = Command::new(env!("CARGO_BIN_EXE_longclaw"));
        command
            .args(["terminal", "agent-event", "--agent", "claude"])
            .env_remove("LONGCLAW_TERMINAL_ID")
            .env_remove("LONGCLAW_TERMINAL_SOCKET")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (name, value) in env {
            command.env(name, value);
        }
        let mut child = command.spawn().unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.as_bytes())
            .unwrap();
        child.wait_with_output().unwrap()
    }

    const NEEDS_YOU: &str = r#"{"session_id":"s-1","cwd":"/w","hook_event_name":"Notification","message":"Claude needs your permission"}"#;

    #[test]
    fn in_a_longclaw_terminal_a_hook_sends_one_event_and_prints_nothing() {
        let temp = tempfile::Builder::new()
            .prefix("lcae")
            .tempdir_in("/tmp")
            .unwrap();
        let (socket, requests) = stub(temp.path());
        let output = hook(
            &[
                ("LONGCLAW_TERMINAL_ID", Path::new("t4")),
                ("LONGCLAW_TERMINAL_SOCKET", &socket),
            ],
            NEEDS_YOU,
        );
        assert!(output.status.success());
        assert!(output.stdout.is_empty(), "an agent reads a hook's output");
        assert_eq!(
            requests.recv_timeout(Duration::from_secs(5)).unwrap(),
            Request::AgentEvent {
                id: TerminalId("t4".into()),
                agent: Agent::Claude,
                event: AgentEvent::NeedsYou,
                session_id: Some("s-1".into()),
                cwd: Some("/w".into()),
            }
        );
        assert!(
            requests.recv_timeout(Duration::from_millis(200)).is_err(),
            "one message"
        );
    }

    #[test]
    fn outside_a_longclaw_terminal_it_exits_0_silently() {
        let temp = tempfile::Builder::new()
            .prefix("lcae")
            .tempdir_in("/tmp")
            .unwrap();
        let (socket, requests) = stub(temp.path());
        // The socket alone, as a shell started from somewhere else may carry.
        let output = hook(&[("LONGCLAW_TERMINAL_SOCKET", &socket)], NEEDS_YOU);
        assert!(output.status.success());
        assert!(output.stdout.is_empty());
        assert!(output.stderr.is_empty());
        assert!(requests.recv_timeout(Duration::from_millis(300)).is_err());
    }

    #[test]
    fn a_host_that_is_gone_costs_the_agent_nothing() {
        let output = hook(
            &[
                ("LONGCLAW_TERMINAL_ID", Path::new("t1")),
                (
                    "LONGCLAW_TERMINAL_SOCKET",
                    Path::new("/nonexistent/host.sock"),
                ),
            ],
            NEEDS_YOU,
        );
        assert!(output.status.success());
        assert!(output.stdout.is_empty());
        assert!(output.stderr.is_empty());
    }
}
