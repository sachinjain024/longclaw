//! The terminal's commands (LC-291a, spec § IPC), behind the `terminals`
//! feature: create, list, attach (a pane's `Channel`), input, resize, clear,
//! detach, close, quitting with every terminal stopped, opening a link a
//! pane was ⌘-clicked on, reading and writing the `TerminalStore`, and
//! opening the host's log after a crash.
//!
//! Each that waits on the host or the disk runs its work through
//! `run_off_thread`: a plain Tauri command runs on the main thread, and these
//! wait on the host's socket — or, for the first, on launchd starting the
//! host — or on a file write. `terminal_store_read` only copies memory, so it
//! answers where it is called.

use std::sync::Arc;

use longclaw_terminal_host::agent::default_dir;
use longclaw_terminal_host::protocol::{Size, TerminalId};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::State;

use super::client::{CreatedTerminal, HostClient, NewShell, ResumableTerminal, TerminalSummary};
use super::hooks::{AgentHookRow, AgentHooks, AgentId};
use super::launchd::{boot_out_every_job, LaunchdJobs};
use super::link_to_open;
use super::store::{TerminalStore, TerminalStoreDocument};
use crate::core::{AppError, AppResult, ErrorCode};
use crate::run_off_thread;

/// The app's one host client, managed in `setup`. `None` on a machine with no
/// per-user temporary folder, which leaves the host nowhere for its socket:
/// every command then says so in the app's error shape (ADR 0010), rather
/// than Tauri refusing with a string of its own.
pub struct Terminals(Option<Arc<HostClient>>);

impl Terminals {
    /// The client for the host launchd runs, in its default folder.
    pub fn for_this_user() -> Self {
        Terminals(
            default_dir()
                .map(|dir| Arc::new(HostClient::with_jobs(dir, Box::new(LaunchdJobs::default())))),
        )
    }

    pub(super) fn client(&self) -> AppResult<Arc<HostClient>> {
        self.0.clone().ok_or_else(|| {
            AppError::new(
                ErrorCode::Io,
                "Terminals need a temporary folder of your own, and macOS did not give one.",
                false,
            )
        })
    }
}

/// _New Terminal_ (LC-291a 3.2), and from a ticket (3.7): `ticket` is the
/// key its shell is started for, set in it as `LONGCLAW_TICKET`. `floor` is
/// the highest id number the app's rows and store name (5.1): the new
/// terminal's id is numbered above it, so a fresh host never reissues one.
/// `replaces` is the terminal whose place it takes (6.3), one the host may no
/// longer hold; with `resume`, the host resumes that terminal's agent when it
/// holds a live record for it.
///
/// Its parameters are the webview's `invoke` arguments, one by one, so they
/// stay that many: [`HostClient`] takes them as one [`NewShell`].
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn terminal_create(
    project_id: String,
    state: State<'_, crate::AppState>,
    cols: u16,
    rows: u16,
    ticket: Option<String>,
    floor: Option<u64>,
    replaces: Option<String>,
    resume: Option<bool>,
    terminals: State<'_, Terminals>,
) -> AppResult<CreatedTerminal> {
    let client = terminals.client()?;
    let project = state.find_project(&project_id)?;
    // The registry looks up the stored id, then refreshes it from disk.
    // A different project may now occupy the registered folder.
    if !project.reachable || project.id != project_id {
        return Err(AppError::new(
            ErrorCode::ProjectUnavailable,
            "Locate the project's folder to open a terminal",
            true,
        ));
    }
    let ticket = ticket_for_shell(ticket)?;
    run_off_thread(move || {
        client.create_in_place(NewShell {
            size: Size { cols, rows },
            cwd: Some(project.root_path.into()),
            ticket,
            floor,
            replaces: replaces.map(TerminalId),
            resume: resume.unwrap_or(false),
        })
    })
    .await
}

/// The ticket key `terminal_create` puts in the shell's environment as
/// `LONGCLAW_TICKET` (LC-291a 3.7). It is the one thing that reaches a shell's
/// environment from the webview, so it is held to a key's shape before the
/// host sees it: never a line, never a NUL, never an `=`.
fn ticket_for_shell(ticket: Option<String>) -> AppResult<Option<String>> {
    match ticket {
        Some(key) if !crate::core::storage::valid_ticket_key(&key) => Err(AppError::new(
            ErrorCode::TicketNotFound,
            "A terminal can only be started for a ticket key.",
            false,
        )),
        ticket => Ok(ticket),
    }
}

