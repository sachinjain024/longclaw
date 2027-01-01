//! The host: shells, their screen models, and the clients attached to them.
//!
//! Each terminal has one reader thread. It reads the PTY, feeds the bytes to
//! the screen model and forwards them to every attached client, all under the
//! terminal's lock. Attaching takes the same lock to render the snapshot and
//! join the subscribers, so a client sees every byte exactly once: inside the
//! snapshot or after it, on the stream.
//!
//! The exit follows the PTY closing. A background job cannot hold it open past
//! the shell: the shell leads the PTY's session, and when it exits macOS
//! revokes the terminal for every process still using it, even one that has
//! left the session (`tests/socket.rs` holds this).
//!
//! Each connection has a writer thread fed by a channel, so a slow client
//! never holds a terminal's lock while its socket drains.
//!
//! A handoff (`handoff.rs`) stops every reader at a [`Gate`] first, so no byte
//! is read from a PTY that the snapshot sent with it does not hold. If the new
//! host fails, the readers carry on where they stopped and no shell notices.
//! A shell the host adopted is not its child: its exit still follows the PTY
//! closing, but its status belongs to launchd, so the exit carries none.
//!
//! Each terminal's agent record (`records.rs`, 6.1) is kept beside the
//! terminals, in the state folder, and listed with its terminal. A new shell
//! given an id takes none of a record left under it, and closing a terminal
//! retires its record whether or not the host still holds the terminal: that
//! is how the app forgets a dead one's.
//!
//! A shell started in the place of one the host no longer holds (6.3) names
//! it as `replaces`. Asked to `resume`, and holding a live record for it, the
//! host starts the new shell in the session's folder, types the agent's
//! resume command into it, and carries the record to the new terminal; the
//! agent is sent nothing else. Otherwise the old record is retired: the
//! person chose a plain shell.

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::File;
use std::io::{self, Read, Write};
use std::mem;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::ExitStatusExt;
use std::path::PathBuf;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use alacritty_terminal::event::{Event, EventListener};
use alacritty_terminal::term::{Config, Osc52, Term};
use alacritty_terminal::vte::ansi::Processor;

use crate::claim::peer_allowed;
use crate::foreground;
use crate::handoff::{self, Adoption, Session, PATIENCE};
use crate::jobs;
use crate::process::ProcessIdentity;
use crate::protocol::{
    read_frame, write_frame, ErrorCode, HostError, Message, NewTerminal, Request, Resumable, Size,
    TerminalId, TerminalInfo, MAX_FRAME, PROTOCOL_VERSION,
};
use crate::pty::{self, Spawn};
use crate::records::{self, Records};
use crate::snapshot::{self, snapshot_within};

/// Lines of scrollback a model keeps, and the most a snapshot carries.
const SCROLLBACK: usize = 10_000;

/// Room in a snapshot frame for the title, which follows the repaint.
const TITLE_ROOM: usize = 64 * 1024;

/// The most a title carries, in a snapshot or a handoff.
const TITLE_CHARS: usize = 1024;

/// How long a handoff waits for a reader to stop. A reader holds the
/// terminal's lock only while it feeds the model one read's worth of bytes.
const PAUSE_PATIENCE: Duration = Duration::from_secs(2);

/// A frame on its way to a client: its header and payload.
type Outgoing = (Message, Vec<u8>);

/// How the host was started.
#[derive(Clone)]
pub struct Options {
    /// The socket path, given to every shell as `LONGCLAW_TERMINAL_SOCKET`.
    pub socket: PathBuf,
    /// Run this instead of the account's login shell. Tests use it, so they
    /// do not depend on whoever's profile is on the machine.
    pub shell: Option<PathBuf>,
    /// The host's own folder, which outlives a reboot: its agent records
    /// (`records.rs`).
    pub state: PathBuf,
}

/// Serve `listener` until it fails, with the terminals another host handed
/// over, if any: they keep their ids, and new ones are numbered after them.
pub fn serve(listener: &UnixListener, options: Options, adopted: Vec<Adoption>) -> io::Result<()> {
    let next_id = adopted
        .iter()
        .filter_map(|adoption| adoption.session.id.0.strip_prefix('t')?.parse::<u64>().ok())
        .max()
        .unwrap_or(0)
        + 1;
    let host = Arc::new(Host {
        lang: pty::lang(),
        records: Mutex::new(Records::open(&options.state)),
        options,
        terminals: Mutex::new(HashMap::new()),
        next_id: AtomicU64::new(next_id),
        next_connection: AtomicU64::new(1),
        handing_off: AtomicBool::new(false),
        endings: Arc::default(),
        #[cfg(test)]
        before_carry: Mutex::new(None),
    });
    for adoption in adopted {
        host.adopt(adoption)?;
    }
    for stream in listener.incoming() {
        let stream = stream?;
        // Only the user the host runs as: the folder is private, and this is
        // the check that does not depend on it.
        if !peer_allowed(&stream) {
            continue;
        }
        let host = Arc::clone(&host);
        thread::spawn(move || host.connection(stream));
    }
    Ok(())
}

struct Host {
    options: Options,
    /// `LANG` for every shell, read once.
    lang: String,
    /// Never held across a write to disk: every keystroke, resize and attach
    /// takes it (LC-291a 15.1).
    terminals: Mutex<HashMap<TerminalId, Arc<Terminal>>>,
    /// Each terminal's agent. When both are needed, `records` is taken
    /// first and `terminals` under it, only for a look-up or to take a
    /// terminal out ([`Host::records_while_held`], [`Host::take_out`]);
    /// nothing takes `records` while holding `terminals`. A terminal leaves
    /// `terminals` and its record is retired in one step under `records`,
    /// so whoever holds `records` sees a terminal either held or gone with
    /// its record, never gone with its record still there.
    records: Mutex<Records>,
    next_id: AtomicU64,
    next_connection: AtomicU64,
    /// Set, under the `terminals` lock, while a handoff runs: no terminal is
    /// created meanwhile, since the new host would never hear of it.
    handing_off: AtomicBool,
    /// The closes whose processes have not all gone yet.
    endings: Arc<Endings>,
    /// What lands in `replace` between starting the new shell and carrying
    /// the resumed record onto it, once: a test's Stop (LC-291a 15.4).
    #[cfg(test)]
    before_carry: BeforeCarry,
}

#[cfg(test)]
type BeforeCarry = Mutex<Option<Box<dyn FnOnce(&Host, &TerminalId) + Send>>>;

/// The closes, a Stop's included, that are still stopping processes, and what
/// they could not stop. A terminal leaves the list before its processes have
/// gone, and the thread seeing to them goes with the host, so whoever ends the
/// host waits for these first (LC-339m): a handoff, and _Stop_, whose answer
/// the app ends it on.
#[derive(Default)]
struct Endings {
    state: Mutex<Ended>,
    changed: Condvar,
}

#[derive(Default)]
struct Ended {
    /// How many closes are not over.
    under_way: usize,
    /// The shells of the closes that left a process running. What is still
    /// so is asked again by whoever wants to know ([`Endings::any_left`]).
    left: Vec<ProcessIdentity>,
}

/// One close, counted until it is dropped.
struct Ending(Arc<Endings>);

impl Endings {
    /// Count a close, before it takes its terminal out of the map: whoever
    /// then finds no terminal there finds the close here.
    fn begin(self: &Arc<Self>) -> Ending {
        self.state.lock().unwrap().under_way += 1;
        Ending(Arc::clone(self))
    }

    /// Wait until no close is under way.
    fn wait(&self) {
        let state = self.state.lock().unwrap();
        drop(
            self.changed
                .wait_while(state, |state| state.under_way > 0)
                .unwrap(),
        );
    }

    /// Whether a process that a close could not stop is running now. One
    /// that has ended since is forgotten, so it is not told for good.
    fn any_left(&self) -> bool {
        let mut state = self.state.lock().unwrap();
        state.left = jobs::not_empty(&state.left);
        !state.left.is_empty()
    }
}

impl Ending {
    /// The close of `shells` is over, and left something running.
    fn left_some(&self, shells: &[ProcessIdentity]) {
        self.0.state.lock().unwrap().left.extend_from_slice(shells);
    }
}

impl Drop for Ending {
    fn drop(&mut self) {
        self.0.state.lock().unwrap().under_way -= 1;
        self.0.changed.notify_all();
    }
}

