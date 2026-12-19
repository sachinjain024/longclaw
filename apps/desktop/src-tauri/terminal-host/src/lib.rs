//! LongClaw's terminal host (LC-291a).
//!
//! A standalone process that holds the shells, so that quitting, restarting
//! or updating the app leaves them running. It keeps a screen model per
//! terminal and repaints an attaching client from it. It knows nothing of
//! names, layout or tabs: those stay in the app.
//!
//! Built so far: its socket protocol, PTYs and snapshots (checklist 2.1); the
//! one-host claim, the lock and the peer check (2.2); the handover between
//! builds (2.3); the launchd job that runs it (2.4); and what a terminal is
//! running, and stopping it, for ⌘W and _Quit and Stop All Terminals_ (3.6);
//! and agents' hooks, their records and statuses (6.1: `hook.rs`,
//! `records.rs`); and the frozen `hello` an update relies on (7.1:
//! `hello.rs`).

pub mod agent;
pub mod claim;
pub mod entry;
pub mod foreground;
pub mod handoff;
pub mod hello;
pub mod hook;
pub mod host;
pub mod jobs;
pub mod process;
pub mod protocol;
pub mod pty;
pub mod records;
pub mod snapshot;
