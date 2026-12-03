//! The host: shells, their screen models, and the clients attached to them.
//!
//! Each terminal has one reader thread. It reads the PTY, feeds the bytes to
//! the screen model and forwards them to every attached client, all under the
//! terminal's lock. Attaching takes the same lock to render the snapshot and
//! join the subscribers, so a client sees every byte exactly once: before the
//! snapshot's point, inside it, and after it, on the stream.
//!
//! Each connection has a writer thread fed by a channel, so a slow client
//! never holds a terminal's lock while its socket drains.

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::ExitStatusExt;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

use alacritty_terminal::event::{Event, EventListener};
use alacritty_terminal::term::test::TermSize;
use alacritty_terminal::term::{Config, Term};
use alacritty_terminal::vte::ansi::Processor;
use serde_json::{json, Value};

use crate::protocol::{read_frame, write_frame, Frame, PROTOCOL_VERSION};
use crate::pty::{self, Spawn};
use crate::snapshot::snapshot;

/// Lines of scrollback a model keeps, and a snapshot carries.
const SCROLLBACK: usize = 10_000;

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
pub fn serve(listener: UnixListener, options: Options) -> io::Result<()> {
    let host = Arc::new(Host {
        options,
        terminals: Mutex::new(HashMap::new()),
        next_id: AtomicU64::new(1),
        next_connection: AtomicU64::new(1),
    });
    for stream in listener.incoming() {
        let stream = stream?;
        let host = Arc::clone(&host);
        thread::spawn(move || host.connection(stream));
    }
    Ok(())
}

struct Host {
    options: Options,
    terminals: Mutex<HashMap<String, Arc<Terminal>>>,
    next_id: AtomicU64,
    next_connection: AtomicU64,
}

struct Terminal {
    id: String,
    pid: u32,
    master: Arc<File>,
    state: Mutex<State>,
    /// How many clients are attached: the model answers terminal queries
    /// itself only while this is zero, because an attached client's own
    /// terminal answers them.
    attached: Arc<AtomicUsize>,
    /// The last title the shell set, which the header names the terminal by.
    title: Arc<Mutex<Option<String>>>,
}

struct State {
    term: Term<Responder>,
    parser: Processor,
    subscribers: Vec<(u64, Sender<Frame>)>,
    exit: Option<Value>,
    cols: u16,
    rows: u16,
}

/// The model's event sink. Answers queries (cursor position, device
/// attributes) on the PTY while no client is attached, and keeps the title.
#[derive(Clone)]
struct Responder {
    master: Arc<File>,
    attached: Arc<AtomicUsize>,
    title: Arc<Mutex<Option<String>>>,
}

