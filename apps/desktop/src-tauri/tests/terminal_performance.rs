//! `npm run perf:terminal`, its host half (LC-291a, checklist 4.3; spec
//! § Testing Decisions: "Throughput, and reattaching 20 terminals"). A real
//! host process, a release build, driven through the app's own `HostClient`,
//! so every number here ends where the app hands a frame to the pane's Tauri
//! `Channel`: each frame is made the message the Channel carries. What the
//! webview does with a frame is `perf/terminal-trace.mjs`'s half.
//!
//! Four measurements, each against a budget decided for this harness (the
//! spec names the gate and no numbers; `perf/README.md` says where each one
//! comes from):
//!
//! - **reattach**: 20 terminals, each with more output than the host's
//!   10,000-line scrollback keeps, are left by one app and attached again by
//!   the next, all at once, as the panes of a project do at launch. All 20
//!   snapshots at the Channel within 750 ms, the warm-start budget: a relaunch
//!   may not take longer to get its terminals back than to start.
//! - **typing**: keystroke to echo at a bash prompt, one key at a time and in
//!   a burst at 100 keys a second sent one command at a time, as
//!   `terminalSession.ts` sends them: each waits for the one before it to
//!   answer. p95 within one 60 Hz frame (16.7 ms) both ways, so the host and
//!   the client leave the input → paint budget (50 ms p95) to the webview.
//! - **typing beside output** (LC-309v 12): the same keys 40 ms apart while a
//!   program writes about 1 MB/s to the same terminal, as an agent redrawing
//!   its screen does, and while another terminal writes as fast as it can.
//!   Same budget: joining output must not hold an echo back.
//! - **throughput**: 400,000 lines (about 27 MB) from the shell to the Channel, at
//!   10 MB/s or better: a 10 MB build log through in a second.
//!
//! Ignored by default: `perf/terminal-trace.mjs` builds the host and passes it
//! in `LONGCLAW_PERF_HOST`. `LONGCLAW_PERF_SNAPSHOT_OUT` names a file for one
//! reattach snapshot's bytes, which the webview half replays.
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Barrier, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use longclaw_desktop_lib::terminal::client::{FrameSink, HostClient, Launcher};
use longclaw_desktop_lib::terminal::TerminalFrame;
use longclaw_terminal_host::protocol::Size;
use tauri::ipc::InvokeResponseBody;

const TERMINALS: usize = 20;
/// A pane in a 1440×900 window, roughly.
const SIZE: Size = Size {
    cols: 120,
    rows: 40,
};
/// Past the host's 10,000-line scrollback, so every snapshot is the largest.
const FILL_LINES: usize = 12_000;
const REATTACH_ROUNDS: usize = 5;
const KEYS: usize = 200;
/// Keys per line before the line is killed (⌃U), short of the pane's width.
const KEYS_PER_LINE: usize = 50;
/// 100 keys a second: faster than anyone types, and than macOS key repeat.
const BURST_GAP: Duration = Duration::from_millis(10);
const THROUGHPUT_LINES: usize = 400_000;
const WAIT: Duration = Duration::from_secs(60);

const REATTACH_BUDGET_MS: f64 = 750.0;
const ECHO_BUDGET_MS: f64 = 16.7;
const THROUGHPUT_BUDGET_MB_S: f64 = 10.0;

/// Between keys typed beside output: 25 a second, a fast typist.
const BESIDE_GAP: Duration = Duration::from_millis(40);
/// Output with no letter in it, so a letter is an echo.
const DIGITS: &str = "0123456789 0123456789 0123456789 0123456789 0123456789 0123456789";

/// Letters a keystroke may be, chosen so nothing else the prompt prints is
/// one: `sh-3.2$ ` has an `s` and an `h`, and line editing prints none.
const LETTERS: &[u8] = b"abcdefgijklnopqrtuvwxyz";

/// A host process in a folder of its own, killed when the run ends.
struct Host {
    dir: PathBuf,
    child: Arc<Mutex<Option<Child>>>,
}