struct Terminal {
    id: TerminalId,
    shell: ProcessIdentity,
    master: Arc<File>,
    /// The PTY's device, which every process on it has as its terminal
    /// (`jobs.rs`). `None` when it could not be read: nothing is then
    /// running.
    device: Option<u32>,
    gate: Gate,
    state: Mutex<State>,
    /// How many clients are attached, kept equal to `State::subscribers`'s
    /// length. The model answers terminal queries itself only while this is
    /// zero, because an attached client's own terminal answers them.
    attached: Arc<AtomicUsize>,
    /// The last title the shell set, which the header names the terminal by.
    title: Arc<Mutex<Option<String>>>,
    /// Set by the model when the title changes, for the reader to note who
    /// changed it.
    title_set: Arc<AtomicBool>,
    /// The foreground process group when the title was last set: the title
    /// names the terminal only while that group is in front. `None` when it
    /// could not be read, or the title came in a handoff — then it always does.
    /// It is read when the host reads the title, not when the title was
    /// written, and the PTY does not say who wrote it: a shell's title read
    /// after its job has started counts as the job's, and stays until the job
    /// ends or another title is set (LC-338e).
    title_owner: Mutex<Option<libc::pid_t>>,
    /// Answers to terminal queries, written to the PTY once the lock is
    /// released: a shell that is not reading its input must not stall the
    /// reader while it holds the lock.
    answers: Arc<Mutex<Vec<u8>>>,
}

struct State {
    term: Term<Responder>,
    parser: Processor,
    subscribers: Vec<(u64, Sender<Outgoing>)>,
    exit: Option<Message>,
    size: Size,
}

/// The model's event sink: queues answers to queries (cursor position, device
/// attributes) while no client is attached, and keeps the title.
struct Responder {
    attached: Arc<AtomicUsize>,
    title: Arc<Mutex<Option<String>>>,
    title_set: Arc<AtomicBool>,
    answers: Arc<Mutex<Vec<u8>>>,
}

impl EventListener for Responder {
    fn send_event(&self, event: Event) {
        match event {
            Event::PtyWrite(text) if self.attached.load(Ordering::SeqCst) == 0 => {
                self.answers
                    .lock()
                    .unwrap()
                    .extend_from_slice(text.as_bytes());
            }
            Event::Title(title) => {
                *self.title.lock().unwrap() = Some(title);
                self.title_set.store(true, Ordering::SeqCst);
            }
            Event::ResetTitle => {
                *self.title.lock().unwrap() = None;
                self.title_set.store(true, Ordering::SeqCst);
            }
            _ => {}
        }
    }
}

/// The process on the far side of a terminal's PTY.
enum ShellProcess {
    /// Started here, so its status can be collected.
    Child(Child),
    /// Handed over by another host.
    Adopted,
}

/// Where a handoff stops a terminal's reader, and starts it again.
///
/// The reader waits in `poll` on the PTY and on a pipe; a byte on the pipe
/// sends it to the gate, where it reports `Paused` and waits to be resumed.
/// Stopping at the gate rather than taking the terminal's lock matters: a
/// reader blocked on the lock has already read bytes the snapshot would miss.
struct Gate {
    wake: OwnedFd,
    waker: OwnedFd,
    phase: Mutex<Phase>,
    changed: Condvar,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    Running,
    Pausing,
    Paused,
    /// The reader saw the PTY close.
    Ended,
}

/// How asking a reader to stop came out.
#[derive(Debug, PartialEq, Eq)]
enum Pause {
    Paused,
    /// The shell had already gone.
    Ended,
    /// The reader did not stop in time; it carries on.
    TimedOut,
}

impl Gate {
    fn new() -> io::Result<Gate> {
        let mut fds = [0; 2];
        // SAFETY: fds has room for the two descriptors pipe writes.
        if unsafe { libc::pipe(fds.as_mut_ptr()) } != 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: pipe returned two new descriptors, owned from here.
        let (wake, waker) = unsafe { (OwnedFd::from_raw_fd(fds[0]), OwnedFd::from_raw_fd(fds[1])) };
        for fd in [&wake, &waker] {
            // SAFETY: valid descriptors. Close-on-exec, so no shell inherits
            // them; non-blocking, so draining and waking never stall.
            unsafe {
                libc::fcntl(fd.as_raw_fd(), libc::F_SETFD, libc::FD_CLOEXEC);
                libc::fcntl(fd.as_raw_fd(), libc::F_SETFL, libc::O_NONBLOCK);
            }
        }
        Ok(Gate {
            wake,
            waker,
            phase: Mutex::new(Phase::Running),
            changed: Condvar::new(),
        })
    }

    /// From the handoff: stop the reader and wait until it has.
    fn pause(&self) -> Pause {
        let mut phase = self.phase.lock().unwrap();
        if *phase == Phase::Ended {
            return Pause::Ended;
        }
        *phase = Phase::Pausing;
        // SAFETY: a valid descriptor and a one-byte buffer. A full pipe
        // already holds a wake, so a failed write loses nothing.
        unsafe { libc::write(self.waker.as_raw_fd(), b"p".as_ptr().cast(), 1) };
        let (mut phase, _) = self
            .changed
            .wait_timeout_while(phase, PAUSE_PATIENCE, |phase| *phase == Phase::Pausing)
            .unwrap();
        match *phase {
            Phase::Paused => Pause::Paused,
            Phase::Ended => Pause::Ended,
            _ => {
                *phase = Phase::Running;
                Pause::TimedOut
            }
        }
    }

    /// From the handoff, when it failed: let the reader carry on.
    fn resume(&self) {
        let mut phase = self.phase.lock().unwrap();
        if *phase == Phase::Paused {
            *phase = Phase::Running;
            self.changed.notify_all();
        }
    }

    /// From the reader, woken by the pipe: stop here if asked to.
    fn stop_here(&self) {
        let mut drain = [0u8; 64];
        // SAFETY: a valid non-blocking descriptor and a buffer of that size.
        while unsafe {
            libc::read(
                self.wake.as_raw_fd(),
                drain.as_mut_ptr().cast(),
                drain.len(),
            )
        } > 0
        {}
        let mut phase = self.phase.lock().unwrap();
        if *phase != Phase::Pausing {
            return;
        }
        *phase = Phase::Paused;
        self.changed.notify_all();
        let _phase = self
            .changed
            .wait_while(phase, |phase| *phase == Phase::Paused)
            .unwrap();
    }

    /// From the reader: the PTY has closed.
    fn end(&self) {
        *self.phase.lock().unwrap() = Phase::Ended;
        self.changed.notify_all();
    }
}

impl Host {
    fn connection(self: Arc<Self>, stream: UnixStream) {
        let connection = self.next_connection.fetch_add(1, Ordering::SeqCst);
        let (sender, receiver) = mpsc::channel::<Outgoing>();
        let Ok(mut writer) = stream.try_clone() else {
            return;
        };
        let writing = thread::spawn(move || {
            for (message, payload) in receiver {
                if write_frame(&mut writer, &message, &payload).is_err() {
                    break;
                }
            }
        });

        let mut reader = stream;
        let mut attached: Vec<Arc<Terminal>> = Vec::new();
        let mut handoff = false;
        while let Ok(Some(frame)) = read_frame(&mut reader) {
            let outcome = frame
                .decode::<Request>()
                .map_err(|error| HostError::new(ErrorCode::BadRequest, error.to_string()))
                .and_then(|request| match request {
                    Request::Handoff => {
                        handoff = true;
                        Ok(())
                    }
                    request => {
                        self.request(request, frame.payload, connection, &sender, &mut attached)
                    }
                });
            if let Err(error) = outcome {
                let _ = sender.send((Message::Error(error), Vec::new()));
            }
            if handoff {
                break;
            }
        }
        // The client is gone, or is the new host: leave every terminal it was
        // attached to, which drops the last senders and ends the writer.
        for terminal in attached {
            if !handoff && handoff::sabotage("close-on-disconnect") {
                // `probe:terminal --self-test`: the shell goes with the app
                // that quit, as a terminal the app owned would.
                close_master(&terminal.master);
            }
            terminal.detach(connection);
        }
        drop(sender);
        let _ = writing.join();
        // The writer has drained, so the handoff has the socket to itself.
        if handoff {
            self.hand_off(reader);
        }
    }

