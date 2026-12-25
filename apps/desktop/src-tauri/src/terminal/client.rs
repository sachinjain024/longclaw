//! The host client (LC-291a, checklist 3.1; spec § Modules, the host client).
//!
//! The app's one way to the terminal host. It finds the host in its folder,
//! starts one when the host is **proven** gone, and gives each attached pane a
//! connection of its own: the pane's frames come in on it, and its input and
//! resizes go out on it. The webview never opens a socket; the commands in
//! `commands.rs` turn a pane's frames into a Tauri `Channel`.
//!
//! **A pane owns its connection.** The host answers a refused request with an
//! `error` on the connection that sent it and nothing at all to one it
//! accepts, so a connection shared between panes could not tell whose input
//! had been refused. A refusal on a pane's own connection belongs to that
//! pane, and is logged: input to a shell that has just ended is refused, and
//! that is not the human's problem.
//!
//! **"Can't tell" is never "gone"** (spec § The host). A host that does not
//! answer but holds its lock is reconnecting: the client says so, and never
//! starts a second one beside it.
//!
//! **An older host is handed over from, once** (LC-291a 7.1; spec § _Updates
//! hand the PTYs over_). The frozen `hello` (`hello.rs`) is all this build
//! says to a host from an older one. When it answers with an older protocol,
//! the client has the jobs start this build's host in receive mode beside it,
//! and waits for that host to answer in this build's protocol. If it never
//! does, the old host keeps every shell, the receiving job is unloaded once
//! launchd says it has ended, and every request this session is refused with
//! [`handover_failed`], which the webview says once in the project column
//! (`life.handover`). Nothing but _Restart Terminals_ ([`HostClient::restart_host`])
//! asks again: this build does not speak an older host's protocol.

use std::collections::HashMap;
use std::io;
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use longclaw_terminal_host::claim::{probe, HostState, SOCKET};
use longclaw_terminal_host::hello::{say_hello, HostHello, HANDOFF_SINCE};
use longclaw_terminal_host::protocol::{
    read_frame, write_frame, Agent, AgentStatus, ErrorCode as HostCode, HostError, Message,
    NewTerminal, Request, Resumable, Size, TerminalId, TerminalInfo, PROTOCOL_VERSION,
};
use serde::Serialize;

use super::file_links::Place;
use super::join::joined;
use super::TerminalFrame;
use crate::core::{AppError, AppResult, ErrorCode};

/// The shell [`HostClient::create_in_place`] asks the host for: a
/// [`NewTerminal`] but for its `cli_dir`, which is the client's to fill with
/// this bundle's folder (LC-291a 15.3), so no caller passes one only to have
/// it replaced.
#[derive(Debug, Clone, PartialEq)]
pub struct NewShell {
    pub size: Size,
    pub cwd: Option<PathBuf>,
    pub ticket: Option<String>,
    pub floor: Option<u64>,
    pub replaces: Option<TerminalId>,
    pub resume: bool,
}

/// How long a host the client started has to answer.
const LAUNCH_PATIENCE: Duration = Duration::from_secs(5);
/// How long a host has to answer `hello` or a request.
const ANSWER_PATIENCE: Duration = Duration::from_secs(5);
/// What `stop` may take besides: the grace before the kill, and the kill.
const STOP_PATIENCE: Duration = Duration::from_secs(5);
/// How long a handover may take before the client stops waiting for it. The
/// two hosts give each step ten seconds (`handoff::PATIENCE`), and the new one
/// ten more to claim the socket.
const HANDOVER_PATIENCE: Duration = Duration::from_secs(30);
/// How often the client looks while a handover runs.
const HANDOVER_POLL: Duration = Duration::from_millis(50);

/// Starts a host in the client's folder: a test's serves one in-process.
pub type Launcher = Box<dyn Fn() -> io::Result<()> + Send + Sync>;

/// The jobs that run the host, as the client drives them (LC-291a 7.1). The
/// app's are launchd's (`launchd.rs`); a test's serve hosts in-process, so no
/// test ever loads a job in the user's own launchd domain.
pub trait HostJobs: Send + Sync {
    /// Start a host, none being there: proven gone.
    fn launch(&self) -> io::Result<()>;
    /// Start this build's host in receive mode beside an older one, to take
    /// its terminals.
    fn start_receiver(&self) -> io::Result<()>;
    /// Whether the receiving host has ended, so unloading its job ends
    /// nothing. Never true of one still running: that one may yet take over.
    fn receiver_ended(&self) -> bool;
    /// The handover failed: unload the receiving job, which has ended.
    fn abandon_receiver(&self);
    /// The handover succeeded: unload the old job, whose host has exited.
    fn handed_over(&self);
    /// _Restart Terminals_: end the running host, and every shell in it, and
    /// unload its job.
    fn retire(&self) -> io::Result<()>;
}

/// A [`Launcher`] as jobs that can only launch: a handover is refused.
struct LaunchOnly(Launcher);

impl HostJobs for LaunchOnly {
    fn launch(&self) -> io::Result<()> {
        (self.0)()
    }
    fn start_receiver(&self) -> io::Result<()> {
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "this client starts no receiving host",
        ))
    }
    fn receiver_ended(&self) -> bool {
        true
    }
    fn abandon_receiver(&self) {}
    fn handed_over(&self) {}
    fn retire(&self) -> io::Result<()> {
        Ok(())
    }
}

/// Whether this session has tried to hand over from an older host.
///
/// - `NotTried` → a try that succeeds stays `NotTried`. One that fails is
///   settled by asking the host on the socket its version (`settle`).
/// - `settle`: a newer build's host → `NotTried`, another version's; this
///   build's, not handing off → `NotTried`, handed over after all; an older
///   one not handing off → `Failed`; no answer or either still handing off →
///   `Unsettled`, reconnecting.
/// - `Unsettled` → the next request that meets an older host only settles
///   again: it starts no receiver.
/// - `Failed` → `NotTried` only by _Restart Terminals_, as is `Unsettled`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Handover {
    NotTried,
    /// A try failed and the host there has not yet said which version it
    /// is: asked again, never tried again (LC-291a 17.2).
    Unsettled,
    /// It failed: the older host keeps its terminals, and is not asked again
    /// until _Restart Terminals_.
    Failed,
}

/// What `hello` found.
enum Greeted {
    /// This build's host, ready for a request.
    Ready(UnixStream),
    /// A host from an older build, speaking this protocol version.
    Older(u32),
}

/// Where a pane's frames go. `false` means nobody is listening any more: the
/// pane's window closed, so its connection is let go.
pub type FrameSink = Box<dyn FnMut(TerminalFrame) -> bool + Send>;

/// A terminal the host has just started.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedTerminal {
    pub id: String,
    pub pid: u32,
    /// The agent resumed in it (LC-291a 6.3): the note after a logout or
    /// reboot names it. `None` for a plain shell.
    pub resumed: Option<Agent>,
}

/// A terminal the host no longer holds whose agent it could resume (LC-291a
/// 6.3): the crash banner offers _Resume {agent}_ for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumableTerminal {
    pub id: String,
    pub agent: Agent,
}

/// One terminal as the sidebar names it (LC-291a 3.3): whether its shell has
/// ended, and what its automatic name is made of.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSummary {
    pub id: String,
    pub exited: bool,
    pub title: Option<String>,
    pub cwd: Option<String>,
    pub command: Option<String>,
    /// Whether anything besides the shell is on it (LC-291a 3.6): ⌘W warns.
    pub running: bool,
    /// The code an ended shell exited with (3.8), when there is one to give.
    pub exit_code: Option<i32>,
    /// The agent its hook last reported on it, and what it is doing (6.2):
    /// the row's and the header's mark, and the rail's count. `None` when no
    /// hook has reported, or the session ended.
    pub agent: Option<TerminalAgent>,
}

/// A terminal's agent as the webview reads it (LC-291a 6.2). The session id
/// stays with the host: only a resume (6.3) names it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalAgent {
    pub agent: Agent,
    /// `None` between a session's start and its first prompt.
    pub status: Option<AgentStatus>,
}

/// One attached pane: the writing half of its connection, behind a lock of its
/// own, so a host slow to read one pane's input never holds up another's.
/// `attachment` tells this pane from a later one on the same terminal, so the
/// old reader's clean-up never removes its successor.
struct Pane {
    attachment: u64,
    writer: Arc<Mutex<UnixStream>>,
}

pub struct HostClient {
    dir: PathBuf,
    jobs: Box<dyn HostJobs>,
    /// Held while a handover runs, so requests that meet the older host at
    /// once wait for one handover rather than starting two.
    handover: Mutex<Handover>,
    /// Held from the probe to the host answering, so two panes opening at
    /// once against a gone host start one host, not two.
    launching: Mutex<()>,
    panes: Arc<Mutex<HashMap<TerminalId, Pane>>>,
    next_attachment: AtomicU64,
}