impl EventListener for Responder {
    fn send_event(&self, event: Event) {
        match event {
            Event::PtyWrite(text) if self.attached.load(Ordering::SeqCst) == 0 => {
                let _ = (&*self.master).write_all(text.as_bytes());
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
        let (sender, receiver) = mpsc::channel::<Frame>();
        let Ok(mut writer) = stream.try_clone() else {
            return;
        };
        let writing = thread::spawn(move || {
            for frame in receiver {
                if write_frame(&mut writer, &frame).is_err() {
                    break;
                }
            }
        });

        let mut reader = stream;
        let mut attached: Vec<Arc<Terminal>> = Vec::new();
        while let Ok(Some(frame)) = read_frame(&mut reader) {
            if let Err(message) = self.request(&frame, connection, &sender, &mut attached) {
                let _ = sender.send(Frame::new(json!({ "type": "error", "message": message })));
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
        frame: &Frame,
        connection: u64,
        sender: &Sender<Frame>,
        attached: &mut Vec<Arc<Terminal>>,
    ) -> Result<(), String> {
        match frame.kind() {
            "hello" => {
                let _ = sender.send(Frame::new(json!({
                    "type": "hello",
                    "protocolVersion": PROTOCOL_VERSION,
                    "handoff": false,
                })));
            }
            "create" => {
                let cols = dimension(frame, "cols")?;
                let rows = dimension(frame, "rows")?;
                let cwd = frame.str("cwd").map(PathBuf::from);
                let terminal = self.create(cols, rows, cwd).map_err(|e| e.to_string())?;
                let _ = sender.send(Frame::new(json!({
                    "type": "created",
                    "id": terminal.id,
                    "pid": terminal.pid,
                })));
            }
            "attach" => {
                let terminal = self.terminal(frame)?;
                terminal.attach(connection, sender.clone());
                if !attached.iter().any(|t| Arc::ptr_eq(t, &terminal)) {
                    attached.push(terminal);
                }
            }
            "detach" => {
                let terminal = self.terminal(frame)?;
                terminal.detach(connection);
                attached.retain(|t| !Arc::ptr_eq(t, &terminal));
            }
            "input" => {
                let terminal = self.terminal(frame)?;
                (&*terminal.master)
                    .write_all(&frame.payload)
                    .map_err(|e| e.to_string())?;
            }
            "resize" => {
                let terminal = self.terminal(frame)?;
                terminal.resize(dimension(frame, "cols")?, dimension(frame, "rows")?)?;
            }
            "list" => {
                let terminals: Vec<Value> = self
                    .terminals
                    .lock()
                    .unwrap()
                    .values()
                    .map(|t| {
                        json!({
                            "id": t.id,
                            "pid": t.pid,
                            "exited": t.state.lock().unwrap().exit.is_some(),
                            "attached": t.attached.load(Ordering::SeqCst),
                        })
                    })
                    .collect();
                let _ = sender.send(Frame::new(
                    json!({ "type": "terminals", "terminals": terminals }),
                ));
            }
            other => return Err(format!("unknown request type {other:?}")),
        }
        Ok(())
    }

    fn terminal(&self, frame: &Frame) -> Result<Arc<Terminal>, String> {
        let id = frame.str("id").ok_or("the request has no id")?;
        self.terminals
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| format!("no terminal {id:?}"))
    }

    fn create(&self, cols: u16, rows: u16, cwd: Option<PathBuf>) -> io::Result<Arc<Terminal>> {
        let id = format!("t{}", self.next_id.fetch_add(1, Ordering::SeqCst));
        let mut env: Vec<(OsString, OsString)> = vec![
            ("TERM".into(), "xterm-256color".into()),
            ("COLORTERM".into(), "truecolor".into()),
            ("TERM_PROGRAM".into(), "LongClaw".into()),
            (
                "TERM_PROGRAM_VERSION".into(),
                env!("CARGO_PKG_VERSION").into(),
            ),
            ("LONGCLAW_TERMINAL_ID".into(), id.clone().into()),
            (
                "LONGCLAW_TERMINAL_SOCKET".into(),
                self.options.socket.clone().into(),
            ),
        ];
        if std::env::var_os("LANG").is_none() {
            env.push(("LANG".into(), "en_US.UTF-8".into()));
        }
        if let Some(cwd) = &cwd {
            env.push(("LONGCLAW_PROJECT_ROOT".into(), cwd.clone().into()));
        }
        let shell = pty::spawn(Spawn {
            program: self.options.shell.clone(),
            cwd,
            cols,
            rows,
            env,
        })?;
        let master = Arc::new(shell.master);
        let attached = Arc::new(AtomicUsize::new(0));
        let title = Arc::new(Mutex::new(None));
        let responder = Responder {
            master: Arc::clone(&master),
            attached: Arc::clone(&attached),
            title: Arc::clone(&title),
        };
        let term = Term::new(
            Config {
                scrolling_history: SCROLLBACK,
                ..Config::default()
            },
            &TermSize::new(cols as usize, rows as usize),
            responder,
        );
        let terminal = Arc::new(Terminal {
            id: id.clone(),
            pid: shell.child.id(),
            master: Arc::clone(&master),
            state: Mutex::new(State {
                term,
                parser: Processor::new(),
                subscribers: Vec::new(),
                exit: None,
                cols,
                rows,
            }),
            attached,
            title,
        });
        self.terminals
            .lock()
            .unwrap()
            .insert(id, Arc::clone(&terminal));
        let reading = Arc::clone(&terminal);
        let mut child = shell.child;
        thread::spawn(move || reading.read(&mut child));
        Ok(terminal)
    }
}

impl Terminal {
    /// Read the PTY until the shell is gone, then report how it ended.
    fn read(&self, child: &mut std::process::Child) {
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            // EIO, not 0, is how macOS says the other side has closed.
            let count = match (&*self.master).read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(count) => count,
            };
            let bytes = &buffer[..count];
            let mut state = self.state.lock().unwrap();
            let State { term, parser, .. } = &mut *state;
            parser.advance(term, bytes);
            let frame =
                Frame::with_payload(json!({ "type": "output", "id": self.id }), bytes.to_vec());
            self.broadcast(&mut state, frame);
        }
        let status = child.wait().ok();
        let exit = json!({
            "type": "exit",
            "id": self.id,
            "code": status.and_then(|s| s.code()),
            "signal": status.and_then(|s| s.signal()),
        });
        let mut state = self.state.lock().unwrap();
        state.exit = Some(exit.clone());
        self.broadcast(&mut state, Frame::new(exit));
    }

    fn broadcast(&self, state: &mut State, frame: Frame) {
        state
            .subscribers
            .retain(|(_, sender)| sender.send(frame.clone()).is_ok());
        self.attached
            .store(state.subscribers.len(), Ordering::SeqCst);
    }

    /// Send the snapshot, then join the stream: one lock, so nothing is lost
    /// or sent twice between the two. A terminal that has exited sends its
    /// last screen and its exit.
    fn attach(&self, connection: u64, sender: Sender<Frame>) {
        let mut state = self.state.lock().unwrap();
        let mut repaint = snapshot(&mut state.term, SCROLLBACK);
        if let Some(title) = self.title.lock().unwrap().clone() {
            repaint.extend_from_slice(format!("\x1b]2;{title}\x07").as_bytes());
        }
        let _ = sender.send(Frame::with_payload(
            json!({ "type": "snapshot", "id": self.id, "cols": state.cols, "rows": state.rows }),
            repaint,
        ));
        if let Some(exit) = state.exit.clone() {
            let _ = sender.send(Frame::new(exit));
            return;
        }
        state.subscribers.retain(|(id, _)| *id != connection);
        state.subscribers.push((connection, sender));
        self.attached
            .store(state.subscribers.len(), Ordering::SeqCst);
    }

    fn detach(&self, connection: u64) {
        let mut state = self.state.lock().unwrap();
        state.subscribers.retain(|(id, _)| *id != connection);
        self.attached
            .store(state.subscribers.len(), Ordering::SeqCst);
    }

    fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        let mut state = self.state.lock().unwrap();
        if state.exit.is_some() {
            return Ok(());
        }
        // The model first, so the program's redraw lands on the new size.
        state
            .term
            .resize(TermSize::new(cols as usize, rows as usize));
        state.cols = cols;
        state.rows = rows;
        pty::resize(&self.master, cols, rows).map_err(|e| e.to_string())
    }
}

/// A `cols` or `rows` field: a whole number from 2 to 1000.
fn dimension(frame: &Frame, key: &str) -> Result<u16, String> {
    frame
        .u64(key)
        .filter(|value| (2..=1000).contains(value))
        .map(|value| value as u16)
        .ok_or_else(|| format!("{key} must be a whole number from 2 to 1000"))
}