    /// Hand every live terminal to the new host on `stream`, then exit. On
    /// any failure, take them all back and carry on.
    fn hand_off(&self, mut stream: UnixStream) {
        let terminals: Vec<Arc<Terminal>> = {
            let terminals = self.terminals.lock().unwrap();
            if self.handing_off.swap(true, Ordering::SeqCst) {
                return;
            }
            terminals.values().cloned().collect()
        };
        // No close starts from here on, and this host exits at the end. What
        // a close could not stop does not hold the handoff up, since it would
        // keep an update out for as long as it ran. The new host is not told
        // of it.
        self.endings.wait();
        let mut paused = Vec::new();
        let mut outcome = Ok(());
        for terminal in terminals {
            match terminal.gate.pause() {
                Pause::Paused => paused.push(terminal),
                Pause::Ended => {}
                Pause::TimedOut => {
                    outcome = Err(io::Error::other(format!(
                        "terminal {} did not stop for the handoff",
                        terminal.id
                    )));
                    break;
                }
            }
        }
        let outcome = outcome.and_then(|()| send_terminals(&mut stream, &paused));
        match outcome {
            // The new host has every PTY. Exiting lets go of the lock it is
            // waiting for; nothing here may touch a shell again.
            Ok(()) => std::process::exit(0),
            Err(error) => {
                eprintln!(
                    "longclaw-terminal-host: the handoff failed, keeping every terminal: {error}"
                );
                for terminal in &paused {
                    terminal.gate.resume();
                }
                self.handing_off.store(false, Ordering::SeqCst);
            }
        }
    }

    fn request(
        self: &Arc<Self>,
        request: Request,
        payload: Vec<u8>,
        connection: u64,
        sender: &Sender<Outgoing>,
        attached: &mut Vec<Arc<Terminal>>,
    ) -> Result<(), HostError> {
        match request {
            Request::Hello { .. } => {
                let hello = Message::Hello {
                    protocol_version: PROTOCOL_VERSION,
                    handoff: self.handing_off.load(Ordering::SeqCst),
                };
                let _ = sender.send((hello, Vec::new()));
            }
            Request::Create(new) => {
                let (terminal, resumed) = self.replace(new)?;
                let created = Message::Created {
                    id: terminal.id.clone(),
                    pid: terminal.shell.pid,
                    resumed: resumed.map(|resume| resume.agent),
                };
                let _ = sender.send((created, Vec::new()));
            }
            Request::Attach { id } => {
                let terminal = self.terminal(&id)?;
                terminal.attach(connection, sender.clone());
                if !attached.iter().any(|t| Arc::ptr_eq(t, &terminal)) {
                    attached.push(terminal);
                }
            }
            Request::Detach { id } => {
                let terminal = self.terminal(&id)?;
                terminal.detach(connection);
                attached.retain(|t| !Arc::ptr_eq(t, &terminal));
            }
            Request::Input { id } => {
                let terminal = self.terminal(&id)?;
                (&*terminal.master)
                    .write_all(&payload)
                    .map_err(|error| io_error(&id, "write to", error))?;
            }
            Request::Resize { id, size } => {
                self.terminal(&id)?.resize(valid(size)?)?;
            }
            Request::List => {
                // Release the map before taking records (15.1). Sample the
                // foreground under records so a new hook cannot slip between
                // the check and clearing the old status.
                let live = self.terminals.lock().unwrap().clone();
                let mut terminals: Vec<_> = live.values().map(|terminal| terminal.info()).collect();
                let mut records = self.records.lock().unwrap();
                for terminal in live.values() {
                    let stale = records.get(&terminal.id).is_some_and(|record| {
                        record.status.is_some() && terminal.status_is_stale(record.status_group)
                    });
                    if !stale {
                        continue;
                    }
                    if let Err(error) = records.quiet(&terminal.id) {
                        eprintln!(
                            "longclaw-terminal-host: the agent records were not saved: {error}"
                        );
                    }
                }
                for info in &mut terminals {
                    info.agent = records.get(&info.id).map(records::AgentRecord::state);
                }
                // What a crash banner may offer to resume (6.3).
                let resumable = records
                    .all()
                    .filter(|record| !live.contains_key(&record.terminal))
                    .filter_map(|record| {
                        record.resume().map(|resume| Resumable {
                            id: record.terminal.clone(),
                            agent: resume.agent,
                        })
                    })
                    .collect();
                drop(records);
                let _ = sender.send((
                    Message::Terminals {
                        terminals,
                        resumable,
                    },
                    Vec::new(),
                ));
            }
            Request::Clear { id } => self.terminal(&id)?.clear(),
            Request::Close { id } => {
                self.close(&id, |shells| jobs::finish(shells, jobs::GRACE))?;
                let _ = sender.send((Message::Closed { id }, Vec::new()));
            }
            Request::Stop => {
                let stopped = self.stop(|shells| jobs::finish(shells, jobs::GRACE))?;
                let _ = sender.send((stopped, Vec::new()));
            }
            Request::AgentEvent {
                id,
                agent,
                event,
                session_id,
                cwd,
            } => {
                let terminal = self.terminal(&id)?;
                let shell = terminal.shell;
                // Another agent's hook firing inside this one (spec § Agents,
                // 6.2): Grok runs Claude Code's hooks as well as its own.
                let group = foreground::group(&terminal.master);
                let command = group.and_then(|group| foreground::of(group).command);
                if !agent.reports_on(command.as_deref()) {
                    let _ = sender.send((Message::AgentNoted { id }, Vec::new()));
                    return Ok(());
                }
                self.note_held(records::Event {
                    terminal: id.clone(),
                    agent,
                    event,
                    session_id,
                    cwd,
                    shell: Some(shell),
                    group,
                })?;
                let _ = sender.send((Message::AgentNoted { id }, Vec::new()));
            }
            Request::Handoff | Request::Adopted { .. } | Request::Received => {
                return Err(HostError::new(
                    ErrorCode::BadRequest,
                    "That is only said during a handoff.",
                ));
            }
        }
        Ok(())
    }

    /// Note an agent's `event` for a terminal the host still holds. The
    /// terminal is looked up under the records lock, so a close never lands
    /// between the check and the note: one that did would retire the record
    /// and the note would write it back, for a terminal that no longer
    /// exists and, ids only rising, never will again — the shape a resume
    /// (6.3) starts from (LC-291a 10.1). The terminals lock is let go before
    /// the note writes to disk, so no keystroke waits on it (15.1).
    fn note_held(&self, event: records::Event) -> Result<(), HostError> {
        let (mut records, held) = self.records_while_held(&event.terminal);
        if !held {
            return Err(unknown(&event.terminal));
        }
        let noted = records.note(event);
        drop(records);
        // The status is noted in memory either way; only the disk is
        // behind, and the next event writes it again.
        if let Err(error) = noted {
            eprintln!("longclaw-terminal-host: the agent records were not saved: {error}");
        }
        Ok(())
    }

    /// The records, and whether terminal `id` is held. While the records
    /// are held, a terminal found held keeps its record until whoever takes
    /// it out of the map retires it, which waits on these records: what is
    /// written for it now is cleared then. The terminals lock is taken under
    /// the records lock only for the look-up (see `Host::records`).
    fn records_while_held(&self, id: &TerminalId) -> (MutexGuard<'_, Records>, bool) {
        let records = self.records.lock().unwrap();
        let held = self.terminals.lock().unwrap().contains_key(id);
        (records, held)
    }

    /// Take terminals out of the map with `take`, which also names the
    /// records to retire, and retire them before anyone else holds the
    /// records (see `Host::records`): a look-up under the records lock never
    /// finds a terminal gone while its record is still there, which `replace`
    /// would resume (LC-291a 15.4). The terminals lock is let go before the
    /// records are written.
    fn take_out<T>(
        &self,
        take: impl FnOnce(&mut HashMap<TerminalId, Arc<Terminal>>) -> (T, Vec<TerminalId>),
    ) -> Result<T, HostError> {
        let mut records = self.records.lock().unwrap();
        let (taken, retiring) = {
            let mut terminals = self.terminals.lock().unwrap();
            if self.handing_off.load(Ordering::SeqCst) {
                return Err(handing_off());
            }
            take(&mut terminals)
        };
        for id in &retiring {
            if let Err(error) = records.retire(id) {
                eprintln!("longclaw-terminal-host: the agent records were not saved: {error}");
            }
        }
        Ok(taken)
    }