/// The terminals the host no longer holds whose agent it could resume
/// (LC-291a 6.3): what a crash banner may offer _Resume {agent}_ for.
#[tauri::command]
pub async fn terminal_resumable(
    terminals: State<'_, Terminals>,
) -> AppResult<Vec<ResumableTerminal>> {
    let client = terminals.client()?;
    run_off_thread(move || client.resumable()).await
}

/// Every terminal the host holds, with what its automatic name is made of
/// (LC-291a 3.3). The sidebar asks while it has terminals to name.
#[tauri::command]
pub async fn terminal_list(terminals: State<'_, Terminals>) -> AppResult<Vec<TerminalSummary>> {
    let client = terminals.client()?;
    run_off_thread(move || client.list()).await
}

/// _Clear Terminal_, from the palette or the pane's menu (LC-291a 3.3).
#[tauri::command]
pub async fn terminal_clear(id: String, terminals: State<'_, Terminals>) -> AppResult<()> {
    let client = terminals.client()?;
    run_off_thread(move || client.clear(&id)).await
}

/// ⌘W, the header's Close and the row menu's _Close Terminal_ (LC-291a 3.6):
/// everything on the terminal is stopped. The webview has already asked, when
/// anything was running.
#[tauri::command]
pub async fn terminal_close(id: String, terminals: State<'_, Terminals>) -> AppResult<()> {
    let client = terminals.client()?;
    run_off_thread(move || client.close(&id)).await
}

/// _Quit and Stop All Terminals_ (LC-291a 3.6): every terminal is closed and
/// its processes are gone, the host's launchd job is booted out so nothing
/// restarts it, the `TerminalStore` is emptied (4.2), and the app quits. ⌘Q
/// is the quit that leaves them running. A store that cannot be emptied
/// keeps the app open, with the write's error.
///
/// The job is booted out even when stopping failed: what was asked for is
/// that nothing keeps running, and booting out ends the host, which hangs up
/// every terminal it holds.
#[tauri::command]
pub async fn terminal_quit_and_stop(
    app: tauri::AppHandle,
    terminals: State<'_, Terminals>,
    store: State<'_, Arc<TerminalStore>>,
) -> AppResult<()> {
    let client = terminals.client().ok();
    let stopped = run_off_thread(move || match client {
        Some(client) => client.stop_all(),
        None => Ok(()),
    })
    .await;
    if let Err(error) = &stopped {
        eprintln!("longclaw: stopping the terminals failed, booting the host out: {error:?}");
    }
    // Both of the job's labels (7.1): one not loaded has nothing to boot out.
    let _ = run_off_thread(|| {
        let _ = boot_out_every_job();
        Ok(())
    })
    .await;
    // The terminals were stopped, not left running, so the next launch has
    // none to put back: a stored one the host no longer holds would come
    // back as a fresh shell (4.2), which is what ⌘Q keeps and this does not.
    // If it cannot be emptied, the app stays open and says so (the shared
    // write-error shape, as `life.store.failed`): quitting anyway would bring
    // every stopped terminal back as a fresh shell, unexplained.
    let store = Arc::clone(&store);
    run_off_thread(move || store.write(TerminalStoreDocument::default())).await?;
    app.exit(0);
    Ok(())
}

/// _Restart Terminals_ (LC-291a 7.1; copy deck `life.handover.action`): an
/// update could not hand the terminals to this version's host, so the older
/// host still runs them. This ends that host and every shell in it, and
/// unloads its job; the webview then starts each terminal again, as a new
/// shell in its place, which starts this version's host.
#[tauri::command]
pub async fn terminal_restart_host(terminals: State<'_, Terminals>) -> AppResult<()> {
    let client = terminals.client()?;
    run_off_thread(move || client.restart_host()).await
}

/// Attach the pane whose frames go to `on_frame`, and answer its attachment,
/// for `terminal_detach`. The snapshot is sent before this answers; the
/// stream follows until the shell exits or the pane detaches.
///
/// Each call runs on a worker of its own, so two attaches to one terminal in
/// flight at once could start in either order. The webview never sends
/// those: a pane asks only once the attach before it to that terminal has
/// answered (`terminalSession.ts`), so attachments are numbered, and reach
/// the host, in the order panes asked.
#[tauri::command]
pub async fn terminal_attach(
    id: String,
    on_frame: Channel<InvokeResponseBody>,
    terminals: State<'_, Terminals>,
) -> AppResult<u64> {
    let client = terminals.client()?;
    run_off_thread(move || {
        client.attach(
            &id,
            Box::new(move |frame| {
                frame
                    .into_message()
                    .is_ok_and(|message| on_frame.send(message).is_ok())
            }),
        )
    })
    .await
}

