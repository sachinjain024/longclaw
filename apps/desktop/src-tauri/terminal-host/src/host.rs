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

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::File;
use std::io::{self, Read, Write};
use std::mem;
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::ExitStatusExt;
use std::path::PathBuf;
use std::process::Child;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

use alacritty_terminal::event::{Event, EventListener};
use alacritty_terminal::term::{Config, Term};
use alacritty_terminal::vte::ansi::Processor;

use crate::claim::peer_allowed;
use crate::protocol::{
    read_frame, write_frame, ErrorCode, HostError, Message, Request, Size, TerminalId,
    TerminalInfo, MAX_FRAME, PROTOCOL_VERSION,
};
use crate::pty::{self, Spawn};
use crate::snapshot::snapshot_within;

/// Lines of scrollback a model keeps, and the most a snapshot carries.
const SCROLLBACK: usize = 10_000;

/// Room in a snapshot frame for the title, which follows the repaint.
const TITLE_ROOM: usize = 64 * 1024;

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
}

/// Serve `listener` until it fails.
pub fn serve(listener: &UnixListener, options: Options) -> io::Result<()> {
    let host = Arc::new(Host {
        lang: pty::lang(),
        options,
        terminals: Mutex::new(HashMap::new()),
        next_id: AtomicU64::new(1),
        next_connection: AtomicU64::new(1),
    });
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
    terminals: Mutex<HashMap<TerminalId, Arc<Terminal>>>,
    next_id: AtomicU64,
    next_connection: AtomicU64,
}

struct Terminal {
    id: TerminalId,
    pid: u32,
    master: Arc<File>,
    state: Mutex<State>,
    /// How many clients are attached, kept equal to `State::subscribers`'s
    /// length. The model answers terminal queries itself only while this is
    /// zero, because an attached client's own terminal answers them.
    attached: Arc<AtomicUsize>,
    /// The last title the shell set, which the header names the terminal by.
    title: Arc<Mutex<Option<String>>>,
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
            Event::Title(title) => *self.title.lock().unwrap() = Some(title),
            Event::ResetTitle => *self.title.lock().unwrap() = None,
            _ => {}
        }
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
        while let Ok(Some(frame)) = read_frame(&mut reader) {
            let outcome = frame
                .decode::<Request>()
                .map_err(|error| HostError::new(ErrorCode::BadRequest, error.to_string()))
                .and_then(|request| {
                    self.request(request, frame.payload, connection, &sender, &mut attached)
                });
            if let Err(error) = outcome {
                let _ = sender.send((Message::Error(error), Vec::new()));
            }
        }
        // The client is gone: leave every terminal it was attached to, which
        // drops the last senders and ends the writer.
        for terminal in attached {
            terminal.detach(connection);
        }
        drop(sender);
        let _ = writing.join();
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
                    handoff: false,
                };
                let _ = sender.send((hello, Vec::new()));
            }
            Request::Create { size, cwd, ticket } => {
                let terminal = self.create(valid(size)?, cwd, ticket)?;
                let created = Message::Created {
                    id: terminal.id.clone(),
                    pid: terminal.pid,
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
                let terminals = self
                    .terminals
                    .lock()
                    .unwrap()
                    .values()
                    .map(|terminal| terminal.info())
                    .collect();
                let _ = sender.send((Message::Terminals { terminals }, Vec::new()));
            }
        }
        Ok(())
    }

    fn terminal(&self, id: &TerminalId) -> Result<Arc<Terminal>, HostError> {
        self.terminals
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| {
                HostError::new(ErrorCode::UnknownTerminal, format!("No terminal {id}."))
                    .with("id", id.to_string())
            })
    }

    fn create(
        &self,
        size: Size,
        cwd: Option<PathBuf>,
        ticket: Option<String>,
    ) -> Result<Arc<Terminal>, HostError> {
        let id = TerminalId(format!("t{}", self.next_id.fetch_add(1, Ordering::SeqCst)));
        // A project root that is not a folder is not where the shell starts,
        // so the shell is not told it is.
        let root = cwd.filter(|cwd| cwd.is_dir());
        let shell = pty::spawn(Spawn {
            program: self.options.shell.clone(),
            env: self.environment(&id, root.as_ref(), ticket),
            cwd: root,
            size,
        })
        .map_err(|error| {
            HostError::new(
                ErrorCode::SpawnFailed,
                format!("The shell did not start: {error}."),
            )
        })?;

        let attached = Arc::new(AtomicUsize::new(0));
        let title = Arc::new(Mutex::new(None));
        let answers = Arc::new(Mutex::new(Vec::new()));
        let term = Term::new(
            Config {
                scrolling_history: SCROLLBACK,
                ..Config::default()
            },
            &size,
            Responder {
                attached: Arc::clone(&attached),
                title: Arc::clone(&title),
                answers: Arc::clone(&answers),
            },
        );
        let terminal = Arc::new(Terminal {
            id: id.clone(),
            pid: shell.child.id(),
            master: Arc::new(shell.master),
            state: Mutex::new(State {
                term,
                parser: Processor::new(),
                subscribers: Vec::new(),
                exit: None,
                size,
            }),
            attached,
            title,
            answers,
        });
        self.terminals
            .lock()
            .unwrap()
            .insert(id, Arc::clone(&terminal));

        let reading = Arc::clone(&terminal);
        let child = shell.child;
        thread::spawn(move || {
            reading.read();
            reading.exited(child);
        });
        Ok(terminal)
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
    /// Read the PTY until it closes.
    fn read(&self) {
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            // EIO, not 0, is how macOS says the other side has closed.
            let count = match (&*self.master).read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(count) => count,
            };
            let bytes = &buffer[..count];
            {
                let mut state = self.state.lock().unwrap();
                let State { term, parser, .. } = &mut *state;
                parser.advance(term, bytes);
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

    /// The PTY has closed: collect the shell's status and send the exit, the
    /// terminal's last frame.
    fn exited(&self, mut child: Child) {
        let status = child.wait().ok();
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
        let mut repaint = snapshot_within(&mut state.term, SCROLLBACK, limit);
        if let Some(title) = self.title.lock().unwrap().as_deref() {
            let title: String = title.chars().take(1024).collect();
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

    fn info(&self) -> TerminalInfo {
        TerminalInfo {
            id: self.id.clone(),
            pid: self.pid,
            exited: self.state.lock().unwrap().exit.is_some(),
            attached: self.attached.load(Ordering::SeqCst),
        }
    }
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
