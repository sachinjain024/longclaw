mod app_state;
#[cfg(target_os = "macos")]
pub mod bundle_replace;
pub mod cli;
pub mod core;
pub mod engine;
pub mod github;
mod github_client;
pub mod platform;
mod preferences;
#[cfg(target_os = "macos")]
pub mod privileged;
mod registry;
pub mod terminal;
pub mod update;
mod update_plugin;
mod window_launch;
mod window_record;
mod window_state;
mod zoom;

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Instant;

use app_state::AppState;
use core::attachment_scheme::{self, ATTACHMENT_SCHEME};
use core::project::{EstimateSystem, DEFAULT_LABEL_COLOR};
use core::ticket::Property;
use core::{
    AppError, AppResult, CreateTicketRequest, EditTicketRequest, ErrorCode, ProjectReference,
    ProjectSnapshot, RebuildReason, SearchResult, StreamEnvelope, StreamFrame, StreamKind,
    TicketDetail, VisibleUiProbe, WriteResult,
};
use github::StarCount;
use preferences::PreferenceDocument;
use serde::Deserialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};
use update::{UpdatePath, UpdateProgress, UpdateStatus};
use zoom::{Zoom, ZoomIntent};

const PROJECT_EVENT_NAME: &str = "longclaw://project-event";
static PROCESS_STARTED: OnceLock<Instant> = OnceLock::new();

fn tauri_sink(app: &AppHandle) -> Arc<dyn Fn(StreamEnvelope) + Send + Sync + 'static> {
    let app = app.clone();
    Arc::new(move |event| {
        let _ = app.emit(PROJECT_EVENT_NAME, event);
    })
}

#[tauri::command]
fn list_projects(state: State<'_, AppState>) -> Vec<ProjectReference> {
    state.list_projects()
}

#[tauri::command]
fn register_project(root_path: String, state: State<'_, AppState>) -> AppResult<ProjectReference> {
    state.register_project(PathBuf::from(root_path))
}