impl HostClient {
    pub fn new(dir: PathBuf, launch: Launcher) -> Self {
        HostClient::with_jobs(dir, Box::new(LaunchOnly(launch)))
    }

    /// A client whose host runs under `jobs`, which can hand over (7.1).
    pub fn with_jobs(dir: PathBuf, jobs: Box<dyn HostJobs>) -> Self {
        HostClient {
            dir,
            jobs,
            handover: Mutex::new(Handover::NotTried),
            launching: Mutex::new(()),
            panes: Arc::new(Mutex::new(HashMap::new())),
            next_attachment: AtomicU64::new(1),
        }
    }

    /// Start a shell of `size` in `cwd`, the project's root; `ticket` is the
    /// key a ticket's terminal is started for (`LONGCLAW_TICKET`), and its id
    /// is numbered above `t<floor>` (5.1).
    pub fn create(
        &self,
        size: Size,
        cwd: Option<PathBuf>,
        ticket: Option<String>,
        floor: Option<u64>,
    ) -> AppResult<CreatedTerminal> {
        self.create_in_place(NewShell {
            size,
            cwd,
            ticket,
            floor,
            replaces: None,
            resume: false,
        })
    }

    /// [`create`](Self::create), as `new` asks (LC-291a 6.3): in the place
    /// of terminal `new.replaces`, which the host no longer holds, resuming
    /// its agent with `new.resume` when the host holds a live record for it,
    /// and otherwise forgetting the record. The request's `cliDir` is this
    /// bundle's folder, which the client fills itself.
    pub fn create_in_place(&self, new: NewShell) -> AppResult<CreatedTerminal> {
        valid(new.size)?;
        let NewShell {
            size,
            cwd,
            ticket,
            floor,
            replaces,
            resume,
        } = new;
        let new = NewTerminal {
            size,
            cwd,
            // A shell still works without the bundle on PATH.
            cli_dir: std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(Path::to_path_buf)),
            ticket,
            floor,
            replaces,
            resume,
        };
        let mut stream = self.connect()?;
        send(&mut stream, &Request::Create(new), b"")?;
        match answer(&mut stream)? {
            (Message::Created { id, pid, resumed }, _) => Ok(CreatedTerminal {
                id: id.0,
                pid,
                resumed,
            }),
            (Message::Error(error), _) => Err(refused(error)),
            (other, _) => Err(unexpected(&other)),
        }
    }

    /// Every terminal the host holds, with what each is running.
    pub fn list(&self) -> AppResult<Vec<TerminalSummary>> {
        let (terminals, _) = self.terminals()?;
        Ok(terminals
            .into_iter()
            .map(|info| TerminalSummary {
                id: info.id.0,
                exited: info.exited,
                title: info.title,
                cwd: info.cwd.map(|path| path.to_string_lossy().into_owned()),
                command: info.command,
                running: info.running,
                exit_code: info.exit_code,
                agent: info.agent.map(|state| TerminalAgent {
                    agent: state.agent,
                    status: state.status,
                }),
            })
            .collect())
    }

    /// Where terminal `id`'s output comes from, for the file paths in it
    /// (LC-309v 11). `None` when no host holds it, and none is started: this
    /// is asked as the pointer moves.
    pub fn place(&self, id: &str) -> AppResult<Option<Place>> {
        if probe(&self.dir) != HostState::Alive {
            return Ok(None);
        }
        let (terminals, _) = self.terminals()?;
        Ok(terminals
            .into_iter()
            .find(|info| info.id.0 == id)
            .map(|info| Place {
                folder: info.cwd,
                command: info.command,
            }))
    }

    /// The terminals the host no longer holds whose agent it could resume
    /// (LC-291a 6.3).
    pub fn resumable(&self) -> AppResult<Vec<ResumableTerminal>> {
        let (_, resumable) = self.terminals()?;
        Ok(resumable
            .into_iter()
            .map(|one| ResumableTerminal {
                id: one.id.0,
                agent: one.agent,
            })
            .collect())
    }

    /// The host's `list`: the terminals it holds, and the ones it no longer
    /// holds whose agent it could resume.
    fn terminals(&self) -> AppResult<(Vec<TerminalInfo>, Vec<Resumable>)> {
        let mut stream = self.connect()?;
        send(&mut stream, &Request::List, b"")?;
        match answer(&mut stream)? {
            (
                Message::Terminals {
                    terminals,
                    resumable,
                },
                _,
            ) => Ok((terminals, resumable)),
            (Message::Error(error), _) => Err(refused(error)),
            (other, _) => Err(unexpected(&other)),
        }
    }

    /// ⌘W (LC-291a 3.6): hang up everything on terminal `id`, the shell
    /// included, and forget it. A pane attached to it gets the exit next.
    pub fn close(&self, id: &str) -> AppResult<()> {
        let id = TerminalId(id.to_owned());
        let mut stream = self.connect()?;
        send(&mut stream, &Request::Close { id }, b"")?;
        match answer(&mut stream)? {
            (Message::Closed { .. }, _) => Ok(()),
            (Message::Error(error), _) => Err(refused(error)),
            (other, _) => Err(unexpected(&other)),
        }
    }

    /// _Quit and Stop All Terminals_ (3.6): close every terminal and wait for
    /// their processes to go. A host that is not running has nothing to stop,
    /// and is not started to be told so.
    pub fn stop_all(&self) -> AppResult<()> {
        if probe(&self.dir) != HostState::Alive {
            return Ok(());
        }
        let mut stream = self.connect()?;
        // The host answers once every process has gone, after the grace and
        // the kill: more than the usual patience.
        stream
            .set_read_timeout(Some(ANSWER_PATIENCE + STOP_PATIENCE))
            .map_err(io_error)?;
        send(&mut stream, &Request::Stop, b"")?;
        match answer(&mut stream)? {
            (Message::Stopped, _) => Ok(()),
            (Message::Error(error), _) => Err(refused(error)),
            (other, _) => Err(unexpected(&other)),
        }
    }

    /// Attach a pane to terminal `id`: its snapshot reaches `sink` before this
    /// returns, then the live stream follows on a thread of its own until the
    /// shell exits, the pane detaches or `sink` stops listening. A host that
    /// goes first, by crashing or handing over, ends it with
    /// [`TerminalFrame::Lost`] (4.2). A pane that attaches to a terminal
    /// another pane holds takes it over.
    ///
    /// Answers the attachment, which [`HostClient::detach`] names: a detach
    /// that arrives after a newer pane took the terminal over leaves it be.
    /// Attachments are numbered when the attach is asked for, so an older one
    /// that finishes late finds the newer pane in place and leaves it there:
    /// its sink has the snapshot and then nothing, as a pane taken over does.
    pub fn attach(&self, id: &str, mut sink: FrameSink) -> AppResult<u64> {
        let id = TerminalId(id.to_owned());
        let attachment = self.next_attachment.fetch_add(1, Ordering::SeqCst);
        let mut stream = self.connect()?;
        send(&mut stream, &Request::Attach { id: id.clone() }, b"")?;
        let snapshot = match answer(&mut stream)? {
            (Message::Snapshot { size, .. }, bytes) => TerminalFrame::Snapshot {
                cols: size.cols,
                rows: size.rows,
                bytes,
            },
            (Message::Error(error), _) => return Err(refused(error)),
            (other, _) => return Err(unexpected(&other)),
        };
        // The stream has no end the client can wait for: a quiet shell is not
        // a gone host.
        stream.set_read_timeout(None).map_err(io_error)?;
        if !sink(snapshot) {
            return Ok(attachment);
        }

        let writer = stream.try_clone().map_err(io_error)?;
        let pane = Pane {
            attachment,
            writer: Arc::new(Mutex::new(writer)),
        };
        // Whichever pane loses is shut down after the map's lock is let go:
        // its writer may be mid-write to a slow host, and only it should wait.
        let replaced = {
            let mut panes = self.panes.lock().unwrap();
            match panes.get(&id) {
                Some(newer) if newer.attachment > attachment => Err(pane),
                _ => Ok(panes.insert(id.clone(), pane)),
            }
        };
        match replaced {
            Err(_superseded) => {
                let _ = stream.shutdown(Shutdown::Both);
                return Ok(attachment);
            }
            Ok(Some(previous)) => {
                let _ = previous.writer.lock().unwrap().shutdown(Shutdown::Both);
            }
            Ok(None) => {}
        }
        let panes = Arc::clone(&self.panes);
        // The snapshot has gone: what follows it is joined (LC-309v 12).
        let mut sink = joined(sink);
        thread::spawn(move || {
            let ended = stream_frames(&mut stream, &mut sink);
            let _ = stream.shutdown(Shutdown::Both);
            let current = {
                let mut panes = panes.lock().unwrap();
                let current = panes
                    .get(&id)
                    .is_some_and(|pane| pane.attachment == attachment);
                if current {
                    panes.remove(&id);
                }
                current
            };
            // A detach and a newer pane both take the pane out of the map
            // before they close its connection, so a stream that ends while
            // the pane is still the terminal's was closed by the host (4.2).
            if ended == StreamEnd::Closed && current {
                sink(TerminalFrame::Lost);
            }
        });
        Ok(attachment)
    }

    /// Write `bytes` to terminal `id`'s shell, through its pane.
    pub fn input(&self, id: &str, bytes: &[u8]) -> AppResult<()> {
        let id = TerminalId(id.to_owned());
        self.with_pane(&id, |writer| {
            write_frame(writer, &Request::Input { id: id.clone() }, bytes)
        })
    }

    /// Resize terminal `id` to the pane's size.
    pub fn resize(&self, id: &str, size: Size) -> AppResult<()> {
        valid(size)?;
        let id = TerminalId(id.to_owned());
        self.with_pane(&id, |writer| {
            write_frame(
                writer,
                &Request::Resize {
                    id: id.clone(),
                    size,
                },
                b"",
            )
        })
    }

    /// _Clear Terminal_ on terminal `id`, through its pane: a `cleared` frame
    /// comes back on the pane's own stream.
    pub fn clear(&self, id: &str) -> AppResult<()> {
        let id = TerminalId(id.to_owned());
        self.with_pane(&id, |writer| {
            write_frame(writer, &Request::Clear { id: id.clone() }, b"")
        })
    }

    /// Let go of `attachment`, terminal `id`'s pane. The shell runs on in
    /// the host; a pane that attaches again gets its screen back. Detaching
    /// twice, or after another pane took the terminal over, is no error.
    pub fn detach(&self, id: &str, attachment: u64) {
        let id = TerminalId(id.to_owned());
        let pane = {
            let mut panes = self.panes.lock().unwrap();
            match panes.get(&id) {
                Some(pane) if pane.attachment == attachment => panes.remove(&id),
                _ => None,
            }
        };
        if let Some(pane) = pane {
            let mut writer = pane.writer.lock().unwrap();
            let _ = write_frame(&mut *writer, &Request::Detach { id }, b"");
            let _ = writer.shutdown(Shutdown::Both);
        }
    }

    fn with_pane(
        &self,
        id: &TerminalId,
        write: impl FnOnce(&mut UnixStream) -> io::Result<()>,
    ) -> AppResult<()> {
        // The map's lock is let go before the write: only this pane's waits.
        let writer = self
            .panes
            .lock()
            .unwrap()
            .get(id)
            .map(|pane| Arc::clone(&pane.writer))
            .ok_or_else(|| not_attached(id))?;
        let mut writer = writer.lock().unwrap();
        write(&mut writer).map_err(io_error)
    }

    /// _Restart Terminals_ (LC-291a 7.1): after a failed handover, end the
    /// older host and every shell in it, and unload its job, so the next
    /// request starts this build's host. Answers once the old host is gone.
    pub fn restart_host(&self) -> AppResult<()> {
        let mut handover = self.handover.lock().unwrap();
        // Held until the old host is gone (LC-291a 12.1): a request meanwhile
        // that found the socket free would launch this build's host, and the
        // wait below would never see it gone. Taken after `handover`, the
        // order `connect` takes them in: `greet` lets go before `hand_over`.
        let _launching = self.launching.lock().unwrap();
        self.jobs.retire().map_err(|error| {
            AppError::new(
                ErrorCode::Io,
                format!("The terminal host could not be stopped: {error}"),
                true,
            )
        })?;
        let started = Instant::now();
        while probe(&self.dir) != HostState::Gone {
            if started.elapsed() > ANSWER_PATIENCE + STOP_PATIENCE {
                return Err(reconnecting());
            }
            thread::sleep(HANDOVER_POLL);
        }
        *handover = Handover::NotTried;
        Ok(())
    }

    /// A connection to this build's host, said hello on: the one there, or
    /// one this starts when the host is proven gone, or, when an older one
    /// is there, one this hands its terminals to (7.1).
    fn connect(&self) -> AppResult<UnixStream> {
        match self.greet()? {
            Greeted::Ready(stream) => Ok(stream),
            Greeted::Older(host_protocol) => {
                self.hand_over(host_protocol, HANDOVER_PATIENCE)?;
                match self.greet()? {
                    Greeted::Ready(stream) => Ok(stream),
                    Greeted::Older(host_protocol) => Err(handover_failed(host_protocol)),
                }
            }
        }
    }

    /// Say `hello` to the host there, starting one when it is proven gone.
    fn greet(&self) -> AppResult<Greeted> {
        let launching = self.launching.lock().unwrap();
        match probe(&self.dir) {
            HostState::Alive => {}
            HostState::Unreachable => return Err(reconnecting()),
            HostState::Gone => {
                self.jobs.launch().map_err(|error| {
                    AppError::new(
                        ErrorCode::Io,
                        format!("The terminal host could not be started: {error}"),
                        true,
                    )
                })?;
                if !answers_within(&self.dir, LAUNCH_PATIENCE) {
                    return Err(reconnecting());
                }
            }
        }
        drop(launching);
        let mut stream = UnixStream::connect(self.dir.join(SOCKET)).map_err(|_| reconnecting())?;
        stream
            .set_read_timeout(Some(ANSWER_PATIENCE))
            .map_err(io_error)?;
        let hello = say_hello(&mut stream).map_err(|error| match error.kind() {
            io::ErrorKind::InvalidData => AppError::new(
                ErrorCode::Internal,
                format!("The terminal host answered hello out of turn: {error}"),
                false,
            ),
            _ => reconnecting(),
        })?;
        match hello {
            HostHello { handoff: true, .. } => Err(reconnecting()),
            HostHello {
                protocol_version, ..
            } if protocol_version == PROTOCOL_VERSION => Ok(Greeted::Ready(stream)),
            HostHello {
                protocol_version, ..
            } if protocol_version < PROTOCOL_VERSION => Ok(Greeted::Older(protocol_version)),
            HostHello {
                protocol_version, ..
            } => Err(other_version(protocol_version)),
        }
    }

    /// Hand the older host's terminals to this build's, once a session. A
    /// request that met the older host while another was handing over finds
    /// the outcome here.
    fn hand_over(&self, host_protocol: u32, patience: Duration) -> AppResult<()> {
        let mut handover = self.handover.lock().unwrap();
        match *handover {
            Handover::Failed => return Err(handover_failed(host_protocol)),
            Handover::Unsettled => {
                return self.settle(&mut handover, host_protocol, "an earlier try");
            }
            Handover::NotTried => {}
        }
        // What `greet` met may be gone by the time the lock is ours: another
        // request handed over, or _Restart Terminals_ retired the older host
        // while this one waited behind it. With no older host left there is
        // nothing to hand over, and a receiver started now would race the
        // `launch` of the next greeting, which boots it out (LC-291a 12.1).
        // `connect` greets again, and starts or meets this build's host.
        // Only a socket proven gone, or a host answering with this build's
        // version or a newer one, says so: a hello that stalled once proves
        // nothing, and skipping on it would fail the next greeting with the
        // handover never tried (LC-291a 15.2).
        if self.nothing_to_hand_over() {
            return Ok(());
        }
        match self.try_hand_over(host_protocol, patience) {
            Ok(()) => Ok(()),
            Err(why) => self.settle(&mut handover, host_protocol, &why),
        }
    }

    /// After a try that did not see this build's host take over, say what
    /// happened by who is on the socket now (see [`Handover`]). The receiver
    /// cannot say why it gave up: launchd's view of its job is all this side
    /// sees, and it exits 0 whatever happened, since a non-zero exit is
    /// relaunched (`SuccessfulExit = false`).
    fn settle(&self, handover: &mut Handover, host_protocol: u32, why: &str) -> AppResult<()> {
        match self.hello_now() {
            // A newer build's host, behind a hello that stalled at the
            // check: the receiver refuses it (`handoff::receive`), so it
            // keeps its terminals and nothing failed. It is another
            // version's (LC-291a 17.2).
            Some(HostHello {
                protocol_version, ..
            }) if protocol_version > PROTOCOL_VERSION => {
                eprintln!("longclaw: no terminal handover from a newer host: {why}");
                *handover = Handover::NotTried;
                Err(other_version(protocol_version))
            }
            // The receiver took over after the try stopped waiting: handed
            // over. Failing it would offer _Restart Terminals_, which ends
            // the shells it now holds.
            Some(HostHello {
                protocol_version,
                handoff: false,
            }) if protocol_version == PROTOCOL_VERSION => {
                self.jobs.handed_over();
                *handover = Handover::NotTried;
                Ok(())
            }
            Some(HostHello {
                protocol_version,
                handoff: false,
            }) if protocol_version < PROTOCOL_VERSION => {
                eprintln!(
                    "longclaw: the terminal handover failed, leaving every terminal on the previous version: {why}"
                );
                *handover = Handover::Failed;
                Err(handover_failed(host_protocol))
            }
            // No answer or still handing off. The receiver may yet take
            // over after the timeout, and _Restart Terminals_ would end
            // it mid-adoption. Ask again next time.
            _ => {
                eprintln!("longclaw: the terminal handover is still unsettled: {why}");
                *handover = Handover::Unsettled;
                Err(reconnecting())
            }
        }
    }

    fn try_hand_over(&self, host_protocol: u32, patience: Duration) -> Result<(), String> {
        if host_protocol < HANDOFF_SINCE {
            return Err(format!(
                "the running host speaks protocol {host_protocol}, which has no handoff"
            ));
        }
        self.jobs
            .start_receiver()
            .map_err(|error| format!("this version's host could not be started: {error}"))?;
        let started = Instant::now();
        loop {
            if self.serves_this_version() {
                self.jobs.handed_over();
                return Ok(());
            }
            if self.jobs.receiver_ended() {
                // It may have taken over a moment before it was looked at.
                if self.serves_this_version() {
                    self.jobs.handed_over();
                    return Ok(());
                }
                self.jobs.abandon_receiver();
                return Err("this version's host ended without the terminals".to_owned());
            }
            // Never unloaded while it runs: it may yet take over, and
            // unloading it then would end every shell it holds. Left, it
            // takes over or gives up and exits 0 on its own.
            if started.elapsed() > patience {
                return Err("this version's host did not take over in time".to_owned());
            }
            thread::sleep(HANDOVER_POLL);
        }
    }

    /// Whether this build's host is serving the socket now.
    fn serves_this_version(&self) -> bool {
        matches!(
            self.hello_now(),
            Some(HostHello { protocol_version, handoff: false }) if protocol_version == PROTOCOL_VERSION
        )
    }

    /// Whether the older host `greet` met is no longer there to hand over
    /// from. A host that answers is judged by its version: this build's, or
    /// a newer one, which is not handed to an older build (see
    /// [`other_version`]), leaves nothing to hand over, and the next
    /// greeting says which. Only a host that did not answer falls back on
    /// the socket: proven gone, or else tried (LC-291a 15.2). A newer host
    /// behind that stall is tried too, and the receiver refuses it
    /// (`handoff::receive`), leaving it every terminal (17.2).
    fn nothing_to_hand_over(&self) -> bool {
        match self.hello_now() {
            Some(HostHello {
                protocol_version, ..
            }) => protocol_version >= PROTOCOL_VERSION,
            None => probe(&self.dir) == HostState::Gone,
        }
    }

    /// What the host on the socket answers `hello` with now, if one does.
    fn hello_now(&self) -> Option<HostHello> {
        let mut stream = UnixStream::connect(self.dir.join(SOCKET)).ok()?;
        let _ = stream.set_read_timeout(Some(ANSWER_PATIENCE));
        let _ = stream.set_write_timeout(Some(ANSWER_PATIENCE));
        say_hello(&mut stream).ok()
    }
}

