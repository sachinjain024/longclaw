//! The terminal's commands (LC-291a, spec § IPC), behind the `terminals`
//! feature: create, list, attach (a pane's `Channel`), input, resize, clear,
//! detach, and opening a link a pane was ⌘-clicked on.
//!
//! Each runs its work through `run_off_thread`: a plain Tauri command runs on
//! the main thread, and these wait on the host's socket — or, for the first,
//! on launchd starting the host.

use std::sync::Arc;

use longclaw_terminal_host::agent::default_dir;
use longclaw_terminal_host::protocol::Size;
use tauri::ipc::Channel;
use tauri::State;

use super::client::{launch_with_launchd, CreatedTerminal, HostClient, TerminalSummary};
use super::{link_to_open, TerminalFrame};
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
            default_dir().map(|dir| Arc::new(HostClient::new(dir, Box::new(launch_with_launchd)))),
        )
    }

    fn client(&self) -> AppResult<Arc<HostClient>> {
        self.0.clone().ok_or_else(|| {
            AppError::new(
                ErrorCode::Io,
                "Terminals need a temporary folder of your own, and macOS did not give one.",
                false,
            )
        })
    }
}

#[tauri::command]
pub async fn terminal_create(
    project_id: String,
    state: State<'_, crate::AppState>,
    cols: u16,
    rows: u16,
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
    run_off_thread(move || client.create(Size { cols, rows }, Some(project.root_path.into()))).await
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
    on_frame: Channel<TerminalFrame>,
    terminals: State<'_, Terminals>,
) -> AppResult<u64> {
    let client = terminals.client()?;
    run_off_thread(move || client.attach(&id, Box::new(move |frame| on_frame.send(frame).is_ok())))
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