impl Drop for Host {
    fn drop(&mut self) {
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

impl Host {
    fn new() -> Host {
        let dir = std::env::temp_dir().join(format!("lctperf-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Host {
            dir,
            child: Arc::new(Mutex::new(None)),
        }
    }

    /// An app: a client that starts this host when it is gone, as the app's
    /// launcher would through launchd.
    fn app(&self) -> HostClient {
        let binary = PathBuf::from(
            std::env::var_os("LONGCLAW_PERF_HOST")
                .expect("LONGCLAW_PERF_HOST names the host build; run `npm run perf:terminal`"),
        );
        let (dir, child) = (self.dir.clone(), Arc::clone(&self.child));
        let launch: Launcher = Box::new(move || {
            let spawned = Command::new(&binary)
                .arg("--dir")
                .arg(&dir)
                .args(["--shell", "/bin/sh"])
                .spawn()?;
            *child.lock().unwrap() = Some(spawned);
            Ok(())
        });
        HostClient::new(self.dir.clone(), launch)
    }
}

/// A sink that makes each frame the pane's Channel message, then hands
/// it to the run with the moment it arrived.
fn channel() -> (FrameSink, Receiver<(Instant, TerminalFrame, usize)>) {
    let (sender, frames) = mpsc::channel();
    let sink: FrameSink = Box::new(move |frame| {
        let size = match frame.clone().into_message().expect("a frame serializes") {
            InvokeResponseBody::Json(json) => json.len(),
            InvokeResponseBody::Raw(bytes) => bytes.len(),
        };
        sender.send((Instant::now(), frame, size)).is_ok()
    });
    (sink, frames)
}

/// Wait for the snapshot, then for output holding `text`: when it came.
fn until(frames: &Receiver<(Instant, TerminalFrame, usize)>, text: &str) -> Instant {
    let started = Instant::now();
    let mut tail = String::new();
    loop {
        let left = WAIT.saturating_sub(started.elapsed());
        match frames.recv_timeout(left) {
            Ok((at, TerminalFrame::Output { bytes, .. }, _)) => {
                tail.push_str(&String::from_utf8_lossy(&bytes));
                if tail.contains(text) {
                    return at;
                }
                let keep = tail.len().saturating_sub(text.len());
                tail = tail.split_off(tail.floor_char_boundary(keep));
            }
            Ok((_, TerminalFrame::Snapshot { .. }, _)) => {}
            Ok((_, other, _)) => panic!("{other:?} before {text:?}"),
            Err(_) => panic!("never saw {text:?}"),
        }
    }
}

fn percentile(samples: &[f64], fraction: f64) -> f64 {
    let mut sorted = samples.to_vec();
    sorted.sort_by(f64::total_cmp);
    let rank = ((fraction * sorted.len() as f64).ceil() as usize).saturating_sub(1);
    sorted[rank.min(sorted.len() - 1)]
}

fn ms(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.0
}

fn round(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// `{"n":…,"p50":…,"p95":…,"max":…}`, and the same as a table row.
fn summary(name: &str, samples: &[f64]) -> serde_json::Value {
    let (p50, p95, max) = (
        round(percentile(samples, 0.5)),
        round(percentile(samples, 0.95)),
        round(percentile(samples, 1.0)),
    );
    println!("{name:<44}\t{}\t{p50}\t{p95}\t{max}", samples.len());
    serde_json::json!({ "n": samples.len(), "p50": p50, "p95": p95, "max": max })
}

/// 20 terminals full of coloured output, left by one app: their ids.
fn fill(host: &Host) -> Vec<String> {
    let app = host.app();
    let line = format!(
        "awk 'BEGIN{{for(i=1;i<={FILL_LINES};i++) printf \"\\033[3%dmline %05d\\033[0m the quick \
         brown fox jumps over the lazy dog, %d\\n\", i%8, i, i*7}}'; echo fill-$((20+2))-done\n"
    );
    let ids: Vec<String> = (0..TERMINALS)
        .map(|_| app.create(SIZE, None, None, None).expect("a terminal").id)
        .collect();
    for id in &ids {
        let (sink, frames) = channel();
        let attachment = app.attach(id, sink).expect("attached");
        app.input(id, line.as_bytes()).expect("typed");
        until(&frames, "fill-22-done");
        app.detach(id, attachment);
    }
    ids
}

/// Every terminal attached at once by a fresh app, `REATTACH_ROUNDS` times:
/// per round, when the last snapshot reached its Channel; per terminal, when
/// each did; and one snapshot's bytes.
fn reattach(host: &Host, ids: &[String]) -> (Vec<f64>, Vec<f64>, usize, Vec<u8>) {
    let (mut rounds, mut each, mut largest, mut kept) = (Vec::new(), Vec::new(), 0, Vec::new());
    for _ in 0..REATTACH_ROUNDS {
        let app = Arc::new(host.app());
        let barrier = Arc::new(Barrier::new(ids.len()));
        let started = Instant::now();
        let panes: Vec<_> = ids
            .iter()
            .map(|id| {
                let (id, app, barrier) = (id.clone(), Arc::clone(&app), Arc::clone(&barrier));
                thread::spawn(move || {
                    let (sink, frames) = channel();
                    barrier.wait();
                    let attachment = app.attach(&id, sink).expect("reattached");
                    match frames.recv_timeout(WAIT).expect("a snapshot") {
                        (at, TerminalFrame::Snapshot { bytes, .. }, json) => {
                            (id, attachment, at, bytes, json)
                        }
                        (_, other, _) => panic!("the first frame was {other:?}"),
                    }
                })
            })
            .collect();
        let mut last = started;
        for pane in panes {
            let (id, attachment, at, bytes, json) = pane.join().unwrap();
            each.push(ms(at.duration_since(started)));
            last = last.max(at);
            largest = largest.max(json);
            if kept.is_empty() {
                kept = bytes;
            }
            app.detach(&id, attachment);
        }
        rounds.push(ms(last.duration_since(started)));
    }
    (rounds, each, largest, kept)
}

/// Keystroke to echo at a prompt: one key at a time, then a burst sent one
/// command at a time. Per key, the echo's delay, and in the burst how long a
/// key waited for the one before it to answer.
fn typing(host: &Host) -> (Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>) {
    let app = Arc::new(host.app());
    let (id, attachment, frames) = at_a_prompt(&app);

    let key = |index: usize| LETTERS[index % LETTERS.len()];
    let kill_line = |app: &HostClient| {
        app.input(&id, b"\x15").unwrap();
        thread::sleep(Duration::from_millis(100));
    };

    // One key at a time, as someone typing does: each waits for its echo.
    let (mut command, mut echo) = (Vec::new(), Vec::new());
    for index in 0..KEYS {
        if index > 0 && index % KEYS_PER_LINE == 0 {
            kill_line(&app);
            while frames.try_recv().is_ok() {}
        }
        let letter = key(index);
        let sent = Instant::now();
        app.input(&id, &[letter]).unwrap();
        command.push(ms(sent.elapsed()));
        loop {
            match frames.recv_timeout(WAIT).expect("an echo") {
                (at, TerminalFrame::Output { bytes, .. }, _) if bytes.contains(&letter) => {
                    echo.push(ms(at.duration_since(sent)));
                    break;
                }
                _ => {}
            }
        }
        thread::sleep(Duration::from_millis(20));
    }
    kill_line(&app);
    while frames.try_recv().is_ok() {}

    // A burst, each key due `BURST_GAP` after the last and sent only once
    // the one before it has answered, as `terminalSession.ts` queues them.
    let echoes = thread::spawn(move || {
        let mut seen = Vec::new();
        while seen.len() < KEYS {
            match frames.recv_timeout(WAIT).expect("the burst's echoes") {
                (at, TerminalFrame::Output { bytes, .. }, _) => seen.extend(
                    bytes
                        .iter()
                        .filter(|b| LETTERS.contains(b))
                        .map(|letter| (at, *letter)),
                ),
                (_, other, _) => panic!("{other:?} during the burst"),
            }
        }
        seen
    });
    let started = Instant::now();
    let (mut due, mut waited) = (Vec::new(), Vec::new());
    // When the command before answered: a key due earlier waited for it.
    let mut answered = started;
    for index in 0..KEYS {
        if index > 0 && index % KEYS_PER_LINE == 0 {
            app.input(&id, b"\x15").unwrap();
            answered = Instant::now();
        }
        let at = started + BURST_GAP * index as u32;
        if let Some(early) = at.checked_duration_since(Instant::now()) {
            thread::sleep(early);
        }
        waited.push(ms(answered.saturating_duration_since(at)));
        due.push(at);
        app.input(&id, &[key(index)]).unwrap();
        answered = Instant::now();
    }
    let seen = echoes.join().unwrap();
    // Each echo is matched to its key by order, so the order must be the keys'.
    let echoed: Vec<u8> = seen.iter().map(|(_, letter)| *letter).collect();
    let typed: Vec<u8> = (0..KEYS).map(key).collect();
    assert_eq!(
        String::from_utf8_lossy(&echoed),
        String::from_utf8_lossy(&typed),
        "the burst's echoes are its keys, in order"
    );
    let burst: Vec<f64> = seen
        .iter()
        .zip(&due)
        .map(|((echoed, _), due)| ms(echoed.duration_since(*due)))
        .collect();
    app.detach(&id, attachment);
    (command, echo, burst, waited)
}

/// A terminal at a bash prompt with nothing more to say, and its frames.
fn at_a_prompt(app: &HostClient) -> (String, u64, Receiver<(Instant, TerminalFrame, usize)>) {
    let id = app.create(SIZE, None, None, None).expect("a terminal").id;
    let (sink, frames) = channel();
    let attachment = app.attach(&id, sink).expect("attached");
    app.input(&id, b"echo ready-$((1+1))\n").unwrap();
    until(&frames, "ready-2");
    thread::sleep(Duration::from_millis(200));
    while frames.try_recv().is_ok() {}
    (id, attachment, frames)
}

/// Keystroke to echo at a prompt while `program` writes: to the same terminal,
/// or to `another`.
fn typing_beside(host: &Host, program: &str, another: bool) -> Vec<f64> {
    let app = host.app();
    let (id, attachment, frames) = at_a_prompt(&app);
    // Its frames are read and dropped, as a pane's channel always is.
    let other = another.then(|| {
        let (id, attachment, frames) = at_a_prompt(&app);
        thread::spawn(move || while frames.recv().is_ok() {});
        (id, attachment)
    });
    let writer = other.as_ref().map_or(&id, |(id, _)| id);
    app.input(writer, format!("{program} &\n").as_bytes())
        .unwrap();
    thread::sleep(Duration::from_millis(500));
    // The command line's own letters.
    while frames.try_recv().is_ok() {}

    let mut echo = Vec::new();
    for index in 0..KEYS {
        if index > 0 && index % KEYS_PER_LINE == 0 {
            app.input(&id, b"\x15").unwrap();
            thread::sleep(Duration::from_millis(100));
        }
        let letter = LETTERS[index % LETTERS.len()];
        let sent = Instant::now();
        app.input(&id, &[letter]).unwrap();
        loop {
            match frames.recv_timeout(WAIT).expect("an echo") {
                (at, TerminalFrame::Output { bytes, .. }, _) if bytes.contains(&letter) => {
                    echo.push(ms(at.duration_since(sent)));
                    break;
                }
                (_, TerminalFrame::Output { .. }, _) => {}
                (_, other, _) => panic!("{other:?} beside output"),
            }
        }
        thread::sleep(BESIDE_GAP.saturating_sub(sent.elapsed()));
    }
    app.close(writer).expect("the program's terminal closes");
    if let Some((id, attachment)) = other {
        app.detach(&id, attachment);
    }
    app.detach(&id, attachment);
    echo
}

/// A burst of output from the shell to the Channel: bytes, frames, seconds.
fn throughput(host: &Host) -> (usize, usize, f64) {
    let app = host.app();
    let (id, attachment, frames) = at_a_prompt(&app);

    let line = format!(
        "awk 'BEGIN{{for(i=1;i<={THROUGHPUT_LINES};i++) printf \"throughput line %07d the quick \
         brown fox jumps over the lazy dog\\n\", i}}'; echo done-$((1+1))\n"
    );
    let sent = Instant::now();
    app.input(&id, line.as_bytes()).unwrap();
    let (mut bytes, mut count, mut tail) = (0, 0, String::new());
    let finished = loop {
        match frames.recv_timeout(WAIT).expect("output") {
            (at, TerminalFrame::Output { bytes: chunk, .. }, _) => {
                bytes += chunk.len();
                count += 1;
                tail.push_str(&String::from_utf8_lossy(&chunk));
                if tail.contains("done-2") {
                    break at;
                }
                let keep = tail.len().saturating_sub(8);
                tail = tail.split_off(tail.floor_char_boundary(keep));
            }
            (_, other, _) => panic!("{other:?} during the burst"),
        }
    };
    app.detach(&id, attachment);
    (bytes, count, finished.duration_since(sent).as_secs_f64())
}

#[test]
#[ignore = "run by `npm run perf:terminal`"]
fn terminal_performance() {
    let host = Host::new();
    let ids = fill(&host);
    let (rounds, each, largest, snapshot) = reattach(&host, &ids);
    if let Some(path) = std::env::var_os("LONGCLAW_PERF_SNAPSHOT_OUT") {
        std::fs::write(path, &snapshot).expect("the snapshot is written");
    }
    let (command, echo, burst, waited) = typing(&host);
    let steady = format!(
        "perl -e '$|=1;$b=\"{DIGITS}\\n\"x240;while(1){{syswrite STDOUT,$b;select(undef,undef,undef,0.016)}}'"
    );
    let beside = typing_beside(&host, &steady, false);
    let other = typing_beside(&host, &format!("yes '{DIGITS}'"), true);
    let (bytes, frames, seconds) = throughput(&host);
    let mb_s = round(bytes as f64 / 1_000_000.0 / seconds);

    println!("\nmeasurement\tn\tp50 ms\tp95 ms\tmax ms");
    let report = serde_json::json!({
        "terminals": TERMINALS,
        "cols": SIZE.cols,
        "rows": SIZE.rows,
        "snapshotBytes": snapshot.len(),
        "snapshotJsonBytes": largest,
        "reattachAll": summary("reattach: all 20 snapshots at the Channel", &rounds),
        "reattachEach": summary("reattach: each terminal's snapshot", &each),
        "inputCommand": summary("typing: input command, sent to answered", &command),
        "echo": summary("typing: keystroke to echo, one at a time", &echo),
        "burstEcho": summary("typing: keystroke to echo, 100 keys/s", &burst),
        "burstWait": summary("typing: wait behind the key before, 100 keys/s", &waited),
        "besideEcho": summary("typing: keystroke to echo, beside 1 MB/s", &beside),
        "otherEcho": summary("typing: keystroke to echo, another flat out", &other),
        "throughputMB": round(bytes as f64 / 1_000_000.0),
        "throughputFrames": frames,
        "throughputSeconds": round(seconds),
        "throughputMBs": mb_s,
    });
    println!(
        "throughput: {:.1} MB in {:.2} s, {mb_s} MB/s (each frame made the Channel's message)",
        bytes as f64 / 1_000_000.0,
        seconds
    );
    println!(
        "snapshot: {} bytes of repaint, {largest} as the Channel's JSON",
        snapshot.len()
    );
    println!("PERF-TERMINAL {report}");

    let mut over = Vec::new();
    if percentile(&rounds, 1.0) > REATTACH_BUDGET_MS {
        over.push(format!(
            "reattaching {TERMINALS} terminals took over {REATTACH_BUDGET_MS} ms"
        ));
    }
    for (name, samples) in [
        ("one key at a time", &echo),
        ("a 100 keys/s burst", &burst),
        ("beside steady output", &beside),
        ("beside another terminal flat out", &other),
    ] {
        if percentile(samples, 0.95) > ECHO_BUDGET_MS {
            over.push(format!(
                "keystroke to echo p95 over {ECHO_BUDGET_MS} ms, {name}"
            ));
        }
    }
    if mb_s < THROUGHPUT_BUDGET_MB_S {
        over.push(format!("throughput under {THROUGHPUT_BUDGET_MB_S} MB/s"));
    }
    assert!(over.is_empty(), "OVER BUDGET: {over:#?}");
    println!(
        "within budget: reattach ≤ {REATTACH_BUDGET_MS} ms, echo p95 ≤ {ECHO_BUDGET_MS} ms, \
         throughput ≥ {THROUGHPUT_BUDGET_MB_S} MB/s"
    );
}