/// Why a pane's stream ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StreamEnd {
    /// The shell exited, and the pane was told.
    Exited,
    /// Nobody is listening any more.
    Unheard,
    /// The connection closed with no exit: the host went, or the pane let go.
    Closed,
}

/// Forward a pane's stream to `sink` until the shell exits, the connection
/// ends or nobody is listening, and say which.
fn stream_frames(stream: &mut UnixStream, sink: &mut FrameSink) -> StreamEnd {
    while let Ok(Some(frame)) = read_frame(stream) {
        let frame = match frame.decode::<Message>() {
            Ok(Message::Output { .. }) => TerminalFrame::Output {
                bytes: frame.payload,
                at: now(),
            },
            Ok(Message::Cleared { .. }) => TerminalFrame::Cleared,
            Ok(Message::Exit { code, signal, .. }) => {
                sink(TerminalFrame::Exit { code, signal });
                return StreamEnd::Exited;
            }
            Ok(Message::Error(error)) => {
                eprintln!("longclaw: the terminal host refused a pane's request: {error:?}");
                continue;
            }
            Ok(_) | Err(_) => continue,
        };
        if !sink(frame) {
            return StreamEnd::Unheard;
        }
    }
    StreamEnd::Closed
}

/// Milliseconds since 1970, as JavaScript's `Date.now()` counts them.
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as u64)
}

