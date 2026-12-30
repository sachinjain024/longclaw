//! A local update server that records every request, a clock a test moves by
//! hand, and an app on Tauri's test runtime with the plugin added.

// Each test file uses its own part of this.
#![allow(dead_code)]

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::thread;

use longshell_core::AppNames;
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::Manager;
use tauri_plugin_longshell_updater::{Builder, Clock, ThisCopy, UpdatePath};

pub const NAMES: AppNames = AppNames {
    display: "Notes",
    file_tag: "notes",
};

/// Not a real key. No test here downloads anything to check against it.
pub const KEY: &str = "bm90IGEgcmVhbCBrZXk=";

pub const DAY: u64 = 24 * 60 * 60 * 1000;
pub const HOUR: u64 = 60 * 60 * 1000;

/// What the server says when it is asked.
#[derive(Clone, Copy, PartialEq)]
pub enum Answer {
    /// The running version is the newest.
    NothingNewer,
    /// A newer version, whose file is at `file_host`.
    Newer { file_host: &'static str },
    /// The server is broken.
    Fails,
}

/// A server on this machine that answers a check and remembers each one.
pub struct UpdateServer {
    port: u16,
    answer: Arc<Mutex<Answer>>,
    requests: Arc<Mutex<Vec<String>>>,
}

impl UpdateServer {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
        let port = listener.local_addr().unwrap().port();
        let answer = Arc::new(Mutex::new(Answer::NothingNewer));
        let requests = Arc::new(Mutex::new(Vec::new()));
        let (says, seen) = (answer.clone(), requests.clone());
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut request = Vec::new();
                let mut byte = [0u8; 1];
                while !request.ends_with(b"\r\n\r\n") {
                    match stream.read(&mut byte) {
                        Ok(1) => request.push(byte[0]),
                        _ => break,
                    }
                }
                let line = String::from_utf8_lossy(&request)
                    .lines()
                    .next()
                    .unwrap_or_default()
                    .to_owned();
                seen.lock().unwrap().push(line);
                let (status, body) = match *says.lock().unwrap() {
                    Answer::NothingNewer => ("204 No Content", String::new()),
                    Answer::Fails => ("500 Internal Server Error", String::new()),
                    Answer::Newer { file_host } => (
                        "200 OK",
                        format!(
                            r#"{{"version":"99.0.0","url":"http://{file_host}:{port}/app.tar.gz","signature":"bm9uZQ==","notes":"A fix.","pub_date":"2026-09-19T10:00:00Z"}}"#
                        ),
                    ),
                };
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        Self {
            port,
            answer,
            requests,
        }
    }

    /// The address an app is given to ask.
    pub fn address(&self) -> String {
        format!("http://127.0.0.1:{}/latest.json", self.port)
    }

    pub fn answer(&self, answer: Answer) {
        *self.answer.lock().unwrap() = answer;
    }

    /// How many requests the server has seen, of any kind.
    pub fn requests(&self) -> usize {
        self.requests.lock().unwrap().len()
    }
}

/// A clock that starts at nine in the morning of some day and moves only
/// when a test moves it.
pub struct TestClock(Mutex<u64>);

pub const NINE: u64 = 400 * DAY + 9 * HOUR;

impl TestClock {
    pub fn at_nine() -> Arc<Self> {
        Arc::new(Self(Mutex::new(NINE)))
    }

    pub fn advance(&self, ms: u64) {
        *self.0.lock().unwrap() += ms;
    }

    pub fn set(&self, ms: u64) {
        *self.0.lock().unwrap() = ms;
    }
}

impl Clock for TestClock {
    fn now_ms(&self) -> u64 {
        *self.0.lock().unwrap()
    }
}

/// One run of an app. Opening another is a relaunch: what the first tried is
/// forgotten, and only what the test stored is passed back in.
pub struct Run {
    // Kept so the app lives as long as the test uses its updates.
    _app: tauri::App<MockRuntime>,
    pub updates: Arc<UpdatePath>,
}

/// The plugin as an app would add it, pointed at `server`.
pub fn builder(server: &UpdateServer, clock: &Arc<TestClock>) -> Builder {
    Builder::new(NAMES, &["127.0.0.1"])
        .update_address(server.address())
        .public_key(KEY)
        .clock(clock.clone())
        // A test binary is a development build, which checks nothing. These
        // tests are about a copy that can check.
        .this_copy(ThisCopy::ChecksOnly)
}

pub fn open(builder: Builder) -> Run {
    let app = builder
        .add_to(mock_builder())
        .build(mock_context(noop_assets()))
        .expect("the app starts");
    let updates = Arc::clone(app.state::<Arc<UpdatePath>>().inner());
    Run { _app: app, updates }
}