    /// What a close takes from the map: terminal `id`, if the host holds
    /// it, its record retired with it either way. Its shell is the caller's
    /// to end.
    fn close_one(&self, id: &TerminalId) -> Result<Option<Arc<Terminal>>, HostError> {
        self.take_out(|terminals| (terminals.remove(id), vec![id.clone()]))
    }

    /// What _Stop_ takes from the map: every terminal, each record retired
    /// with it. Their shells are the caller's to end.
    fn stop_all(&self) -> Result<Vec<Arc<Terminal>>, HostError> {
        self.take_out(|terminals| {
            let closing: Vec<_> = terminals.drain().map(|(_, terminal)| terminal).collect();
            let ids = closing.iter().map(|terminal| terminal.id.clone()).collect();
            (closing, ids)
        })
    }

    /// ⌘W: close terminal `id`, and have `finish` see to its processes,
    /// given its shell. It answers whether all of them have gone.
    fn close(
        &self,
        id: &TerminalId,
        finish: impl FnOnce(&[ProcessIdentity]) -> bool + Send + 'static,
    ) -> Result<(), HostError> {
        let ending = self.endings.begin();
        // A terminal the host no longer holds — its shell went with a crash
        // or a reboot — may still have a record.
        let terminal = self.close_one(id)?.ok_or_else(|| unknown(id))?;
        let shell = terminal.close();
        // The answer does not wait on the grace: the terminal has already
        // left the list, and its exit follows on its stream.
        thread::spawn(move || {
            if !finish(shell.as_slice()) {
                ending.left_some(shell.as_slice());
                eprintln!(
                    "longclaw-terminal-host: a process of terminal {} could not be stopped",
                    terminal.id
                );
            }
        });
        Ok(())
    }

    /// _Stop_: close every terminal, and answer `stopped` once `finish`, given
    /// their shells, has seen to all of their processes, and the terminals
    /// closed before have had their time too. An error when a process of any
    /// of them could not be stopped and is still running.
    fn stop(&self, finish: impl FnOnce(&[ProcessIdentity]) -> bool) -> Result<Message, HostError> {
        let ending = self.endings.begin();
        let closing = self.stop_all()?;
        let shells: Vec<_> = closing.iter().filter_map(|t| t.close()).collect();
        if !finish(&shells) {
            ending.left_some(&shells);
        }
        drop(ending);
        // And those closed just before, or by another Stop, which are on no
        // list now.
        self.endings.wait();
        if self.endings.any_left() {
            return Err(HostError::new(
                ErrorCode::TerminalIo,
                "Some processes in the terminals could not be stopped.",
            ));
        }
        Ok(Message::Stopped)
    }

    /// Move terminal `old`'s record onto `new`, the shell resuming its agent
    /// (6.3), while `new` is still held. A Stop or a close that took `new`
    /// out first has ended the agent there, so `old`'s record goes rather
    /// than being written back under an id nothing holds (LC-291a 15.4, the
    /// path 10.1 closed for events).
    fn carry_held(
        &self,
        old: &TerminalId,
        new: &TerminalId,
        shell: Option<ProcessIdentity>,
    ) -> io::Result<()> {
        let (mut records, held) = self.records_while_held(new);
        if held {
            records.carry(old, new, shell)
        } else {
            records.retire(old)
        }
    }

    /// Forget terminal `id`'s agent record.
    fn retire(&self, id: &TerminalId) {
        if let Err(error) = self.records.lock().unwrap().retire(id) {
            eprintln!("longclaw-terminal-host: the agent records were not saved: {error}");
        }
    }

    /// Start a shell, in the place of `replaces` when it names a terminal
    /// the host no longer holds (6.3): resuming its agent when asked to and
    /// its record is live, else retiring its record. Answers the agent
    /// resumed, if one was.
    fn replace(
        &self,
        new: NewTerminal,
    ) -> Result<(Arc<Terminal>, Option<records::Resume>), HostError> {
        let NewTerminal {
            size,
            cwd,
            cli_dir,
            ticket,
            floor,
            replaces,
            resume,
        } = new;
        let size = valid(size)?;
        // A shell the host still holds is not replaced here: its record is
        // its own, and closing it retires that. Looked up with the record,
        // so a close in progress is seen either holding the shell or done
        // with its record, never between (see `Host::records`). Nor is one
        // another `replace` is starting a shell in place of: the claim is
        // taken with the look-up, so a second resume of the same terminal
        // finds it taken and its agent is resumed once (LC-291a 17.1).
        let (replaces, resuming) = match replaces {
            Some(old) => {
                let (mut records, held) = self.records_while_held(&old);
                if held || !records.claim(&old) {
                    (None, None)
                } else {
                    let resuming = records
                        .get(&old)
                        .filter(|_| resume)
                        .and_then(records::AgentRecord::resume);
                    (Some(old), resuming)
                }
            }
            None => (None, None),
        };
        // The session's folder, while it is one; else the project's root.
        let folder = resuming
            .as_ref()
            .and_then(|resume| resume.cwd.clone())
            .filter(|folder| folder.is_dir());
        let terminal = match self.create(size, cwd, folder, cli_dir, ticket, floor) {
            Ok(terminal) => terminal,
            Err(error) => {
                // No shell took its place: its record is left to resume.
                if let Some(old) = &replaces {
                    self.records.lock().unwrap().release(old);
                }
                return Err(error);
            }
        };
        let Some(old) = replaces else {
            return Ok((terminal, None));
        };
        let outcome = match &resuming {
            Some(resume) => {
                // Typed as a person would, so the login shell has built PATH
                // by the time it reads the line; the tty holds it until then.
                let line = format!("{}\r", resume.command);
                if let Err(error) = (&*terminal.master).write_all(line.as_bytes()) {
                    eprintln!("longclaw-terminal-host: the resume of {old} was not typed: {error}");
                }
                // Taken out first, so what it does may itself `replace`.
                #[cfg(test)]
                let meanwhile = self.before_carry.lock().unwrap().take();
                #[cfg(test)]
                if let Some(meanwhile) = meanwhile {
                    meanwhile(self, &terminal.id);
                }
                self.carry_held(&old, &terminal.id, Some(terminal.shell))
            }
            None => {
                let mut records = self.records.lock().unwrap();
                // Kept while the shell it ran under may still be running it:
                // a resume later, once that shell has gone, is still right.
                let running = records
                    .get(&old)
                    .and_then(|record| record.shell)
                    .is_some_and(|shell| shell.is_alive());
                if running {
                    records.release(&old);
                    Ok(())
                } else {
                    records.retire(&old)
                }
            }
        };
        if let Err(error) = outcome {
            eprintln!("longclaw-terminal-host: the agent records were not saved: {error}");
        }
        Ok((terminal, resuming))
    }