fn answers_within(dir: &Path, patience: Duration) -> bool {
    let started = Instant::now();
    while started.elapsed() < patience {
        if probe(dir) == HostState::Alive {
            return true;
        }
        thread::sleep(Duration::from_millis(25));
    }
    false
}

fn send(stream: &mut UnixStream, request: &Request, payload: &[u8]) -> AppResult<()> {
    write_frame(stream, request, payload).map_err(|_| reconnecting())
}

/// The host's next frame, as a message. A host that closed or went quiet is
/// one the client cannot reach.
fn answer(stream: &mut UnixStream) -> AppResult<(Message, Vec<u8>)> {
    let frame = read_frame(stream)
        .map_err(|_| reconnecting())?
        .ok_or_else(reconnecting)?;
    let message = frame.decode::<Message>().map_err(|error| {
        AppError::new(
            ErrorCode::Internal,
            format!("The terminal host sent a frame LongClaw cannot read: {error}"),
            false,
        )
    })?;
    Ok((message, frame.payload))
}

fn valid(size: Size) -> AppResult<()> {
    if size.is_valid() {
        return Ok(());
    }
    Err(AppError::new(
        ErrorCode::Internal,
        format!(
            "A terminal is {} to {} cells a side, not {}×{}.",
            Size::RANGE.start(),
            Size::RANGE.end(),
            size.cols,
            size.rows
        ),
        false,
    ))
}

/// A host from a newer build of LongClaw than this one: the app was moved
/// back a version. It outlives the app, so reopening the app does not change
/// it, and a host is never handed back to an older build. An older host is
/// handed over from instead (7.1).
pub(crate) fn other_version(host_protocol: u32) -> AppError {
    AppError::new(
        ErrorCode::UnsupportedVersion,
        "The terminal host running is from another version of LongClaw, and this version cannot use it yet.",
        false,
    )
    .with_context("hostProtocol", host_protocol.to_string())
    .with_context("appProtocol", PROTOCOL_VERSION.to_string())
}

pub(crate) fn reconnecting() -> AppError {
    AppError::new(
        ErrorCode::Io,
        "Reconnecting to the terminal host. Try again in a moment.",
        true,
    )
    .with_context("host", "unreachable")
}

/// An update could not hand the terminals to this build's host (LC-291a 7.1):
/// the older host still has them, running, and this build cannot use it.
/// `handover: failed` is what the webview reads to say so once
/// (`life.handover`) and keep the panes reconnecting.
pub(crate) fn handover_failed(host_protocol: u32) -> AppError {
    AppError::new(
        ErrorCode::UnsupportedVersion,
        "Your terminals are still running on the previous version.",
        false,
    )
    .with_context("handover", "failed")
    .with_context("hostProtocol", host_protocol.to_string())
    .with_context("appProtocol", PROTOCOL_VERSION.to_string())
}

/// A refusal from the host, in the app's error shape (ADR 0010). A host
/// handing over reads as the client's own reconnecting, which is what a
/// `hello` that says `handoff` reads as too.
fn refused(error: HostError) -> AppError {
    let code = match error.code {
        HostCode::HandingOff => return reconnecting(),
        HostCode::UnknownTerminal => ErrorCode::NotFound,
        HostCode::SpawnFailed | HostCode::TerminalIo => ErrorCode::Io,
        HostCode::BadRequest => ErrorCode::Internal,
    };
    let mut app = AppError::new(code, error.message, error.recoverable);
    for (key, value) in error.context {
        app = app.with_context(key, value);
    }
    app
}

pub(crate) fn not_attached(id: &TerminalId) -> AppError {
    AppError::new(
        ErrorCode::NotFound,
        "That terminal is not open in a pane.",
        false,
    )
    .with_context("terminalId", id.0.clone())
}

fn unexpected(message: &Message) -> AppError {
    AppError::new(
        ErrorCode::Internal,
        "The terminal host answered out of turn.",
        false,
    )
    .with_context("answer", format!("{message:?}"))
}