#[tauri::command]
pub async fn terminal_input(
    id: String,
    bytes: Vec<u8>,
    terminals: State<'_, Terminals>,
) -> AppResult<()> {
    let client = terminals.client()?;
    run_off_thread(move || client.input(&id, &bytes)).await
}

#[tauri::command]
pub async fn terminal_resize(
    id: String,
    cols: u16,
    rows: u16,
    terminals: State<'_, Terminals>,
) -> AppResult<()> {
    let client = terminals.client()?;
    run_off_thread(move || client.resize(&id, Size { cols, rows })).await
}

#[tauri::command]
pub async fn terminal_detach(
    id: String,
    attachment: u64,
    terminals: State<'_, Terminals>,
) -> AppResult<()> {
    let client = terminals.client()?;
    run_off_thread(move || {
        client.detach(&id, attachment);
        Ok(())
    })
    .await
}

/// The terminals the app last showed, per project (LC-291a 4.1): read once
/// at launch, before the host is asked which of them it still holds. Read
/// from memory, so it never waits on the disk or wakes the host.
#[tauri::command]
pub fn terminal_store_read(store: State<'_, Arc<TerminalStore>>) -> TerminalStoreDocument {
    store.read()
}

/// Replaces the stored layout with what the sidebar shows now (LC-291a 4.1).
#[tauri::command]
pub async fn terminal_store_write(
    document: TerminalStoreDocument,
    store: State<'_, Arc<TerminalStore>>,
) -> AppResult<()> {
    let store = Arc::clone(&store);
    run_off_thread(move || store.write(document)).await
}

/// The crash banner's _Show Log_ (LC-291a 4.2): the host's log, opened in
/// whatever the human opens a `.log` with (Console, unless they chose
/// otherwise). The log is the host's standard error, kept in Application
/// Support and never sent anywhere.
#[tauri::command]
pub async fn terminal_show_log() -> AppResult<()> {
    let path = longclaw_terminal_host::agent::support_dir()
        .map(|support| support.join(longclaw_terminal_host::agent::LOG))
        .ok_or_else(|| {
            AppError::new(
                ErrorCode::Io,
                "Terminals need a home directory but macOS didn't give anything.",
                false,
            )
        })?;
    run_off_thread(move || {
        crate::hand_to_macos(
            crate::platform::macos::open_in_default_app(&path),
            "open",
            &path,
        )
    })
    .await
}

/// Open a link a pane was ⌘-clicked on in the default browser: only a web
/// address, held to [`link_to_open`] before macOS sees it.
#[tauri::command]
pub async fn terminal_open_link(url: String) -> AppResult<()> {
    let url = link_to_open(&url)?;
    if crate::platform::macos::open_web_url(url) {
        return Ok(());
    }
    Err(AppError::new(
        ErrorCode::Io,
        "macOS would not open that link. Copy it into your browser instead.",
        true,
    )
    .with_context("url", url))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shell_is_given_only_a_ticket_keys_shape() {
        assert_eq!(ticket_for_shell(None).unwrap(), None);
        for key in ["LC-1", "LC-291a", "ABC-12"] {
            assert_eq!(
                ticket_for_shell(Some(key.into())).unwrap().as_deref(),
                Some(key)
            );
        }
        for bad in [
            "LC-1\nX=1",
            "LC-1\0",
            "LC-1=x",
            "lc-1",
            "LC-01",
            "LC-",
            "",
            "LC-1 2",
        ] {
            let refused = ticket_for_shell(Some(bad.into())).unwrap_err();
            assert_eq!(refused.code, ErrorCode::TicketNotFound, "{bad:?}");
            assert_eq!(
                refused.message,
                "A terminal can only be started for a ticket key."
            );
        }
    }
}

/// Settings → Agents (LC-291a 6.2): every agent's hook checked and repaired
/// as the pane opens, and where each stands.
#[tauri::command]
pub async fn agent_hooks_read(hooks: State<'_, Arc<AgentHooks>>) -> AppResult<Vec<AgentHookRow>> {
    let hooks = hooks.inner().clone();
    run_off_thread(move || Ok(hooks.repair())).await
}

/// An agent's switch in Settings → Agents (6.2): on adds its hook, off
/// removes LongClaw's lines and keeps them out.
#[tauri::command]
pub async fn agent_hooks_set(
    agent: AgentId,
    on: bool,
    hooks: State<'_, Arc<AgentHooks>>,
) -> AppResult<Vec<AgentHookRow>> {
    let hooks = hooks.inner().clone();
    run_off_thread(move || hooks.set(agent, on)).await
}