    fn terminal(&self, id: &TerminalId) -> Result<Arc<Terminal>, HostError> {
        self.terminals
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| unknown(id))
    }

    /// Start a shell in `folder`, or else `cwd`, the project's root, which
    /// its environment names either way.
    fn create(
        &self,
        size: Size,
        cwd: Option<PathBuf>,
        folder: Option<PathBuf>,
        cli_dir: Option<PathBuf>,
        ticket: Option<String>,
        floor: Option<u64>,
    ) -> Result<Arc<Terminal>, HostError> {
        if self.handing_off.load(Ordering::SeqCst) {
            return Err(handing_off());
        }
        // Above every id the app still names (5.1), as well as above every
        // one this host has given out or adopted: the count only rises.
        if let Some(floor) = floor {
            self.next_id
                .fetch_max(floor.saturating_add(1), Ordering::SeqCst);
        }
        let id = TerminalId(format!("t{}", self.next_id.fetch_add(1, Ordering::SeqCst)));
        // A record left under this id is another shell's.
        self.retire(&id);
        let shell = pty::spawn(Spawn {
            program: self.options.shell.clone(),
            env: self.environment(&id, cwd.as_ref(), ticket),
            cwd: folder.or(cwd),
            cli_dir,
            size,
        })
        .map_err(|error| {
            HostError::new(
                ErrorCode::SpawnFailed,
                format!("The shell did not start: {error}."),
            )
        })?;

        let mut child = shell.child;
        let pid = child.id();
        // A shell gone before it could be looked at gets an identity no
        // process has, so nothing is ever signalled in its name.
        let identity = ProcessIdentity::of(pid).unwrap_or(ProcessIdentity { pid, start_time: 0 });
        let terminal = match Terminal::new(id.clone(), shell.master, identity, size) {
            Ok(terminal) => terminal,
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(HostError::new(
                    ErrorCode::SpawnFailed,
                    format!("The shell did not start: {error}."),
                ));
            }
        };
        {
            let mut terminals = self.terminals.lock().unwrap();
            if self.handing_off.load(Ordering::SeqCst) {
                drop(terminals);
                // Ours, and never seen by anyone: the new host would not hear
                // of it, so it does not outlive this refusal.
                let _ = child.kill();
                let _ = child.wait();
                return Err(handing_off());
            }
            terminals.insert(id, Arc::clone(&terminal));
        }
        terminal.start(ShellProcess::Child(child));
        Ok(terminal)
    }

    /// Take over a terminal another host handed over: its model is rebuilt
    /// from the snapshot, and its reader starts where the old one stopped.
    fn adopt(&self, adoption: Adoption) -> io::Result<()> {
        let Adoption {
            session,
            master,
            snapshot,
        } = adoption;
        let terminal = Terminal::new(
            session.id.clone(),
            File::from(master),
            session.shell,
            session.size,
        )?;
        {
            let mut state = terminal.state.lock().unwrap();
            let State { term, parser, .. } = &mut *state;
            parser.advance(term, &snapshot);
        }
        // The replay asked nothing of the shell, and the title is the old
        // host's, not whatever the replay left. Who set it did not come over,
        // so it names the terminal until the next one arrives.
        terminal.answers.lock().unwrap().clear();
        *terminal.title.lock().unwrap() = session.title;
        terminal.title_set.store(false, Ordering::SeqCst);
        self.terminals
            .lock()
            .unwrap()
            .insert(session.id, Arc::clone(&terminal));
        terminal.start(ShellProcess::Adopted);
        Ok(())
    }

    /// The spec's environment, over the host's own.
    fn environment(
        &self,
        id: &TerminalId,
        root: Option<&PathBuf>,
        ticket: Option<String>,
    ) -> Vec<(OsString, OsString)> {
        let mut env: Vec<(OsString, OsString)> = vec![
            ("TERM".into(), "xterm-256color".into()),
            ("COLORTERM".into(), "truecolor".into()),
            ("TERM_PROGRAM".into(), "LongClaw".into()),
            (
                "TERM_PROGRAM_VERSION".into(),
                env!("CARGO_PKG_VERSION").into(),
            ),
            ("LANG".into(), self.lang.clone().into()),
            ("LONGCLAW_TERMINAL_ID".into(), id.0.clone().into()),
            (
                "LONGCLAW_TERMINAL_SOCKET".into(),
                self.options.socket.clone().into(),
            ),
        ];
        if let Some(root) = root {
            env.push(("LONGCLAW_PROJECT_ROOT".into(), root.clone().into()));
        }
        if let Some(ticket) = ticket {
            env.push(("LONGCLAW_TICKET".into(), ticket.into()));
        }
        env
    }
}

impl Terminal {
    fn new(
        id: TerminalId,
        master: File,
        shell: ProcessIdentity,
        size: Size,
    ) -> io::Result<Arc<Terminal>> {
        let attached = Arc::new(AtomicUsize::new(0));
        let title = Arc::new(Mutex::new(None));
        let title_set = Arc::new(AtomicBool::new(false));
        let answers = Arc::new(Mutex::new(Vec::new()));
        let term = Term::new(
            Config {
                scrolling_history: SCROLLBACK,
                default_cursor_style: snapshot::DEFAULT_CURSOR,
                // A program's copy is the pane's to make, while its window
                // is showing it, and nobody answers a read (LC-309v 9).
                osc52: Osc52::Disabled,
                ..Config::default()
            },
            &size,
            Responder {
                attached: Arc::clone(&attached),
                title: Arc::clone(&title),
                title_set: Arc::clone(&title_set),
                answers: Arc::clone(&answers),
            },
        );
        let device = jobs::device(&master);
        Ok(Arc::new(Terminal {
            id,
            shell,
            device,
            master: Arc::new(master),
            gate: Gate::new()?,
            state: Mutex::new(State {
                term,
                parser: Processor::new(),
                subscribers: Vec::new(),
                exit: None,
                size,
            }),
            attached,
            title,
            title_set,
            title_owner: Mutex::new(None),
            answers,
        }))
    }

    /// Start the reader, which sends the exit when the PTY closes.
    fn start(self: &Arc<Self>, shell: ShellProcess) {
        let reading = Arc::clone(self);
        thread::spawn(move || {
            reading.read();
            reading.gate.end();
            reading.exited(shell);
        });
    }