/// Whether the folder the picker just answered with already holds a project
/// (`screen-specs.md:113-115`). The frontend has no filesystem of its own, so
/// without this it can only find out by trying — `register_project` on a plain
/// folder, or `create_project` on an initialised one — and both find out by
/// failing, after the user has answered questions that were never going to be
/// used (LC-170).
///
/// No `AppState`: this touches the registry not at all and creates nothing. It
/// reads one path and answers, which is why it can be a plain `bool` rather than
/// an `AppResult` — an unreachable folder is a folder with no project in it, and
/// the picker still has a screen to show for that.
///
/// **And no `canonicalize`, unlike every other command that takes a path.** The
/// three that do — `register_project`, `create_project`, `relocate_project` —
/// canonicalize because each one *persists* a root, and ADR 0009 makes the
/// canonical root the thing the registry stores and every later call resolves
/// against. This stores nothing, so there is no root to make canonical. It
/// would also change no answer: `exists()` resolves symlinks and `..` in the
/// syscall, so a canonical path and the picker's own answer agree about whether
/// a file is there. The symlink-escape rejection ADR 0009 requires is likewise
/// not this function's: escapes are checked when a path is resolved *inside* a
/// registered project, and there is no containment boundary here — the folder is
/// whichever one the human just chose in the native picker, and any folder on
/// disk is a legitimate choice.
#[tauri::command]
fn folder_holds_project(root_path: String) -> bool {
    core::storage::holds_project(&PathBuf::from(root_path))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateProjectRequest {
    root_path: String,
    name: String,
    key: String,
    theme: String,
}

#[tauri::command]
fn create_project(
    request: CreateProjectRequest,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.create_project(
        PathBuf::from(request.root_path),
        &request.name,
        &request.key,
        &request.theme,
    )
}

#[tauri::command]
fn relocate_project(
    project_id: String,
    root_path: String,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.relocate_project(&project_id, PathBuf::from(root_path))
}

#[tauri::command]
fn set_project_starred(
    project_id: String,
    starred: bool,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.set_project_starred(&project_id, starred)
}

/// Puts a project row after another, or first when `after_project_id` is absent.
/// Answers with the whole list, because a move renumbers everything between the
/// two ends of it (LC-260j).
#[tauri::command]
fn move_project_after(
    project_id: String,
    after_project_id: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<Vec<ProjectReference>> {
    state.move_project_after(&project_id, after_project_id.as_deref())
}

#[tauri::command]
fn update_project_theme(
    project_id: String,
    theme: String,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.update_project_theme(&project_id, &theme)
}

#[tauri::command]
fn update_project_name(
    project_id: String,
    name: String,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.update_project_name(&project_id, &name)
}

/// Defines a label. `color` is optional so a caller that has no palette yet gets
/// the same default the parser applies to a definition that omits one.
#[tauri::command]
fn add_project_label(
    project_id: String,
    slug: String,
    name: String,
    color: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.add_project_label(
        &project_id,
        &slug,
        &name,
        color.as_deref().unwrap_or(DEFAULT_LABEL_COLOR),
    )
}

/// Renames a label, recolours it, or both. The slug is not editable: tickets
/// store it, so changing it would mean rewriting every ticket that carries it.
#[tauri::command]
fn update_project_label(
    project_id: String,
    slug: String,
    name: Option<String>,
    color: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.update_project_label(&project_id, &slug, name.as_deref(), color.as_deref())
}

/// Removes a definition. Tickets keep the slug and render it as itself.
#[tauri::command]
fn remove_project_label(
    project_id: String,
    slug: String,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.remove_project_label(&project_id, &slug)
}

/// Turns one of the four opt-in properties on or off.
///
/// Off never deletes: every ticket keeps the value it carries, and the project
/// keeps whatever it configured. The same toggle puts it back, which is why
/// this takes no confirmation (`ProjectSettings.tsx`).
#[tauri::command]
fn set_project_property_enabled(
    project_id: String,
    property: String,
    enabled: bool,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.set_property_enabled(&project_id, named_property(&property)?, enabled)
}

/// The width of the approaching window, in days. `0` is legal and empties that
/// rung.
#[tauri::command]
fn set_project_due_window(
    project_id: String,
    attention_days: u32,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.set_attention_days(&project_id, attention_days)
}

/// Moves the project to another estimate system. No stored value is rewritten:
/// one written under the old system is legible again the moment it switches
/// back.
#[tauri::command]
fn set_project_estimate_system(
    project_id: String,
    system: String,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    let system = EstimateSystem::parse(&system).ok_or_else(|| {
        AppError::new(
            ErrorCode::ParseFailed,
            format!(
                "An estimate system is one of {}; found {system:?}",
                EstimateSystem::ALL.map(EstimateSystem::as_str).join(", ")
            ),
            true,
        )
    })?;
    state.set_estimate_system(&project_id, system)
}

/// How long a working day and week are, which is what makes `4h` and `1d`
/// comparable. Both at once, because they are one setting with two halves.
#[tauri::command]
fn set_project_estimate_conversion(
    project_id: String,
    hours_per_day: f64,
    days_per_week: f64,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.set_estimate_conversion(&project_id, hours_per_day, days_per_week)
}

/// The t-shirt scale, whole and in order — the order is what says which size is
/// the bigger.
#[tauri::command]
fn set_project_estimate_scale(
    project_id: String,
    values: Vec<String>,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.set_tshirt_scale(&project_id, &values)
}

/// Defines a type value. The label commands in every respect: tickets store the
/// slug, so nothing here touches a ticket.
#[tauri::command]
fn add_project_type_value(
    project_id: String,
    slug: String,
    name: String,
    color: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.add_type_value(
        &project_id,
        &slug,
        &name,
        color.as_deref().unwrap_or(DEFAULT_LABEL_COLOR),
    )
}

/// Renames a type value, recolours it, or both. The slug is not editable.
#[tauri::command]
fn update_project_type_value(
    project_id: String,
    slug: String,
    name: Option<String>,
    color: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.update_type_value(&project_id, &slug, name.as_deref(), color.as_deref())
}

/// Removes a definition. Tickets keep the slug and render it as itself.
#[tauri::command]
fn remove_project_type_value(
    project_id: String,
    slug: String,
    state: State<'_, AppState>,
) -> AppResult<ProjectReference> {
    state.remove_type_value(&project_id, &slug)
}

/// The property a wire name means, refused rather than guessed at.
fn named_property(name: &str) -> AppResult<Property> {
    Property::parse(name).ok_or_else(|| {
        AppError::new(
            ErrorCode::ParseFailed,
            format!(
                "A property is one of {}; found {name:?}",
                Property::ALL.map(Property::as_str).join(", ")
            ),
            true,
        )
    })
}

#[tauri::command]
fn remove_project(project_id: String, state: State<'_, AppState>) -> AppResult<()> {
    state.remove_project(&project_id)
}

#[tauri::command]
fn open_project(
    project_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<ProjectSnapshot> {
    state.open_snapshot(&project_id, tauri_sink(&app))
}

#[tauri::command]
fn rebuild_index(
    project_id: String,
    reason: RebuildReason,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<ProjectSnapshot> {
    state
        .engine(&project_id, tauri_sink(&app))?
        .request_rebuild(reason)
}

#[tauri::command]
fn search_tickets(
    project_id: String,
    query: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<SearchResult> {
    Ok(state.engine(&project_id, tauri_sink(&app))?.search(&query))
}

#[tauri::command]
fn read_ticket(
    project_id: String,
    ticket_key: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<TicketDetail> {
    state
        .engine(&project_id, tauri_sink(&app))?
        .detail(&ticket_key)
}

/// `Open in editor` from the raw-file view (`screen-specs.md:370`, D-54).
///
/// The webview sends a ticket key, never a path: the path is resolved against
/// the project the app already opened and proven to be inside it, which is what
/// keeps a surface with no filesystem capability from acquiring one by asking.
/// A file the system declines to open is reported rather than passed over — a
/// button that silently did nothing is the failure this state exists to avoid.
#[tauri::command]
fn open_ticket_file(
    project_id: String,
    ticket_key: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let path = state
        .engine(&project_id, tauri_sink(&app))?
        .canonical_ticket_path(&ticket_key)?;
    if platform::macos::open_in_default_app(&path) {
        return Ok(());
    }
    // The message names the file, the context carries the path — the split
    // `AppError::io` makes and ADR 0010 describes. A DTO that read an absolute
    // path back to the human in prose would also be the one thing ADR 0006 says
    // a view-oriented payload does not carry.
    Err(core::AppError::new(
        core::ErrorCode::Io,
        format!(
            "macOS would not open {ticket_key}'s file. Open it from Finder, or \
             set a default application for Markdown files."
        ),
        true,
    )
    .with_context("ticketKey", ticket_key)
    .with_context("path", path.display().to_string()))
}

/// Opens one attachment in its default app, from a file chip or the viewer's
/// **Open** (LC-206).
///
/// The webview names the record's `file`, and Rust holds it to the registry
/// and to the ticket's folder before the system sees a path — the rule
/// `open_ticket_file` follows with a ticket key. A name macOS would run
/// rather than show is refused before it is handed over.
#[tauri::command]
fn open_attachment(
    project_id: String,
    ticket_key: String,
    file: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let path = state
        .engine(&project_id, tauri_sink(&app))?
        .attachment_to_open(&ticket_key, &file)?;
    if platform::macos::open_in_default_app(&path) {
        return Ok(());
    }
    Err(core::AppError::new(
        core::ErrorCode::Io,
        format!(
            "macOS would not open {}. Show it in Finder and open it from there.",
            file_name_of(&file)
        ),
        true,
    )
    .with_context("ticketKey", ticket_key)
    .with_context("path", path.display().to_string()))
}

/// The name a refusal states: the file's own, never the `attachments/` path,
/// which is a detail of the format rather than something the human typed.
fn file_name_of(file: &str) -> &str {
    file.rsplit('/').next().unwrap_or(file)
}

/// Shows one attachment selected in Finder (LC-206) — registered or an orphan,
/// proven inside the ticket's folder.
#[tauri::command]
fn reveal_attachment(
    project_id: String,
    ticket_key: String,
    file: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let path = state
        .engine(&project_id, tauri_sink(&app))?
        .attachment_to_reveal(&ticket_key, &file)?;
    if platform::macos::reveal_in_finder(&path) {
        return Ok(());
    }
    Err(core::AppError::new(
        core::ErrorCode::Io,
        format!(
            "Finder would not show {}. Open {ticket_key}'s attachments folder from Finder instead.",
            file_name_of(&file)
        ),
        true,
    )
    .with_context("ticketKey", ticket_key)
    .with_context("path", path.display().to_string()))
}

/// Whether the `longclaw` command is on `PATH`, and what it points at (LC-233).
///
/// Reads and writes nothing. It is here rather than behind a preference because
/// the answer is a fact about the machine that another process can change — a
/// second copy of the app, or a `sudo ln -s` run by hand — so a remembered one
/// would go stale the moment it mattered.
#[tauri::command]
fn command_line_status() -> platform::command_line::CommandLineStatus {
    platform::command_line::status()
}

/// Puts `longclaw` on `PATH`, once the human has asked for it.
///
/// **The one write this app makes outside a folder the user picked**, which is
/// why it is offered and never silent (LC-233). The webview names no path, the
/// same way it names none to reach the editor through `open_ticket_file`: it
/// asks for the command to be installed and Rust decides where that is and what
/// it is allowed to replace. A write refused for want of rights comes back
/// flagged `escalate`, and the webview answers it with
/// `install_command_line_as_admin` — two commands rather than one, so the
/// webview learns the sheet is coming and can say *waiting for your password*
/// while it is up, which one call answering only at the end could not.
#[tauri::command]
fn install_command_line() -> AppResult<platform::command_line::CommandLineStatus> {
    platform::command_line::install()
}

/// The same install through macOS's administrator password sheet (LC-285r).
///
/// `async` and then the blocking pool, because the answer waits on a person:
/// the prompt itself is dispatched to the main thread, which must be free to
/// draw it. The webview still names no path.
#[tauri::command]
async fn install_command_line_as_admin(
    app: tauri::AppHandle,
) -> AppResult<platform::command_line::CommandLineStatus> {
    run_off_thread(move || platform::command_line::install_as_admin(app)).await
}

/// Whether a newer LongClaw exists ([ADR 0014](../../../docs/adr/0014-one-optional-check-for-a-newer-longclaw.md)).
///
/// The one request this app makes, and it names nothing: no URL crosses the
/// wire, the same way none does for `open_ticket_file` or
/// `install_command_line`. Rust owns the host, the key and the budget.
///
/// `async` and then `spawn_blocking`, because a plain Tauri command runs on the
/// main thread and this one can wait on a socket. `force` is *Check now*; a
/// scheduled check makes at most one request per slot, and a failed one is not
/// retried until the next (D10).
#[tauri::command]
async fn check_for_update(
    force: bool,
    updates: State<'_, Arc<UpdatePath>>,
) -> AppResult<UpdateStatus> {
    let updates = Arc::clone(&updates);
    run_off_thread(move || updates.check(force)).await
}

/// What the pane draws, without asking the network anything.
///
/// Read on every render of the pane and by the sidebar footer, so it must stay
/// free of requests: a pane that is merely open is not a second schedule.
#[tauri::command]
fn update_status(updates: State<'_, Arc<UpdatePath>>) -> UpdateStatus {
    updates.status()
}

/// The first press. Fetches and verifies the pending version, reporting
/// progress on a channel per ADR 0007.
///
/// A failure leaves the installed bundle untouched and keeps no partial file,
/// which is why losing the network halfway costs the download and nothing else.
#[tauri::command]
async fn download_update(
    on_progress: Channel<UpdateProgress>,
    updates: State<'_, Arc<UpdatePath>>,
) -> AppResult<UpdateStatus> {
    let updates = Arc::clone(&updates);
    let version = updates
        .status()
        .available
        .map(|release| release.version)
        .unwrap_or_default();
    let started = version.clone();
    run_off_thread(move || {
        let _ = on_progress.send(UpdateProgress::Started {
            version: started.clone(),
            total: None,
        });
        let outcome = updates.download(&mut |received, total| {
            let _ = on_progress.send(UpdateProgress::Progress { received, total });
        });
        if outcome.is_ok() {
            let _ = on_progress.send(UpdateProgress::Finished { version: started });
        }
        outcome
    })
    .await
}

/// The second press. Refuses while a ticket write is outstanding.
///
/// The frontend disables the button and says why; this is the guarantee, and it
/// reads the count kept around the atomic write seams rather than anything the
/// webview told it (ADR 0009).
#[tauri::command]
async fn install_update(updates: State<'_, Arc<UpdatePath>>) -> AppResult<()> {
    let updates = Arc::clone(&updates);
    run_off_thread(move || updates.install_and_restart(core::storage::writes_in_flight())).await
}

/// The way out when the in-app update cannot finish: the site's download page,
/// in the default browser. The webview names no URL.
#[tauri::command]
fn open_download_page() -> AppResult<()> {
    if update_plugin::open_download_page() {
        return Ok(());
    }
    // Spelled from the constant rather than beside it. The two were written out
    // separately and then drifted from the site: both named a `/download` page
    // that does not exist, so the one way out of a failed update was a 404
    // (LC-265y). A sentence that quotes the URL cannot disagree with it. The
    // Updates pane shows it beside the button as it is (LC-271h,
    // `pane.downloadPage.failed`).
    Err(core::AppError::new(
        core::ErrorCode::Io,
        format!(
            "macOS would not open the download page. Visit {} in your browser.",
            update::DOWNLOAD_PAGE_DISPLAY
        ),
        true,
    ))
}

/// *Full release notes* (LC-271h, D10): the pending release's entry on
/// longclaw.io/changelog, in the default browser. The webview names neither a
/// URL nor a version; the version is the one the last check left pending.
#[tauri::command]
fn open_release_notes(updates: State<'_, Arc<UpdatePath>>) -> AppResult<()> {
    if update_plugin::open_release_notes(&updates.release_notes_url()) {
        return Ok(());
    }
    // Shown beside *Full release notes* as it is (`pane.fullNotes.failed`), and
    // spelled from the constant for the reason `open_download_page` gives.
    Err(core::AppError::new(
        core::ErrorCode::Io,
        format!(
            "macOS would not open the release notes. Visit {} in your browser.",
            update::CHANGELOG_DISPLAY
        ),
        true,
    ))
}

/// Opens the LongClaw repository on GitHub, in the default browser.
///
/// The webview names no URL: it asks for *the repository* and `github.rs` holds
/// the one it means, the shape `open_ticket_file` and `open_download_page`
/// already take (LC-257s).
#[tauri::command]
fn open_repository() -> AppResult<()> {
    if github_client::open_repository() {
        return Ok(());
    }
    Err(core::AppError::new(
        core::ErrorCode::Io,
        // Built from the constant rather than retyped: the address is spelled
        // once in this process, which is the whole point of `github.rs`.
        format!(
            "macOS would not open GitHub. Visit {} in your browser.",
            github::REPOSITORY_URL
                .strip_prefix("https://")
                .unwrap_or(github::REPOSITORY_URL)
        ),
        true,
    ))
}

/// The repository's star count, or nothing at all (LC-257s, ADR 0015).
///
/// **Nothing is an answer here, never an error.** Offline, rate limited,
/// refused by a proxy, or simply asked again inside the same slot: all of them
/// are `None`, the control stays in its no-count state, and no toast is raised.
/// The count is the enhancement; the mark is the control.
///
/// `async` and then `spawn_blocking`, for the reason every update command does
/// it: a plain Tauri command runs on the main thread and this one can wait on a
/// socket.
#[tauri::command]
async fn star_count(stars: State<'_, Arc<StarCount>>) -> AppResult<Option<u64>> {
    let stars = Arc::clone(&stars);
    run_off_thread(move || Ok(stars.fetch())).await
}

/// Runs one blocking call on the blocking pool and awaits its answer.
///
/// Every update command goes through here, so "nothing that draws a frame waits
/// on a socket" is one line rather than a convention four commands remember;
/// so does the command install's password sheet, which waits on a person.
pub(crate) async fn run_off_thread<T, F>(work: F) -> AppResult<T>
where
    F: FnOnce() -> AppResult<T> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| {
            core::AppError::new(
                core::ErrorCode::Internal,
                format!("The background worker did not finish: {error}"),
                true,
            )
        })?
}

#[tauri::command]
fn edit_ticket(
    request: EditTicketRequest,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<WriteResult> {
    state
        .engine(&request.project_id, tauri_sink(&app))?
        .edit_ticket(&request.ticket_key, &request.edit, &request.expected_hash)
}

/// Attaches a pasted or dropped file (LC-206). The bytes arrive as the raw
/// request body rather than as JSON — ten megabytes as an array of numbers is
/// the wrong price for a paste — and the four names travel as headers, each
/// percent-encoded so a file name in any script survives the trip. Async, as
/// every attach is: a plain command runs on the main thread, and copying ten
/// megabytes there would freeze the editor it was pasted into (story 11).
#[tauri::command]
async fn attach_bytes(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<core::AttachedFile> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .and_then(attachment_scheme::percent_decoded)
            .ok_or_else(|| {
                core::AppError::new(
                    core::ErrorCode::Internal,
                    format!("An attach request arrived without a readable {name}"),
                    false,
                )
            })
    };
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(core::AppError::new(
            core::ErrorCode::Internal,
            "An attach request arrived without the file's bytes",
            false,
        ));
    };
    state
        .engine(&header("x-project-id")?, tauri_sink(&app))?
        .attach_bytes(
            &header("x-ticket-key")?,
            bytes,
            &header("x-file-name")?,
            &header("x-expected-hash")?,
        )
}

/// One file the open panel answered with, as the webview may know it: a token
/// for the path, and what the pending row says — its name and its size.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ChosenFile {
    token: String,
    name: String,
    size: u64,
}

/// Raises the system open panel and keeps what it answers with (LC-206):
/// the paths stay here, and the webview is handed a token per file with the
/// name and size its rows say (ADR 0009). Blocking until the human answers,
/// which is why the commands that call it are async and off the main thread.
fn choose_files(
    app: &AppHandle,
    state: &AppState,
    title: String,
    multiple: bool,
) -> Vec<ChosenFile> {
    use tauri_plugin_dialog::DialogExt;
    let panel = app.dialog().file().set_title(title);
    let picked = if multiple {
        panel.blocking_pick_files().unwrap_or_default()
    } else {
        panel.blocking_pick_file().into_iter().collect()
    };
    picked
        .into_iter()
        .filter_map(|file| file.into_path().ok())
        .map(|path| {
            let name = path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("file")
                .to_owned();
            let size = std::fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
            ChosenFile {
                token: state.hold_chosen_file(path),
                name,
                size,
            }
        })
        .collect()
}

/// The open panel the toolbar's Attach button raises (LC-206): files, several
/// at once, titled for the ticket they will land in. An empty list is a
/// cancelled panel.
#[tauri::command]
async fn choose_files_to_attach(
    ticket_key: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<Vec<ChosenFile>> {
    Ok(choose_files(
        &app,
        &state,
        format!("Attach to {ticket_key}"),
        true,
    ))
}

/// The open panel **Add a reference…** raises (LC-206): one file, titled
/// for the ticket (`reference.picker.title`). Empty when cancelled.
#[tauri::command]
async fn choose_reference(
    ticket_key: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<Vec<ChosenFile>> {
    Ok(choose_files(
        &app,
        &state,
        format!("Add a reference to {ticket_key}"),
        false,
    ))
}

/// Records the file a token names as a doc reference: pointed at where it
/// is, never copied or read.
#[tauri::command]
fn add_chosen_reference(
    project_id: String,
    ticket_key: String,
    token: String,
    expected_hash: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<WriteResult> {
    let path = chosen(&state, &token)?;
    state
        .engine(&project_id, tauri_sink(&app))?
        .add_reference(&ticket_key, &path, &expected_hash)
}

/// The path a token names, once.
fn chosen(state: &AppState, token: &str) -> AppResult<PathBuf> {
    state.take_chosen_file(token).ok_or_else(|| {
        core::AppError::new(
            core::ErrorCode::NotFound,
            "That file is no longer chosen. Choose it again.",
            true,
        )
    })
}

/// Opens a doc reference in its default app (LC-206), by the reference's id,
/// held to the rule a file chip is.
#[tauri::command]
fn open_reference(
    project_id: String,
    ticket_key: String,
    reference_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let path = state
        .engine(&project_id, tauri_sink(&app))?
        .reference_to_open(&ticket_key, &reference_id)?;
    hand_to_macos(platform::macos::open_in_default_app(&path), "open", &path)
}

/// Shows a doc reference selected in Finder (LC-206), by the reference's id.
#[tauri::command]
fn reveal_reference(
    project_id: String,
    ticket_key: String,
    reference_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let path = state
        .engine(&project_id, tauri_sink(&app))?
        .reference_to_reveal(&ticket_key, &reference_id)?;
    hand_to_macos(platform::macos::reveal_in_finder(&path), "show", &path)
}

/// What a doc reference's Open and Show in Finder say when macOS declines.
pub(crate) fn hand_to_macos(accepted: bool, verb: &str, path: &Path) -> AppResult<()> {
    if accepted {
        return Ok(());
    }
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default();
    Err(core::AppError::new(
        core::ErrorCode::Io,
        format!("macOS would not {verb} {name}."),
        true,
    )
    .with_context("path", path.display().to_string()))
}

/// Attaches one file the open panel answered with, by its token. Read from
/// where it is, judged by its bytes and copied into the ticket. Async, off the
/// main thread, for the reason `attach_bytes` is.
#[tauri::command]
async fn attach_chosen(
    project_id: String,
    ticket_key: String,
    token: String,
    expected_hash: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<core::AttachedFile> {
    let path = chosen(&state, &token)?;
    state
        .engine(&project_id, tauri_sink(&app))?
        .attach_path(&ticket_key, &path, &expected_hash)
}

/// **Re-attach** on a not-attached row (LC-206): registers an orphan in place.
/// The webview names the file and the hash it read; Rust proves the file is in
/// the ticket's folder and judges its bytes again before writing a record.
/// Async, off the main thread: it reads the whole file again.
#[tauri::command]
async fn reattach_attachment(
    project_id: String,
    ticket_key: String,
    file: String,
    expected_hash: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<WriteResult> {
    state
        .engine(&project_id, tauri_sink(&app))?
        .reattach_attachment(&ticket_key, &file, &expected_hash)
}

#[tauri::command]
fn create_ticket(
    request: CreateTicketRequest,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<WriteResult> {
    state
        .engine(&request.project_id, tauri_sink(&app))?
        .create_ticket(&request.ticket)
}

/// Sends one frame on a typed channel. The channel is the extension point Phase 2
/// PTY output will use, so its failures translate at this seam like any other.
fn send_frame(channel: &Channel<StreamFrame>, frame: StreamFrame) -> AppResult<()> {
    channel.send(frame).map_err(|error| {
        core::AppError::new(
            core::ErrorCode::Internal,
            format!("Sending a stream frame failed: {error}"),
            false,
        )
    })
}

#[tauri::command]
fn stream_probe(on_event: Channel<StreamFrame>) -> AppResult<()> {
    let stream_id = format!("probe-{}", uuid::Uuid::new_v4().simple());
    send_frame(
        &on_event,
        StreamFrame::Started {
            stream_id: stream_id.clone(),
            kind: StreamKind::ArchitectureProbe,
        },
    )?;
    for (sequence, text) in ["ordered ", "binary-safe ", "channel\n"]
        .into_iter()
        .enumerate()
    {
        send_frame(
            &on_event,
            StreamFrame::Chunk {
                stream_id: stream_id.clone(),
                sequence: sequence as u64,
                bytes: text.as_bytes().to_vec(),
            },
        )?;
    }
    send_frame(
        &on_event,
        StreamFrame::Finished {
            stream_id,
            exit_code: 0,
        },
    )
}

/// The device's preferences, as the last process left them (LC-150, LC-151).
///
/// Read once at startup, before the first render: the appearance is stamped on
/// the root and the workspace record is the initial state of a `useState`, so a
/// document that arrives later is a flash of the wrong theme and a board that
/// was on the wrong project for a frame.
#[tauri::command]
fn read_preferences(state: State<'_, AppState>) -> PreferenceDocument {
    state.read_preferences()
}

/// Replaces the document. The webview owns its shape (`preferences.rs`).
#[tauri::command]
fn write_preferences(document: PreferenceDocument, state: State<'_, AppState>) -> AppResult<()> {
    state.write_preferences(document)
}

/// One step of zoom — in, out, or back to actual size (LC-258c).
///
/// The webview names the intent and this decides the level (`zoom.rs`), then
/// answers with it so the webview can remember it. The size is applied to the
/// webview that asked, which in a one-window app is the window.
#[tauri::command]
fn zoom_app(intent: ZoomIntent, webview: tauri::Webview, zoom: State<'_, Zoom>) -> AppResult<u16> {
    zoom.step(intent, |scale| webview.set_zoom(scale))
        .map_err(zoom_failed)
}

/// Puts back the level the last launch remembered, before the first render.
///
/// `None` is a level this build's ladder does not have: nothing is applied, and
/// the webview drops the value rather than keeping one it cannot use.
#[tauri::command]
fn restore_zoom(
    level: u16,
    webview: tauri::Webview,
    zoom: State<'_, Zoom>,
) -> AppResult<Option<u16>> {
    zoom.restore(level, |scale| webview.set_zoom(scale))
        .map_err(zoom_failed)
}

fn zoom_failed(error: tauri::Error) -> core::AppError {
    core::AppError::new(
        core::ErrorCode::Internal,
        format!("The window could not be zoomed: {error}"),
        true,
    )
}

/// The current user's home directory, for tilde-abbreviating paths in the UI.
/// Only the actual home prefix is abbreviated — `/Users/other/...` stays as-is.
#[tauri::command]
fn home_dir(app: AppHandle) -> Option<String> {
    app.path()
        .home_dir()
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
fn report_visible_ui(probe: VisibleUiProbe, app: AppHandle) -> AppResult<()> {
    let json = serde_json::to_string(&probe).map_err(|error| {
        core::AppError::new(
            core::ErrorCode::Internal,
            format!("Serializing visible UI probe failed: {error}"),
            false,
        )
    })?;
    println!("LONGCLAW_LOCAL_DIAGNOSTIC visible_ui_probe={json}");
    if let Some(started) = PROCESS_STARTED.get() {
        println!(
            "LONGCLAW_LOCAL_DIAGNOSTIC startup_to_rendered_ms={:.2}",
            started.elapsed().as_secs_f64() * 1_000.0
        );
    }
    if std::env::var_os("LONGCLAW_EXIT_AFTER_FIRST_PROBE").is_some() {
        app.exit(0);
    }
    Ok(())
}

/// One attachment request, answered (LC-206). Everything that decides the
/// answer is `core::attachment_scheme`; this finds the project the URL names in
/// the registry, so a URL can reach no folder the person did not register.
fn attachment_response(
    app: &AppHandle,
    method: &tauri::http::Method,
    path: &str,
    range: Option<&str>,
) -> tauri::http::Response<Vec<u8>> {
    let served = if method != tauri::http::Method::GET {
        attachment_scheme::method_not_allowed()
    } else {
        match attachment_scheme::parse_request(path) {
            None => attachment_scheme::malformed(),
            Some(request) => match app
                .try_state::<AppState>()
                .and_then(|state| state.find_project(&request.project_id).ok())
            {
                None => attachment_scheme::unknown_project(),
                Some(project) => attachment_scheme::serve(
                    Path::new(&project.root_path),
                    &project.key,
                    &request,
                    range,
                ),
            },
        }
    };
    let mut response = tauri::http::Response::builder().status(served.status);
    for (name, value) in served.headers {
        response = response.header(name, value);
    }
    response.body(served.body).unwrap_or_else(|_| {
        tauri::http::Response::builder()
            .status(500)
            .body(Vec::new())
            .expect("an empty 500 is always a valid response")
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = PROCESS_STARTED.set(Instant::now());
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .register_asynchronous_uri_scheme_protocol(
            ATTACHMENT_SCHEME,
            |context, request, responder| {
                let app = context.app_handle().clone();
                let method = request.method().clone();
                let path = request.uri().path().to_owned();
                let range = request
                    .headers()
                    .get("range")
                    .and_then(|value| value.to_str().ok())
                    .map(str::to_owned);
                // The blocking pool every other file read uses, so a video's
                // run of range requests queues there instead of starting a
                // thread each.
                tauri::async_runtime::spawn_blocking(move || {
                    responder.respond(attachment_response(&app, &method, &path, range.as_deref()));
                });
            },
        )
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            let state = AppState::new(&app_data_dir)?;
            // A build with no bundle to replace, or no key to verify with, has
            // no update path — which is a state the pane reads as `unavailable`
            // and never a reason to refuse to launch (ADR 0014, D10).
            app.manage(Arc::new(UpdatePath::new(
                update_plugin::PluginUpdater::attach(app.handle()),
                Arc::new(update::SystemClock),
                app.package_info().version.to_string(),
            )));
            // The second caller on the same road (LC-257s, ADR 0015). It is
            // managed unconditionally, unlike the update path: a window with no
            // bundle to replace can still open a browser and can still read a
            // public number, and the slot is what keeps it to one request.
            app.manage(Arc::new(StarCount::new(Box::new(github_client::HttpStars))));
            #[cfg(debug_assertions)]
            if let Ok(root) = std::env::var("LONGCLAW_DEV_PROJECT") {
                state.register_project(PathBuf::from(root))?;
            }
            app.manage(state);
            app.manage(Zoom::default());
            // The host client (LC-291a). Always managed: without a folder for
            // the host's socket, each terminal command says so itself.
            app.manage(terminal::commands::Terminals::for_this_user());
            // Where each project's terminals were left (LC-291a 4.1), beside
            // the registry in Application Support.
            app.manage(Arc::new(terminal::store::TerminalStore::load(
                &app_data_dir,
            )));
            // The agents' hooks (LC-291a 6.2): checked and repaired now, off
            // the main thread, and again whenever an agent's settings file
            // changes while the app runs.
            {
                let hooks = Arc::new(terminal::hooks::AgentHooks::for_this_app(&app_data_dir));
                app.manage(hooks.clone());
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    hooks.check();
                    terminal::hooks::watch(hooks, move |rows| {
                        let _ = handle.emit(terminal::hooks::EVENT_NAME, rows);
                    });
                });
            }
            // Whether ⌥ is Alt in a terminal under this keyboard layout
            // (LC-309v), and again whenever the layout changes.
            terminal::option_key::follow(app.handle());
            // Files dropped on a pane, and images pasted into one (LC-309v).
            let images = Arc::new(terminal::files::PastedImages::new(
                &app.path().app_cache_dir()?,
            ));
            app.manage(images.clone());
            std::thread::spawn(move || images.sweep_now());
            let dropped = Arc::new(terminal::files::DroppedFiles::default());
            app.manage(dropped.clone());
            // Tauri installs its default menu on macOS on its own; this is that
            // menu with the zoom items added to View (LC-258c).
            #[cfg(target_os = "macos")]
            {
                let menu = zoom::menu_with_zoom(app.handle())?;
                // ⌘W is the terminal's, and ⌥⌘Q stops them (LC-291a 3.6).
                let menu = terminal::menu::with_terminals(app.handle(), menu)?;
                app.set_menu(menu)?;
            }
            // `main` is `create: false`: built last, once everything its
            // webview calls is managed, at the frame it was left at (LC-279b).
            window_launch::build_main(app, &app_data_dir)?;
            #[cfg(target_os = "macos")]
            for window in app.webview_windows().into_values() {
                let (noted, heard) = (dropped.clone(), dropped.clone());
                let asked = window.with_webview(move |webview| {
                    // SAFETY: `inner` is the window's `WKWebView`, and Tauri
                    // runs this on the main thread.
                    heard.follow(unsafe {
                        platform::pasteboard::follow_drops(webview.inner(), move |paths| {
                            noted.hold(paths);
                        })
                    });
                });
                if asked.is_err() {
                    dropped.follow(false);
                }
            }
            Ok(())
        })
        // Where the window is, written as it moves (LC-279b, D5).
        .on_window_event(window_record::on_window_event)
        .on_menu_event(|app, event| {
            #[cfg(target_os = "macos")]
            terminal::menu::on_menu_event(app, &event);
            zoom::on_menu_event(app, event);
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            register_project,
            folder_holds_project,
            create_project,
            relocate_project,
            set_project_starred,
            move_project_after,
            update_project_theme,
            update_project_name,
            add_project_label,
            update_project_label,
            remove_project_label,
            set_project_property_enabled,
            set_project_due_window,
            set_project_estimate_system,
            set_project_estimate_conversion,
            set_project_estimate_scale,
            add_project_type_value,
            update_project_type_value,
            remove_project_type_value,
            remove_project,
            open_project,
            rebuild_index,
            search_tickets,
            read_ticket,
            open_ticket_file,
            open_attachment,
            reveal_attachment,
            reattach_attachment,
            attach_bytes,
            choose_files_to_attach,
            attach_chosen,
            choose_reference,
            add_chosen_reference,
            open_reference,
            reveal_reference,
            command_line_status,
            install_command_line,
            install_command_line_as_admin,
            edit_ticket,
            create_ticket,
            stream_probe,
            terminal::commands::terminal_create,
            terminal::commands::terminal_list,
            terminal::commands::terminal_resumable,
            terminal::commands::terminal_clear,
            terminal::commands::terminal_attach,
            terminal::commands::terminal_input,
            terminal::commands::terminal_resize,
            terminal::commands::terminal_detach,
            terminal::commands::terminal_open_link,
            terminal::commands::terminal_close,
            terminal::commands::terminal_quit_and_stop,
            terminal::commands::terminal_restart_host,
            terminal::commands::terminal_store_read,
            terminal::commands::terminal_store_write,
            terminal::commands::terminal_show_log,
            terminal::commands::agent_hooks_read,
            terminal::commands::agent_hooks_set,
            terminal::option_key::terminal_option_is_alt,
            terminal::files::terminal_dropped_files,
            terminal::files::terminal_pasted_files,
            terminal::clipboard::terminal_copy,
            terminal::file_links::terminal_find_files,
            terminal::file_links::terminal_open_file,
            report_visible_ui,
            read_preferences,
            write_preferences,
            home_dir,
            open_repository,
            star_count,
            check_for_update,
            update_status,
            download_update,
            install_update,
            open_download_page,
            open_release_notes,
            zoom_app,
            restore_zoom
        ])
        .build(tauri::generate_context!())
        .expect("LongClaw desktop should build")
        // `Exit` is the one event every way of quitting passes through, ⌘Q
        // included, so the window's last place is written there (D5).
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                window_record::on_exit(app);
            }
        });
}

#[cfg(test)]
mod red_trial {
    #[test]
    fn fails_on_purpose() {
        panic!("LC-338m red trial");
    }
}