fn io_error(error: io::Error) -> AppError {
    AppError::new(
        ErrorCode::Io,
        format!("The terminal host connection failed: {error}"),
        true,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use std::sync::mpsc;

    use longclaw_terminal_host::claim::claim;
    use longclaw_terminal_host::host::{serve, Options};

    const SIZE: Size = Size { cols: 80, rows: 24 };
    const WAIT: Duration = Duration::from_secs(10);

    /// A fresh folder, short enough for a socket path.
    fn folder() -> PathBuf {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "lchc-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    /// Serves a real host in `dir`, in-process, with `/bin/sh` for a shell.
    fn serve_in(dir: &Path) {
        let dir = dir.to_path_buf();
        let (ready, started) = mpsc::channel();
        thread::spawn(move || {
            let claim = claim(&dir).expect("the folder is ours");
            let options = Options {
                socket: claim.socket.clone(),
                shell: Some(PathBuf::from("/bin/sh")),
                state: dir.clone(),
            };
            ready.send(()).unwrap();
            let _ = serve(&claim.listener, options, Vec::new());
        });
        started.recv().unwrap();
    }

    /// A client whose launcher serves a host and counts how often it ran.
    fn client() -> (HostClient, Arc<AtomicUsize>) {
        let dir = folder();
        let launches = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&launches);
        let served = dir.clone();
        let launch: Launcher = Box::new(move || {
            counted.fetch_add(1, Ordering::SeqCst);
            serve_in(&served);
            Ok(())
        });
        (HostClient::new(dir, launch), launches)
    }

    /// A sink that hands frames to the test.
    fn frame_sink() -> (FrameSink, mpsc::Receiver<TerminalFrame>) {
        let (sender, frames) = mpsc::channel();
        (Box::new(move |frame| sender.send(frame).is_ok()), frames)
    }

    /// Everything the shell printed until `text` appears.
    fn output_until(frames: &mpsc::Receiver<TerminalFrame>, text: &str) -> String {
        let started = Instant::now();
        let mut seen = String::new();
        while !seen.contains(text) {
            let left = WAIT.saturating_sub(started.elapsed());
            match frames.recv_timeout(left) {
                Ok(TerminalFrame::Output { bytes, .. }) => {
                    seen.push_str(&String::from_utf8_lossy(&bytes))
                }
                Ok(other) => panic!("{other:?} before {text:?}; saw {seen:?}"),
                Err(_) => panic!("never saw {text:?}; saw {seen:?}"),
            }
        }
        seen
    }

    #[test]
    fn a_gone_host_is_started_once_and_a_live_one_is_used() {
        let (client, launches) = client();
        client.create(SIZE, None, None, None).unwrap();
        client.create(SIZE, None, None, None).unwrap();
        assert_eq!(launches.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn a_pane_gets_the_snapshot_then_its_shells_output() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        match frames.recv_timeout(WAIT).unwrap() {
            TerminalFrame::Snapshot { cols, rows, .. } => assert_eq!((cols, rows), (80, 24)),
            other => panic!("the first frame was {other:?}"),
        }
        client.input(&terminal.id, b"echo lc-$((40+2))\n").unwrap();
        output_until(&frames, "lc-42");
    }

    #[test]
    fn a_ticket_terminal_has_its_key_in_the_environment() {
        let (client, _) = client();
        let terminal = client
            .create(SIZE, None, Some("LC-291a".into()), None)
            .unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        assert!(matches!(
            frames.recv_timeout(WAIT),
            Ok(TerminalFrame::Snapshot { .. })
        ));
        client
            .input(&terminal.id, b"echo ticket-$((1+1))-$LONGCLAW_TICKET\n")
            .unwrap();
        output_until(&frames, "ticket-2-LC-291a");
    }

    #[test]
    fn a_resize_reaches_the_shell() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        assert!(matches!(
            frames.recv_timeout(WAIT),
            Ok(TerminalFrame::Snapshot { .. })
        ));
        client
            .resize(
                &terminal.id,
                Size {
                    cols: 101,
                    rows: 33,
                },
            )
            .unwrap();
        client
            .input(&terminal.id, b"echo size-$(stty size | tr ' ' x)\n")
            .unwrap();
        output_until(&frames, "size-33x101");
    }

    #[test]
    fn the_exit_is_the_last_frame() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        client.input(&terminal.id, b"exit 3\n").unwrap();
        let started = Instant::now();
        let exit = loop {
            match frames.recv_timeout(WAIT.saturating_sub(started.elapsed())) {
                Ok(TerminalFrame::Exit { code, .. }) => break code,
                Ok(_) => continue,
                Err(_) => panic!("no exit frame"),
            }
        };
        assert_eq!(exit, Some(3));
        assert!(
            frames.recv_timeout(Duration::from_millis(200)).is_err(),
            "nothing follows the exit"
        );
    }

    #[test]
    fn a_detached_shell_keeps_running_and_reattaches_with_its_screen() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, frames) = frame_sink();
        let first = client.attach(&terminal.id, sink).unwrap();
        assert!(matches!(
            frames.recv_timeout(WAIT),
            Ok(TerminalFrame::Snapshot { .. })
        ));
        client
            .input(&terminal.id, b"echo before-$((1+1))\n")
            .unwrap();
        output_until(&frames, "before-2");
        client.detach(&terminal.id, first);
        client.detach(&terminal.id, first);

        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        match frames.recv_timeout(WAIT).unwrap() {
            TerminalFrame::Snapshot { bytes, .. } => {
                assert!(String::from_utf8_lossy(&bytes).contains("before-2"))
            }
            other => panic!("the first frame was {other:?}"),
        }
        client
            .input(&terminal.id, b"echo after-$((2+1))\n")
            .unwrap();
        output_until(&frames, "after-3");
    }

    #[test]
    fn a_late_detach_leaves_the_pane_that_took_over() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, _old) = frame_sink();
        let first = client.attach(&terminal.id, sink).unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        assert!(matches!(
            frames.recv_timeout(WAIT),
            Ok(TerminalFrame::Snapshot { .. })
        ));
        client.detach(&terminal.id, first);
        client
            .input(&terminal.id, b"echo still-$((3+4))\n")
            .unwrap();
        output_until(&frames, "still-7");
    }

    #[test]
    fn an_older_attach_that_finishes_late_leaves_the_newer_pane() {
        let (client, _) = client();
        let client = Arc::new(client);
        let terminal = client.create(SIZE, None, None, None).unwrap();

        // The older pane's attach stops at its snapshot until the newer pane
        // has attached; then it finishes.
        let (reached, at_snapshot) = mpsc::channel();
        let (release, released) = mpsc::channel::<()>();
        let older: FrameSink = Box::new(move |_| {
            let _ = reached.send(());
            let _ = released.recv();
            true
        });
        let late = {
            let client = Arc::clone(&client);
            let id = terminal.id.clone();
            thread::spawn(move || client.attach(&id, older).unwrap())
        };
        at_snapshot.recv_timeout(WAIT).unwrap();

        let (sink, frames) = frame_sink();
        let newer = client.attach(&terminal.id, sink).unwrap();
        assert!(matches!(
            frames.recv_timeout(WAIT),
            Ok(TerminalFrame::Snapshot { .. })
        ));
        release.send(()).unwrap();
        let older = late.join().unwrap();
        assert!(older < newer, "attachments count up in request order");

        client.detach(&terminal.id, older);
        client
            .input(&terminal.id, b"echo newer-$((5+6))\n")
            .unwrap();
        output_until(&frames, "newer-11");
    }

    #[test]
    fn the_list_says_what_each_terminal_is_running_and_where() {
        let (client, _) = client();
        let folder = tempfile::tempdir().unwrap();
        let terminal = client
            .create(SIZE, Some(folder.path().to_path_buf()), None, None)
            .unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        frames.recv_timeout(WAIT).unwrap(); // the snapshot
        client
            .input(&terminal.id, b"echo lc-ready; sleep 30\n")
            .unwrap();
        output_until(&frames, "lc-ready");
        let started = Instant::now();
        let summary = loop {
            let summary = client
                .list()
                .unwrap()
                .into_iter()
                .find(|summary| summary.id == terminal.id)
                .expect("the terminal is listed");
            if summary.command.as_deref() == Some("sleep 30") {
                break summary;
            }
            assert!(started.elapsed() < WAIT, "never saw sleep: {summary:?}");
            thread::sleep(Duration::from_millis(20));
        };
        assert!(!summary.exited);
        // The same, for the file paths in it (LC-309v 11).
        let place = client.place(&terminal.id).unwrap().unwrap();
        assert_eq!(place.command, summary.command);
        assert_eq!(place.folder, summary.cwd.clone().map(PathBuf::from));
        assert!(client.place("t0").unwrap().is_none());
        assert_eq!(
            summary
                .cwd
                .map(|cwd| PathBuf::from(cwd).canonicalize().unwrap()),
            Some(folder.path().canonicalize().unwrap())
        );
    }

    #[test]
    fn clearing_comes_back_on_the_panes_stream() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        frames.recv_timeout(WAIT).unwrap(); // the snapshot
        client.clear(&terminal.id).unwrap();
        let started = Instant::now();
        loop {
            let left = WAIT.saturating_sub(started.elapsed());
            match frames.recv_timeout(left) {
                Ok(TerminalFrame::Cleared) => break,
                Ok(TerminalFrame::Output { .. }) => {}
                other => panic!("expected cleared, got {other:?}"),
            }
        }
    }

    /// The running rule reaches the sidebar's list, and ⌘W closes the
    /// terminal: it leaves the list and its pane's stream ends (3.6).
    #[test]
    fn a_running_terminal_says_so_and_closing_it_ends_its_pane() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        frames.recv_timeout(WAIT).unwrap(); // the snapshot
        let running = || {
            client
                .list()
                .unwrap()
                .into_iter()
                .find(|summary| summary.id == terminal.id)
                .map(|summary| summary.running)
        };
        assert_eq!(running(), Some(false), "an idle shell");
        client
            .input(&terminal.id, b"echo lc-$((4+5)); sleep 30\n")
            .unwrap();
        output_until(&frames, "lc-9");
        let started = Instant::now();
        while running() != Some(true) {
            assert!(started.elapsed() < WAIT, "never running");
            thread::sleep(Duration::from_millis(20));
        }

        client.close(&terminal.id).unwrap();
        assert_eq!(running(), None, "a closed terminal is not listed");
        let started = Instant::now();
        loop {
            match frames.recv_timeout(WAIT.saturating_sub(started.elapsed())) {
                Ok(TerminalFrame::Exit { .. }) => break,
                Ok(_) => {}
                Err(error) => panic!("the pane never saw the exit: {error}"),
            }
        }
        let error = client.close(&terminal.id).unwrap_err();
        assert!(matches!(error.code, ErrorCode::NotFound), "{error:?}");
    }

    #[test]
    fn stopping_every_terminal_leaves_none() {
        let (client, launches) = client();
        client.stop_all().unwrap();
        assert_eq!(
            launches.load(Ordering::SeqCst),
            0,
            "no host is started only to be stopped"
        );
        assert!(client.place("t1").unwrap().is_none());
        assert_eq!(launches.load(Ordering::SeqCst), 0, "nor to find a path");
        client.create(SIZE, None, None, None).unwrap();
        client.create(SIZE, None, None, None).unwrap();
        client.stop_all().unwrap();
        assert!(client.list().unwrap().is_empty());
    }

    #[test]
    fn clearing_a_terminal_no_pane_holds_is_refused() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let error = client.clear(&terminal.id).unwrap_err();
        assert!(matches!(error.code, ErrorCode::NotFound), "{error:?}");
    }

    #[test]
    fn input_to_a_terminal_no_pane_holds_is_refused() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let error = client.input(&terminal.id, b"x").unwrap_err();
        assert!(matches!(error.code, ErrorCode::NotFound), "{error:?}");
    }

    #[test]
    fn attaching_to_an_unknown_terminal_is_the_hosts_refusal() {
        let (client, _) = client();
        let (sink, _frames) = frame_sink();
        let error = client.attach("t999", sink).unwrap_err();
        assert!(matches!(error.code, ErrorCode::NotFound), "{error:?}");
        assert!(!error.recoverable);
    }

    #[test]
    fn a_size_out_of_range_never_reaches_the_host() {
        let (client, launches) = client();
        assert!(client
            .create(Size { cols: 1, rows: 24 }, None, None, None)
            .is_err());
        assert_eq!(launches.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn a_host_that_holds_its_lock_but_does_not_answer_is_never_replaced() {
        let dir = folder();
        // A host that has the folder but no socket in place: alive, as far as
        // anyone can prove, and not answering.
        let held = claim(&dir).expect("the folder is ours");
        std::fs::remove_file(dir.join(SOCKET)).unwrap();
        let launches = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&launches);
        let client = HostClient::new(
            dir,
            Box::new(move || {
                counted.fetch_add(1, Ordering::SeqCst);
                Ok(())
            }),
        );
        let error = client.create(SIZE, None, None, None).unwrap_err();
        assert!(error.recoverable, "{error:?}");
        assert_eq!(
            error.context.get("host").map(String::as_str),
            Some("unreachable")
        );
        assert_eq!(
            launches.load(Ordering::SeqCst),
            0,
            "a second host was started"
        );
        drop(held);
    }

    /// A host that answers one pane's attach with a snapshot and goes when
    /// `crash` is sent, as a crashed one does: its connection closes with no
    /// exit.
    fn host_that_goes_after_the_snapshot(dir: &Path) -> mpsc::Sender<()> {
        let held = claim(dir).expect("the folder is ours");
        let (crash, crashed) = mpsc::channel::<()>();
        thread::spawn(move || {
            let claim = held;
            for connection in claim.listener.incoming() {
                let Ok(mut stream) = connection else { return };
                let Ok(Some(_hello)) = read_frame(&mut stream) else {
                    continue;
                };
                let hello = Message::Hello {
                    protocol_version: PROTOCOL_VERSION,
                    handoff: false,
                };
                write_frame(&mut stream, &hello, b"").unwrap();
                let Ok(Some(frame)) = read_frame(&mut stream) else {
                    continue;
                };
                if let Ok(Request::Attach { id }) = frame.decode::<Request>() {
                    let snapshot = Message::Snapshot { id, size: SIZE };
                    write_frame(&mut stream, &snapshot, b"screen").unwrap();
                    // The crash: the stream closes, and no exit is sent.
                    let _ = crashed.recv();
                    drop(stream);
                    return;
                }
            }
        });
        crash
    }

    #[test]
    fn a_host_that_goes_before_the_shell_ends_the_pane_with_lost() {
        let dir = folder();
        let crash = host_that_goes_after_the_snapshot(&dir);
        let client = HostClient::new(dir, Box::new(|| Ok(())));
        let (sink, frames) = frame_sink();
        client.attach("t1", sink).unwrap();
        crash.send(()).unwrap();
        assert!(matches!(
            frames.recv_timeout(WAIT),
            Ok(TerminalFrame::Snapshot { .. })
        ));
        assert_eq!(frames.recv_timeout(WAIT).unwrap(), TerminalFrame::Lost);
        // The last frame: the pane is let go of, and its input refused.
        assert!(frames.recv_timeout(WAIT).is_err());
        let refused = client.input("t1", b"x").unwrap_err();
        assert_eq!(refused.code, ErrorCode::NotFound);
    }

    #[test]
    fn a_pane_that_lets_go_or_is_taken_over_is_never_told_lost() {
        let (client, _) = client();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        let (sink, detached) = frame_sink();
        let first = client.attach(&terminal.id, sink).unwrap();
        client.detach(&terminal.id, first);
        let (sink, taken) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        let (sink, frames) = frame_sink();
        client.attach(&terminal.id, sink).unwrap();
        assert!(matches!(
            frames.recv_timeout(WAIT),
            Ok(TerminalFrame::Snapshot { .. })
        ));
        for (pane, older) in [("detached", detached), ("taken over", taken)] {
            // Each older pane's frames run out without a `lost`.
            let seen: Vec<_> = older.iter().collect();
            assert!(
                !seen.contains(&TerminalFrame::Lost),
                "the {pane} pane was told lost: {seen:?}"
            );
        }
    }

    /// A host from an older build: it answers `hello` with the version
    /// before this one, holds no lock, and goes when `stop` is sent, leaving
    /// its socket behind refusing connections, as an exited host's does.
    fn older_host(dir: &Path) -> mpsc::Sender<()> {
        older_host_stalling(dir, None)
    }

    /// An older host whose `stall`th hello (from 0), if any, is read and
    /// never answered, as a host busy for longer than a client waits.
    fn older_host_stalling(dir: &Path, stall: Option<usize>) -> mpsc::Sender<()> {
        fake_host(dir, move |nth| {
            stall
                .is_none_or(|stall| stall as u64 != nth)
                .then_some(PROTOCOL_VERSION - 1)
        })
    }

    /// A host that answers its `nth` hello (from 0) with the version
    /// `answer` gives, or, given none, reads it and never answers.
    fn fake_host(
        dir: &Path,
        answer: impl Fn(u64) -> Option<u32> + Send + Sync + 'static,
    ) -> mpsc::Sender<()> {
        fake_host_saying(dir, move |nth| answer(nth).map(|version| (version, false)))
    }

    /// [`fake_host`], whose answer also says whether it is handing off.
    fn fake_host_saying(
        dir: &Path,
        answer: impl Fn(u64) -> Option<(u32, bool)> + Send + Sync + 'static,
    ) -> mpsc::Sender<()> {
        std::fs::create_dir_all(dir).unwrap();
        let answer = Arc::new(answer);
        let hellos = Arc::new(AtomicU64::new(0));
        let listener = std::os::unix::net::UnixListener::bind(dir.join(SOCKET)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let (stop, stopped) = mpsc::channel::<()>();
        thread::spawn(move || loop {
            if stopped.try_recv().is_ok() {
                return;
            }
            match listener.accept() {
                Ok((mut stream, _)) => {
                    stream.set_nonblocking(false).unwrap();
                    let hellos = Arc::clone(&hellos);
                    let answer = Arc::clone(&answer);
                    thread::spawn(move || {
                        while let Ok(Some(frame)) = read_frame(&mut stream) {
                            if let Ok(Request::Hello { .. }) = frame.decode::<Request>() {
                                let nth = hellos.fetch_add(1, Ordering::SeqCst);
                                let Some((protocol_version, handoff)) = answer(nth) else {
                                    thread::sleep(ANSWER_PATIENCE + Duration::from_secs(1));
                                    return;
                                };
                                let hello = Message::Hello {
                                    protocol_version,
                                    handoff,
                                };
                                let _ = write_frame(&mut stream, &hello, b"");
                            }
                        }
                    });
                }
                Err(_) => thread::sleep(Duration::from_millis(5)),
            }
        });
        stop
    }

    enum Receiver {
        TakesOver,
        Ends,
        Running,
    }

    struct FakeJobs {
        dir: PathBuf,
        receiver: Receiver,
        older: Mutex<Option<mpsc::Sender<()>>>,
        asked: Arc<Mutex<Vec<&'static str>>>,
        /// When set, `retire` waits on it once the older host has gone.
        retire_gate: Mutex<Option<mpsc::Receiver<()>>>,
    }

    impl FakeJobs {
        fn note(&self, what: &'static str) {
            self.asked.lock().unwrap().push(what);
        }
        fn end_older(&self) {
            if let Some(stop) = self.older.lock().unwrap().take() {
                let _ = stop.send(());
                // The listener goes on the thread's next turn.
                thread::sleep(Duration::from_millis(50));
            }
        }
    }

    impl HostJobs for FakeJobs {
        fn launch(&self) -> io::Result<()> {
            self.note("launch");
            serve_in(&self.dir);
            Ok(())
        }
        fn start_receiver(&self) -> io::Result<()> {
            self.note("start_receiver");
            if matches!(self.receiver, Receiver::TakesOver) {
                self.end_older();
                serve_in(&self.dir);
            }
            Ok(())
        }
        fn receiver_ended(&self) -> bool {
            matches!(self.receiver, Receiver::Ends)
        }
        fn abandon_receiver(&self) {
            self.note("abandon_receiver");
        }
        fn handed_over(&self) {
            self.note("handed_over");
        }
        fn retire(&self) -> io::Result<()> {
            self.note("retire");
            self.end_older();
            if let Some(gate) = self.retire_gate.lock().unwrap().take() {
                let _ = gate.recv();
            }
            Ok(())
        }
    }

    fn over_an_older_host(receiver: Receiver) -> (HostClient, Arc<Mutex<Vec<&'static str>>>) {
        let (client, asked) = over_an_older_host_gated(receiver, None, None);
        (client, asked)
    }

    /// Over an older host whose receiver never takes over, and whose
    /// `retire` holds on once the host has gone, until the sender is sent.
    fn over_an_older_host_retired_slowly(
    ) -> (HostClient, Arc<Mutex<Vec<&'static str>>>, mpsc::Sender<()>) {
        let (release, gate) = mpsc::channel();
        let (client, asked) = over_an_older_host_gated(Receiver::Ends, Some(gate), None);
        (client, asked, release)
    }

    fn over_an_older_host_gated(
        receiver: Receiver,
        retire_gate: Option<mpsc::Receiver<()>>,
        stall: Option<usize>,
    ) -> (HostClient, Arc<Mutex<Vec<&'static str>>>) {
        let dir = folder();
        let older = older_host_stalling(&dir, stall);
        let asked = Arc::new(Mutex::new(Vec::new()));
        let jobs = FakeJobs {
            dir: dir.clone(),
            receiver,
            older: Mutex::new(Some(older)),
            asked: Arc::clone(&asked),
            retire_gate: Mutex::new(retire_gate),
        };
        (HostClient::with_jobs(dir, Box::new(jobs)), asked)
    }

    #[test]
    fn an_older_host_is_handed_over_from_and_this_versions_host_is_used() {
        let (client, asked) = over_an_older_host(Receiver::TakesOver);
        let terminal = client.create(SIZE, None, None, None).unwrap();
        assert!(client.list().unwrap().iter().any(|t| t.id == terminal.id));
        assert_eq!(*asked.lock().unwrap(), ["start_receiver", "handed_over"]);
    }

    /// LC-291a 15.2: the older host answered `greet`, then stalled on the
    /// hello `hand_over` checks with. A stall is not a host gone: the
    /// handover is tried, and this build's host is used.
    #[test]
    fn an_older_host_that_stalls_once_is_still_handed_over_from() {
        let (client, asked) = over_an_older_host_gated(Receiver::TakesOver, None, Some(1));
        let terminal = client.create(SIZE, None, None, None).unwrap();
        assert!(client.list().unwrap().iter().any(|t| t.id == terminal.id));
        assert_eq!(*asked.lock().unwrap(), ["start_receiver", "handed_over"]);
    }

    /// A newer build's host took the socket between `greet` meeting the
    /// older one and the handover: it is never handed to this older build.
    /// No receiver is started, and the request says the host is another
    /// version's, not that a handover failed.
    #[test]
    fn a_newer_host_met_at_the_handover_is_not_handed_over_from() {
        let dir = folder();
        let host = fake_host(&dir, |nth| {
            Some(if nth == 0 {
                PROTOCOL_VERSION - 1
            } else {
                PROTOCOL_VERSION + 1
            })
        });
        let asked = Arc::new(Mutex::new(Vec::new()));
        let jobs = FakeJobs {
            dir: dir.clone(),
            receiver: Receiver::TakesOver,
            older: Mutex::new(Some(host)),
            asked: Arc::clone(&asked),
            retire_gate: Mutex::new(None),
        };
        let client = HostClient::with_jobs(dir, Box::new(jobs));
        let error = client.list().unwrap_err();
        assert_eq!(error.code, ErrorCode::UnsupportedVersion);
        assert_eq!(error.context.get("handover"), None);
        assert_eq!(
            error.context.get("hostProtocol"),
            Some(&(PROTOCOL_VERSION + 1).to_string())
        );
        assert!(
            asked.lock().unwrap().is_empty(),
            "{:?}",
            asked.lock().unwrap()
        );
        assert_eq!(*client.handover.lock().unwrap(), Handover::NotTried);
    }

    /// LC-291a 17.2: a newer build's host took the socket and its hello
    /// stalled once, at the check, so the handover was tried. Its receiver
    /// refuses the newer host (`handoff::receive`) and ends; the request
    /// says the host is another version's, as above, and nothing is marked
    /// failed: no older host kept any terminal.
    #[test]
    fn a_newer_host_whose_hello_stalls_once_is_another_version_not_a_failed_handover() {
        let dir = folder();
        let host = fake_host(&dir, |nth| match nth {
            0 => Some(PROTOCOL_VERSION - 1),
            1 => None,
            _ => Some(PROTOCOL_VERSION + 1),
        });
        let asked = Arc::new(Mutex::new(Vec::new()));
        let jobs = FakeJobs {
            dir: dir.clone(),
            // The receiver refuses the newer host and ends.
            receiver: Receiver::Ends,
            older: Mutex::new(Some(host)),
            asked: Arc::clone(&asked),
            retire_gate: Mutex::new(None),
        };
        let client = HostClient::with_jobs(dir, Box::new(jobs));
        let error = client.list().unwrap_err();
        assert_eq!(error.code, ErrorCode::UnsupportedVersion);
        assert_eq!(error.context.get("handover"), None, "{error:?}");
        assert_eq!(
            error.context.get("hostProtocol"),
            Some(&(PROTOCOL_VERSION + 1).to_string())
        );
        assert_eq!(*client.handover.lock().unwrap(), Handover::NotTried);
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver"]
        );
    }

    /// LC-291a 17.2, round 1: the try failed and the hello that asks who is
    /// there now stalled too. That proves nothing: it is not said as a
    /// failed handover, whose _Restart Terminals_ would end a newer build's
    /// shells, but as reconnecting, and the next request finds the newer
    /// host for what it is.
    #[test]
    fn a_failed_try_whose_recheck_stalls_is_not_a_failed_handover() {
        let dir = folder();
        // `greet`, the check, and the try's two looks see the older host;
        // the recheck after it stalls; a newer build's host answers after.
        let host = fake_host(&dir, |nth| match nth {
            0..=3 => Some(PROTOCOL_VERSION - 1),
            4 => None,
            _ => Some(PROTOCOL_VERSION + 1),
        });
        let asked = Arc::new(Mutex::new(Vec::new()));
        let jobs = FakeJobs {
            dir: dir.clone(),
            receiver: Receiver::Ends,
            older: Mutex::new(Some(host)),
            asked: Arc::clone(&asked),
            retire_gate: Mutex::new(None),
        };
        let client = HostClient::with_jobs(dir, Box::new(jobs));
        let error = client.list().unwrap_err();
        assert_eq!(error.code, ErrorCode::Io, "{error:?}");
        assert!(error.recoverable);
        assert_eq!(error.context.get("handover"), None);
        assert_eq!(*client.handover.lock().unwrap(), Handover::Unsettled);
        let again = client.list().unwrap_err();
        assert_eq!(again.code, ErrorCode::UnsupportedVersion);
        assert_eq!(again.context.get("handover"), None);
        assert_eq!(
            again.context.get("hostProtocol"),
            Some(&(PROTOCOL_VERSION + 1).to_string())
        );
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver"]
        );
    }

    /// Jobs over a fake host that answers its `nth` hello as `answer`
    /// says.
    fn over_a_host_saying(
        receiver: Receiver,
        answer: impl Fn(u64) -> Option<(u32, bool)> + Send + Sync + 'static,
    ) -> (HostClient, Arc<Mutex<Vec<&'static str>>>) {
        let dir = folder();
        let host = fake_host_saying(&dir, answer);
        let asked = Arc::new(Mutex::new(Vec::new()));
        let jobs = FakeJobs {
            dir: dir.clone(),
            receiver,
            older: Mutex::new(Some(host)),
            asked: Arc::clone(&asked),
            retire_gate: Mutex::new(None),
        };
        (HostClient::with_jobs(dir, Box::new(jobs)), asked)
    }

    /// LC-291a 17.2, round 2: an older host that stalls at each recheck.
    /// The handover is tried once; later requests only ask its version
    /// again, starting no receiver, and once it answers, older, the
    /// handover has failed.
    #[test]
    fn an_unsettled_handover_is_settled_by_asking_again_not_by_trying_again() {
        let older = (PROTOCOL_VERSION - 1, false);
        // The first request's recheck is its 5th hello; the second's, its 7th.
        let (client, asked) = over_a_host_saying(Receiver::Ends, move |nth| {
            (nth != 4 && nth != 6).then_some(older)
        });
        for _ in 0..2 {
            let error = client.list().unwrap_err();
            assert_eq!(error.code, ErrorCode::Io, "{error:?}");
            assert_eq!(*client.handover.lock().unwrap(), Handover::Unsettled);
        }
        let error = client.list().unwrap_err();
        assert_eq!(
            error.context.get("handover").map(String::as_str),
            Some("failed")
        );
        assert_eq!(*client.handover.lock().unwrap(), Handover::Failed);
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver"]
        );
    }

    #[test]
    fn an_older_host_still_handing_off_is_unsettled_until_it_stops() {
        // The first request's recheck sees the older host still handing off.
        let (client, asked) =
            over_a_host_saying(Receiver::Ends, |nth| Some((PROTOCOL_VERSION - 1, nth == 4)));
        let error = client.list().unwrap_err();
        assert_eq!(error.code, ErrorCode::Io, "{error:?}");
        assert!(error.recoverable);
        assert_eq!(error.context.get("handover"), None);

        let again = client.list().unwrap_err();
        assert_eq!(
            again.context.get("handover").map(String::as_str),
            Some("failed")
        );
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver"]
        );
    }

    /// LC-291a 17.2, round 2: the receiver took over just after the try
    /// gave up, so the recheck meets this build's host. That is a handover,
    /// not a failure whose _Restart Terminals_ would end its shells.
    #[test]
    fn a_recheck_that_meets_this_versions_host_is_a_handover() {
        // With no time to wait, the check and one poll see the older host.
        // The receiver is still running when the try times out.
        let (client, asked) = over_a_host_saying(Receiver::Running, |nth| {
            Some(if nth < 2 {
                (PROTOCOL_VERSION - 1, false)
            } else {
                (PROTOCOL_VERSION, false)
            })
        });
        client
            .hand_over(PROTOCOL_VERSION - 1, Duration::ZERO)
            .unwrap();
        assert_eq!(*client.handover.lock().unwrap(), Handover::NotTried);
        assert_eq!(*asked.lock().unwrap(), ["start_receiver", "handed_over"]);
    }

    /// ...and if this build's host is itself handing off, the answer is
    /// not in yet: reconnecting, and asked again next time.
    #[test]
    fn a_recheck_that_meets_this_versions_host_handing_off_is_unsettled() {
        let (client, asked) = over_a_host_saying(Receiver::Ends, |nth| {
            Some(if nth < 3 {
                (PROTOCOL_VERSION - 1, false)
            } else {
                (PROTOCOL_VERSION, true)
            })
        });
        let error = client
            .hand_over(PROTOCOL_VERSION - 1, HANDOVER_PATIENCE)
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Io, "{error:?}");
        assert!(error.recoverable);
        assert_eq!(*client.handover.lock().unwrap(), Handover::Unsettled);
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver"]
        );
    }

    #[test]
    fn a_failed_handover_is_said_once_tried_once_and_leaves_the_older_host() {
        let (client, asked) = over_an_older_host(Receiver::Ends);
        let error = client.list().unwrap_err();
        assert_eq!(error.code, ErrorCode::UnsupportedVersion);
        assert!(!error.recoverable);
        assert_eq!(
            error.context.get("handover").map(String::as_str),
            Some("failed")
        );
        assert_eq!(
            error.context.get("hostProtocol"),
            Some(&(PROTOCOL_VERSION - 1).to_string())
        );
        // Every later request is refused the same way, and none hands over
        // again: the older host keeps its terminals.
        let again = client.create(SIZE, None, None, None).unwrap_err();
        assert_eq!(
            again.context.get("handover").map(String::as_str),
            Some("failed")
        );
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver"]
        );
        assert_eq!(
            probe(&client.dir),
            HostState::Alive,
            "the older host stayed"
        );
    }

    #[test]
    fn restart_terminals_ends_the_older_host_and_starts_this_versions() {
        let (client, asked) = over_an_older_host(Receiver::Ends);
        client.list().unwrap_err();
        client.restart_host().unwrap();
        let terminal = client.create(SIZE, None, None, None).unwrap();
        assert!(client.list().unwrap().iter().any(|t| t.id == terminal.id));
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver", "retire", "launch"]
        );
    }

    /// LC-291a 12.1: a request that met the older host, then waited behind
    /// _Restart Terminals_, finds no older host when it gets the lock. It
    /// starts no receiver, fails nothing, and the next greeting launches this
    /// build's host.
    #[test]
    fn a_request_queued_behind_restart_terminals_starts_no_receiver() {
        let (client, asked) = over_an_older_host(Receiver::Ends);
        client.list().unwrap_err();
        client.restart_host().unwrap();
        // The sidebar's poll, which greeted the older host before the restart.
        client
            .hand_over(PROTOCOL_VERSION - 1, HANDOVER_PATIENCE)
            .unwrap();
        assert_eq!(*client.handover.lock().unwrap(), Handover::NotTried);
        // The webview's list after the restart.
        client.list().unwrap();
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver", "retire", "launch"]
        );
    }

    /// LC-291a 12.1: a request while _Restart Terminals_ waits for the old
    /// host to go launches nothing until it has gone, so the wait sees it
    /// gone, and the request then gets the one host started for it.
    #[test]
    fn a_request_during_restart_terminals_waits_for_the_old_host_to_go() {
        let (client, asked, release) = over_an_older_host_retired_slowly();
        let client = Arc::new(client);
        client.list().unwrap_err();
        let restart = {
            let client = Arc::clone(&client);
            thread::spawn(move || client.restart_host())
        };
        // The older host has gone, and the restart is still in `retire`.
        let started = Instant::now();
        while !asked.lock().unwrap().contains(&"retire") {
            assert!(started.elapsed() < WAIT, "the restart never retired");
            thread::sleep(Duration::from_millis(10));
        }
        let list = {
            let client = Arc::clone(&client);
            thread::spawn(move || client.list().map(drop))
        };
        thread::sleep(Duration::from_millis(200));
        assert!(
            !asked.lock().unwrap().contains(&"launch"),
            "a host was launched while the restart waited for the old one to go"
        );
        release.send(()).unwrap();
        restart.join().unwrap().unwrap();
        list.join().unwrap().unwrap();
        assert_eq!(
            *asked.lock().unwrap(),
            ["start_receiver", "abandon_receiver", "retire", "launch"]
        );
    }

    #[test]
    fn a_client_that_cannot_start_a_receiver_fails_the_handover() {
        let dir = folder();
        let _older = older_host(&dir);
        let client = HostClient::new(dir, Box::new(|| Ok(())));
        let error = client.list().unwrap_err();
        assert_eq!(
            error.context.get("handover").map(String::as_str),
            Some("failed")
        );
    }

    #[test]
    fn a_host_that_cannot_be_started_is_an_error_to_retry() {
        let launch: Launcher = Box::new(|| Err(io::Error::other("no build")));
        let client = HostClient::new(folder(), launch);
        let error = client.create(SIZE, None, None, None).unwrap_err();
        assert!(error.recoverable, "{error:?}");
    }
}