    /// Read the PTY until it closes, stopping at the gate when asked.
    fn read(&self) {
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            let mut fds = [
                libc::pollfd {
                    fd: self.master.as_raw_fd(),
                    events: libc::POLLIN,
                    revents: 0,
                },
                libc::pollfd {
                    fd: self.gate.wake.as_raw_fd(),
                    events: libc::POLLIN,
                    revents: 0,
                },
            ];
            // SAFETY: two valid pollfds.
            if unsafe { libc::poll(fds.as_mut_ptr(), 2, -1) } < 0 {
                if io::Error::last_os_error().kind() == io::ErrorKind::Interrupted {
                    continue;
                }
                break;
            }
            if fds[1].revents != 0 {
                self.gate.stop_here();
                continue;
            }
            if fds[0].revents == 0 {
                continue;
            }
            // EIO, not 0, is how macOS says the other side has closed.
            let count = match (&*self.master).read(&mut buffer) {
                Ok(0) => break,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => break,
                Ok(count) => count,
            };
            let bytes = &buffer[..count];
            {
                let mut state = self.state.lock().unwrap();
                let State { term, parser, .. } = &mut *state;
                parser.advance(term, bytes);
                if self.title_set.swap(false, Ordering::SeqCst) {
                    *self.title_owner.lock().unwrap() = foreground::group(&self.master);
                }
                let output = Message::Output {
                    id: self.id.clone(),
                };
                self.broadcast(&mut state, (output, bytes.to_vec()));
            }
            let answers = mem::take(&mut *self.answers.lock().unwrap());
            if !answers.is_empty() {
                let _ = (&*self.master).write_all(&answers);
            }
        }
    }

    /// The PTY has closed: collect the shell's status, when it is ours to
    /// collect, and send the exit, the terminal's last frame.
    fn exited(&self, shell: ShellProcess) {
        let status = match shell {
            ShellProcess::Child(mut child) => child.wait().ok(),
            ShellProcess::Adopted => None,
        };
        let exit = Message::Exit {
            id: self.id.clone(),
            code: status.and_then(|status| status.code()),
            signal: status.and_then(|status| status.signal()),
        };
        let mut state = self.state.lock().unwrap();
        state.exit = Some(exit.clone());
        self.broadcast(&mut state, (exit, Vec::new()));
        // Nothing streams after the exit, so nobody is left attached.
        state.subscribers.clear();
        self.count_subscribers(&state);
    }

    fn broadcast(&self, state: &mut State, frame: Outgoing) {
        state
            .subscribers
            .retain(|(_, sender)| sender.send(frame.clone()).is_ok());
        self.count_subscribers(state);
    }

    fn count_subscribers(&self, state: &State) {
        self.attached
            .store(state.subscribers.len(), Ordering::SeqCst);
    }

    /// Send the snapshot, then join the stream: one lock, so nothing is lost
    /// or sent twice between the two. A terminal that has exited sends its
    /// last screen and its exit.
    fn attach(&self, connection: u64, sender: Sender<Outgoing>) {
        let mut state = self.state.lock().unwrap();
        let limit = MAX_FRAME as usize - TITLE_ROOM;
        // `probe:terminal --self-test`: a reattach that loses the scrollback,
        // which the restart case's screen-match row must see.
        let scrollback = if handoff::sabotage("snapshot-without-scrollback") {
            0
        } else {
            SCROLLBACK
        };
        let mut repaint = snapshot_within(&mut state.term, scrollback, limit);
        if let Some(title) = self.title.lock().unwrap().as_deref() {
            // A title may hold C1 controls, which would end it here and start a
            // sequence of its own: a copy, made again at each reattach.
            let title: String = title
                .chars()
                .filter(|c| !c.is_control())
                .take(TITLE_CHARS)
                .collect();
            repaint.extend_from_slice(format!("\x1b]2;{title}\x07").as_bytes());
        }
        let snapshot = Message::Snapshot {
            id: self.id.clone(),
            size: state.size,
        };
        let _ = sender.send((snapshot, repaint));
        if let Some(exit) = state.exit.clone() {
            let _ = sender.send((exit, Vec::new()));
            return;
        }
        state.subscribers.retain(|(id, _)| *id != connection);
        state.subscribers.push((connection, sender));
        self.count_subscribers(&state);
    }

    fn detach(&self, connection: u64) {
        let mut state = self.state.lock().unwrap();
        state.subscribers.retain(|(id, _)| *id != connection);
        self.count_subscribers(&state);
    }

    fn resize(&self, size: Size) -> Result<(), HostError> {
        let mut state = self.state.lock().unwrap();
        if state.exit.is_some() {
            return Ok(());
        }
        // The model first, so the program's redraw lands on the new size.
        state.term.resize(size);
        state.size = size;
        pty::resize(&self.master, size).map_err(|error| io_error(&self.id, "resize", error))
    }

    /// A list can miss the prompt entirely between jobs. If the hook's
    /// group was unknown, we can still recognize the shell at its prompt.
    fn status_is_stale(&self, owner: Option<libc::pid_t>) -> bool {
        self.state.lock().unwrap().exit.is_none()
            && foreground::group(&self.master).is_some_and(|group| {
                group == self.shell.pid as libc::pid_t || owner.is_some_and(|id| id != group)
            })
    }

    fn info(&self) -> TerminalInfo {
        let (exited, exit_code) = match &self.state.lock().unwrap().exit {
            Some(Message::Exit { code, .. }) => (true, *code),
            Some(_) => (true, None),
            None => (false, None),
        };
        let group = if exited {
            None
        } else {
            foreground::group(&self.master)
        };
        let (cwd, command) = group.map_or((None, None), |group| {
            let now = foreground::of(group);
            (now.cwd, now.command)
        });
        // A title names the terminal while whoever set it is still in front:
        // vim's goes when vim exits, and a shell's own prompt title gives way
        // to the job it started. When who set it is not known, it stays.
        let owner = *self.title_owner.lock().unwrap();
        let current = owner.is_none() || owner == group;
        let running = if exited {
            false
        } else if handoff::sabotage("close-shell-only") {
            // `probe:terminal --self-test`: the rule as the foreground group
            // alone would have it, blind to a background job.
            group.is_some_and(|group| group as u32 != self.shell.pid)
        } else {
            jobs::running(self.shell.pid, self.device)
        };
        TerminalInfo {
            id: self.id.clone(),
            pid: self.shell.pid,
            exited,
            attached: self.attached.load(Ordering::SeqCst),
            title: self
                .title
                .lock()
                .unwrap()
                .as_deref()
                .filter(|_| current)
                .map(|title| title.chars().take(TITLE_CHARS).collect()),
            cwd,
            command,
            running,
            exit_code,
            agent: None,
        }
    }

    /// ⌘W: hang up every process of the terminal's session, the shell
    /// included, and answer the shell, for [`jobs::finish`] to end whatever
    /// is in the session by then. `None` when the shell had already gone: the
    /// app treats an ended shell as having nothing left to stop and asks
    /// nothing before this (`terminalClose.ts`), and a session whose shell may
    /// have gone long ago is not safely told from a later one with its pid.
    fn close(&self) -> Option<ProcessIdentity> {
        if handoff::sabotage("close-shell-only") {
            // `probe:terminal --self-test`: kill the shell alone, as closing
            // only the PTY's leader would, and leave its jobs running.
            let _ = self.shell.signal(libc::SIGKILL);
            return None;
        }
        if !jobs::leads(self.shell, self.device) {
            return None;
        }
        jobs::hang_up(self.shell);
        Some(self.shell)
    }

    /// _Clear Terminal_: the model is cleared as xterm's own `clear` clears
    /// a pane ([`snapshot::clear`]), and every client is sent `cleared` to do
    /// the same, in its place in the stream: under the lock the reader takes,
    /// so it lands between two reads. Neither goes through a parser, so a
    /// sequence a read cut in half is still finished by the next one. The
    /// shell is told nothing.
    fn clear(&self) {
        let mut state = self.state.lock().unwrap();
        if state.exit.is_some() {
            return;
        }
        snapshot::clear(&mut state.term);
        let cleared = Message::Cleared {
            id: self.id.clone(),
        };
        self.broadcast(&mut state, (cleared, Vec::new()));
    }

    /// What the new host needs besides the PTY: the session, and the
    /// snapshot it rebuilds the model from. The reader is stopped, so nothing
    /// arrives between this and the PTY changing hands.
    fn session(&self) -> (Session, Vec<u8>) {
        let mut state = self.state.lock().unwrap();
        let limit = MAX_FRAME as usize - TITLE_ROOM;
        let snapshot = snapshot_within(&mut state.term, SCROLLBACK, limit);
        let session = Session {
            id: self.id.clone(),
            size: state.size,
            shell: self.shell,
            title: self
                .title
                .lock()
                .unwrap()
                .as_deref()
                .map(|title| title.chars().take(TITLE_CHARS).collect()),
        };
        (session, snapshot)
    }
}

/// Send each stopped terminal and wait for it to be adopted, then end the
/// stream and wait for `received`.
fn send_terminals(stream: &mut UnixStream, terminals: &[Arc<Terminal>]) -> io::Result<()> {
    stream.set_read_timeout(Some(PATIENCE))?;
    stream.set_write_timeout(Some(PATIENCE))?;
    for terminal in terminals {
        let (session, snapshot) = terminal.session();
        if handoff::sabotage("close-before-send") {
            close_master(&terminal.master);
        }
        handoff::send_session(stream, terminal.master.as_raw_fd())?;
        write_frame(stream, &session, &snapshot)?;
        expect(
            stream,
            |request| matches!(request, Request::Adopted { id } if *id == session.id),
        )?;
    }
    handoff::send_end(stream)?;
    expect(stream, |request| matches!(request, Request::Received))
}

fn expect(stream: &mut UnixStream, wanted: impl Fn(&Request) -> bool) -> io::Result<()> {
    let frame = read_frame(stream)?.ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::UnexpectedEof,
            "the new host closed the handoff",
        )
    })?;
    let request: Request = frame
        .decode()
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    if wanted(&request) {
        Ok(())
    } else {
        Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("the new host said {request:?}"),
        ))
    }
}

/// The sabotage `probe:terminal --self-test` uses: put `/dev/null` where the
/// PTY's master was, which hangs the shell up, and send that instead (or, for
/// the restart case, keep it).
fn close_master(master: &File) {
    if let Ok(null) = File::open("/dev/null") {
        // SAFETY: two valid descriptors.
        unsafe { libc::dup2(null.as_raw_fd(), master.as_raw_fd()) };
    }
}

fn unknown(id: &TerminalId) -> HostError {
    HostError::new(ErrorCode::UnknownTerminal, format!("No terminal {id}."))
        .with("id", id.to_string())
}

fn handing_off() -> HostError {
    HostError::new(
        ErrorCode::HandingOff,
        "This host is handing its terminals to a newer one. Try again in a moment.",
    )
}

fn valid(size: Size) -> Result<Size, HostError> {
    if size.is_valid() {
        Ok(size)
    } else {
        Err(HostError::new(
            ErrorCode::BadRequest,
            format!(
                "A terminal is {} to {} cells on each side.",
                Size::RANGE.start(),
                Size::RANGE.end()
            ),
        ))
    }
}

fn io_error(id: &TerminalId, action: &str, error: io::Error) -> HostError {
    HostError::new(
        ErrorCode::TerminalIo,
        format!("Could not {action} terminal {id}: {error}."),
    )
    .with("id", id.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{Agent, AgentEvent};

    /// A host serving nothing, its records in a fresh folder.
    fn host() -> Host {
        static COUNT: AtomicU64 = AtomicU64::new(0);
        let state = std::env::temp_dir().join(format!(
            "lchost-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&state);
        Host {
            lang: String::new(),
            records: Mutex::new(Records::open(&state)),
            options: Options {
                socket: state.join("socket"),
                shell: None,
                state,
            },
            terminals: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            next_connection: AtomicU64::new(1),
            handing_off: AtomicBool::new(false),
            endings: Arc::default(),
            before_carry: Mutex::new(None),
        }
    }

    /// A terminal held under `id`, with no shell and no reader: only the
    /// record's bookkeeping is under test.
    fn hold(host: &Host, id: &TerminalId) -> Arc<Terminal> {
        let terminal = Terminal::new(
            id.clone(),
            File::open("/dev/null").unwrap(),
            ProcessIdentity {
                pid: 0,
                start_time: 0,
            },
            Size { cols: 80, rows: 24 },
        )
        .unwrap();
        host.terminals
            .lock()
            .unwrap()
            .insert(id.clone(), Arc::clone(&terminal));
        terminal
    }

    fn started(id: &TerminalId) -> records::Event {
        records::Event {
            terminal: id.clone(),
            agent: Agent::Claude,
            event: AgentEvent::SessionStart,
            session_id: Some("s1".into()),
            cwd: None,
            shell: None,
            group: None,
        }
    }

    /// What `Request::Close` does to the map and the records.
    fn close(host: &Host, id: &TerminalId) {
        host.close_one(id).unwrap();
    }

    /// What `Request::Stop` does to the map and the records: every terminal.
    fn stop(host: &Host) {
        host.stop_all().unwrap();
    }

    #[test]
    fn an_event_for_a_held_terminal_is_noted_and_its_close_retires_it() {
        let host = host();
        let id = TerminalId("t1".into());
        hold(&host, &id);
        host.note_held(started(&id)).unwrap();
        assert!(host.records.lock().unwrap().get(&id).is_some());
        close(&host, &id);
        assert!(host.records.lock().unwrap().get(&id).is_none());
    }

    /// _Stop_ takes every terminal and retires each one's record with it.
    #[test]
    fn a_stop_retires_every_terminals_record() {
        let host = host();
        let ids = [TerminalId("t1".into()), TerminalId("t2".into())];
        for id in &ids {
            hold(&host, id);
            host.note_held(started(id)).unwrap();
        }
        stop(&host);
        assert!(host.terminals.lock().unwrap().is_empty());
        let records = host.records.lock().unwrap();
        for id in &ids {
            assert!(records.get(id).is_none(), "{id}'s record outlived the Stop");
        }
    }

    /// A host holding one terminal, whose shell ignores the hang-up, and that
    /// shell. A process that refuses the kill is another user's, which a test
    /// cannot start: a `finish` that does not kill this one stands in for it.
    fn host_with_a_stubborn_shell() -> (Host, TerminalId, Stubborn) {
        use std::os::unix::fs::PermissionsExt;
        let mut host = host_with_cat();
        let shell = host.options.state.join("stubborn");
        let ready = host.options.state.join("ready");
        std::fs::create_dir_all(&host.options.state).unwrap();
        std::fs::write(
            &shell,
            format!(
                "#!/bin/sh\ntrap '' HUP\n: > '{}'\nexec /bin/sleep 7768\n",
                ready.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o700)).unwrap();
        host.options.shell = Some(shell);
        let terminal = host.replace(resuming(&TerminalId("t9".into()))).unwrap().0;
        let stubborn = Stubborn(terminal.shell);
        let started = std::time::Instant::now();
        while !ready.exists() {
            assert!(started.elapsed() < Duration::from_secs(10), "never ready");
            thread::sleep(Duration::from_millis(20));
        }
        (host, terminal.id.clone(), stubborn)
    }

    /// Ends the shell however the test does.
    struct Stubborn(ProcessIdentity);

    impl Drop for Stubborn {
        fn drop(&mut self) {
            jobs::finish(&[self.0], Duration::ZERO);
        }
    }

    fn stop_answers(host: &Host) -> Result<Message, ErrorCode> {
        host.stop(|shells| jobs::finish(shells, jobs::GRACE))
            .map_err(|error| error.code)
    }

    /// A Stop is answered `stopped` only when everything has gone (LC-339m),
    /// and again once what it had to leave has ended.
    #[test]
    fn a_stop_that_leaves_something_running_answers_an_error() {
        let (host, _, shell) = host_with_a_stubborn_shell();
        let error = host.stop(|_| false).unwrap_err();
        assert_eq!(error.code, ErrorCode::TerminalIo);
        assert!(host.terminals.lock().unwrap().is_empty());
        assert_eq!(stop_answers(&host), Err(ErrorCode::TerminalIo));
        drop(shell);
        assert_eq!(stop_answers(&host), Ok(Message::Stopped));
    }

    /// The same for what a close before the Stop could not stop, whether the
    /// Stop lands while that close is under way or after it.
    #[test]
    fn a_stop_after_a_close_that_left_something_running_answers_an_error() {
        let (host, id, shell) = host_with_a_stubborn_shell();
        host.close(&id, |_| {
            thread::sleep(Duration::from_millis(300));
            false
        })
        .unwrap();
        assert_eq!(host.endings.state.lock().unwrap().under_way, 1);
        assert_eq!(stop_answers(&host), Err(ErrorCode::TerminalIo));
        assert_eq!(host.endings.state.lock().unwrap().under_way, 0);
        assert_eq!(stop_answers(&host), Err(ErrorCode::TerminalIo));
        drop(shell);
        assert_eq!(stop_answers(&host), Ok(Message::Stopped));
    }

    /// LC-291a 10.1: the event looked the terminal up, then a close landed
    /// before it took the records. The note must not write the record back.
    #[test]
    fn a_close_between_the_events_lookup_and_its_note_leaves_no_record() {
        let host = host();
        let id = TerminalId("t1".into());
        hold(&host, &id);
        // `AgentEvent` has its terminal, as `self.terminal(&id)?` gave it...
        let looked_up = host.terminal(&id).unwrap();
        // ...and the close lands in the gap.
        close(&host, &id);
        let error = host.note_held(started(&looked_up.id)).unwrap_err();
        assert_eq!(error.code, ErrorCode::UnknownTerminal);
        assert!(
            host.records.lock().unwrap().get(&id).is_none(),
            "a closed terminal's record came back"
        );
    }

    /// Closes racing events: whichever wins, no record outlives its terminal.
    #[test]
    fn no_record_outlives_a_terminal_closed_while_events_arrive() {
        for round in 0..50 {
            let host = Arc::new(host());
            let id = TerminalId(format!("t{round}"));
            hold(&host, &id);
            let noting = {
                let host = Arc::clone(&host);
                let id = id.clone();
                thread::spawn(move || {
                    for _ in 0..10 {
                        let _ = host.note_held(started(&id));
                    }
                })
            };
            close(&host, &id);
            noting.join().unwrap();
            assert!(
                host.records.lock().unwrap().get(&id).is_none(),
                "round {round}: a closed terminal's record came back"
            );
        }
    }

    /// LC-291a 15.1: a note queued behind another's write to disk leaves
    /// the terminals lock free for every keystroke. Red when the note's
    /// look-up holds `terminals` while it waits on `records`, as the old
    /// `note_held` did; a thread not yet at the look-up passes either way,
    /// so the sleep gives it the time to get there.
    #[test]
    fn a_note_never_holds_the_terminals_lock_while_the_records_are_busy() {
        let host = Arc::new(host());
        let id = TerminalId("t1".into());
        hold(&host, &id);
        // Another note's save, in progress.
        let saving = host.records.lock().unwrap();
        let noting = {
            let host = Arc::clone(&host);
            let id = id.clone();
            thread::spawn(move || host.note_held(started(&id)))
        };
        thread::sleep(Duration::from_millis(100));
        assert!(
            host.terminals.try_lock().is_ok(),
            "a note waiting on the records held the terminals lock"
        );
        drop(saving);
        noting.join().unwrap().unwrap();
        assert!(host.records.lock().unwrap().get(&id).is_some());
    }

    /// A record for `old`, a terminal the host no longer holds, with an
    /// agent to resume.
    fn resumable(host: &Host, old: &TerminalId) {
        host.records.lock().unwrap().note(started(old)).unwrap();
        assert!(host.records.lock().unwrap().get(old).is_some());
    }

    /// LC-291a 15.4: `replace` started the new shell, then a Stop took it
    /// before the resumed record was carried onto it. The carry must not
    /// write the record back under an id nothing holds.
    #[test]
    fn a_stop_before_a_resumes_carry_leaves_no_record() {
        let host = host();
        let (old, new) = (TerminalId("t1".into()), TerminalId("t2".into()));
        resumable(&host, &old);
        hold(&host, &new);
        stop(&host);
        host.carry_held(&old, &new, None).unwrap();
        let records = host.records.lock().unwrap();
        assert!(
            records.get(&new).is_none(),
            "a stopped terminal's record came back"
        );
        assert!(
            records.get(&old).is_none(),
            "the resumed record was left to resume again"
        );
    }

    #[test]
    fn a_resumes_carry_onto_a_held_terminal_moves_the_record() {
        let host = host();
        let (old, new) = (TerminalId("t1".into()), TerminalId("t2".into()));
        resumable(&host, &old);
        hold(&host, &new);
        host.carry_held(&old, &new, None).unwrap();
        let records = host.records.lock().unwrap();
        assert!(records.get(&new).is_some());
        assert!(records.get(&old).is_none());
    }

    /// Stops racing a resume's carry, started together: whichever wins, no
    /// record outlives the terminal it names, and the resumed one is gone.
    #[test]
    fn no_record_outlives_a_terminal_stopped_while_its_resume_is_carried() {
        for round in 0..50 {
            let host = Arc::new(host());
            let old = TerminalId(format!("o{round}"));
            let new = TerminalId(format!("t{round}"));
            resumable(&host, &old);
            hold(&host, &new);
            let start = Arc::new(std::sync::Barrier::new(2));
            let carrying = {
                let host = Arc::clone(&host);
                let start = Arc::clone(&start);
                let (old, new) = (old.clone(), new.clone());
                thread::spawn(move || {
                    start.wait();
                    host.carry_held(&old, &new, None).unwrap();
                })
            };
            start.wait();
            stop(&host);
            carrying.join().unwrap();
            let records = host.records.lock().unwrap();
            assert!(
                records.get(&new).is_none(),
                "round {round}: a stopped terminal's record came back"
            );
            assert!(
                records.get(&old).is_none(),
                "round {round}: the resumed record was left to resume again"
            );
        }
    }

    /// A host whose shells are `cat`: typing a resume runs nothing.
    fn host_with_cat() -> Host {
        crate::process::ready_to_fork();
        let mut host = host();
        host.options.shell = Some(PathBuf::from("/bin/cat"));
        host
    }

    fn resuming(old: &TerminalId) -> NewTerminal {
        NewTerminal {
            size: Size { cols: 80, rows: 24 },
            cwd: None,
            cli_dir: None,
            ticket: None,
            floor: None,
            replaces: Some(old.clone()),
            resume: true,
        }
    }

    fn end(terminal: &Terminal) {
        jobs::finish(terminal.close().as_slice(), jobs::GRACE);
    }

    /// `replace` itself carries a resumed record onto the shell it started.
    #[test]
    fn replace_carries_the_resumed_record_onto_its_new_shell() {
        let host = host_with_cat();
        // Not `t1`, the id the new shell gets.
        let old = TerminalId("t9".into());
        resumable(&host, &old);
        let (terminal, resumed) = host.replace(resuming(&old)).unwrap();
        assert!(resumed.is_some());
        {
            let records = host.records.lock().unwrap();
            assert!(records.get(&terminal.id).is_some());
            assert!(records.get(&old).is_none());
        }
        end(&terminal);
    }

    /// LC-291a 17.1: a second resume of the same old terminal, landing
    /// while the first is between starting its shell and carrying the
    /// record, starts a plain shell: the agent is resumed once, and its
    /// record is the first shell's.
    #[test]
    fn two_resumes_of_one_old_terminal_resume_its_agent_once() {
        let host = host_with_cat();
        // Not `t1` or `t2`, the ids the new shells get.
        let old = TerminalId("t9".into());
        resumable(&host, &old);
        let second = Arc::new(Mutex::new(None));
        {
            let second = Arc::clone(&second);
            let old = old.clone();
            *host.before_carry.lock().unwrap() =
                Some(Box::new(move |host: &Host, _: &TerminalId| {
                    *second.lock().unwrap() = Some(host.replace(resuming(&old)).unwrap());
                }));
        }
        let (first, resumed) = host.replace(resuming(&old)).unwrap();
        let (second, resumed_again) = second.lock().unwrap().take().unwrap();
        assert!(resumed.is_some());
        assert!(
            resumed_again.is_none(),
            "the agent was resumed in a second shell"
        );
        {
            let records = host.records.lock().unwrap();
            assert!(records.get(&first.id).is_some());
            assert!(records.get(&second.id).is_none());
            assert!(records.get(&old).is_none());
        }
        end(&first);
        end(&second);
    }

    /// A resume whose shell could not be started leaves the record to be
    /// resumed again: its claim is let go.
    #[test]
    fn a_resume_that_starts_no_shell_leaves_the_record_to_resume() {
        let host = host_with_cat();
        let old = TerminalId("t9".into());
        resumable(&host, &old);
        host.handing_off.store(true, Ordering::SeqCst);
        assert!(host.replace(resuming(&old)).is_err());
        host.handing_off.store(false, Ordering::SeqCst);
        let (terminal, resumed) = host.replace(resuming(&old)).unwrap();
        assert!(resumed.is_some(), "the failed resume kept its claim");
        end(&terminal);
    }

    /// A replace that keeps the record, its old shell still running the
    /// agent, lets its claim go: once that shell has gone, a later resume
    /// of the same id resumes the agent (LC-291a 17.1).
    #[test]
    fn a_replace_that_keeps_a_running_record_leaves_it_to_resume_later() {
        let host = host_with_cat();
        let old = TerminalId("t9".into());
        let mut running = std::process::Command::new("/bin/sleep")
            .arg("30")
            .spawn()
            .unwrap();
        let shell = ProcessIdentity::of(running.id()).unwrap();
        host.records
            .lock()
            .unwrap()
            .note(records::Event {
                shell: Some(shell),
                ..started(&old)
            })
            .unwrap();
        let (first, resumed) = host.replace(resuming(&old)).unwrap();
        assert!(resumed.is_none(), "an agent was resumed beside its shell");
        assert!(host.records.lock().unwrap().get(&old).is_some());
        running.kill().unwrap();
        running.wait().unwrap();
        let (second, resumed) = host.replace(resuming(&old)).unwrap();
        assert!(
            resumed.is_some(),
            "the kept record's claim was never let go"
        );
        end(&first);
        end(&second);
    }

    /// LC-291a 15.4, through `replace`: a Stop between the new shell
    /// starting and the carry leaves no record behind.
    #[test]
    fn a_stop_inside_replace_before_its_carry_leaves_no_record() {
        let host = host_with_cat();
        // Not `t1`, the id the new shell gets.
        let old = TerminalId("t9".into());
        resumable(&host, &old);
        *host.before_carry.lock().unwrap() = Some(Box::new(|host: &Host, _: &TerminalId| {
            stop(host);
        }));
        let (terminal, _) = host.replace(resuming(&old)).unwrap();
        {
            let records = host.records.lock().unwrap();
            assert!(
                records.get(&terminal.id).is_none(),
                "a stopped terminal's record came back"
            );
            assert!(records.get(&old).is_none());
        }
        end(&terminal);
    }

    /// Closes racing a look-up under the records lock, as `replace` makes:
    /// a terminal is never seen gone while its record is still there, which
    /// `replace` would resume into a second shell.
    #[test]
    fn a_closing_terminal_is_never_seen_gone_with_its_record() {
        for round in 0..50 {
            let host = Arc::new(host());
            let id = TerminalId(format!("t{round}"));
            hold(&host, &id);
            host.note_held(started(&id)).unwrap();
            let start = Arc::new(std::sync::Barrier::new(2));
            let looking = {
                let host = Arc::clone(&host);
                let start = Arc::clone(&start);
                let id = id.clone();
                thread::spawn(move || {
                    start.wait();
                    for _ in 0..200 {
                        let (records, held) = host.records_while_held(&id);
                        assert!(
                            held || records.get(&id).is_none(),
                            "round {round}: the terminal was gone with its record"
                        );
                    }
                })
            };
            start.wait();
            close(&host, &id);
            looking.join().unwrap();
        }
    }
}
