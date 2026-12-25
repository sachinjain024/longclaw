//! A pane's output, joined on its way to the webview (LC-309v 12).
//!
//! macOS hands the host a shell's output about a kilobyte at a time at most,
//! and each message to the webview costs it tens of microseconds whatever its
//! size: 30 MB crossed as 48,000 messages, and drawing it took three times as
//! long as the parsing did. So output that comes close behind other output is
//! sent with it. The first after a rest, which is what an echoed key is, goes
//! at once.

use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

use super::client::FrameSink;
use super::TerminalFrame;

/// How long after one message of output the next may be sent. A key's echo
/// behind other output waits this at most: a quarter of a 60 Hz frame.
const JOIN_FOR: Duration = Duration::from_millis(4);
/// A message this large is sent without waiting for more.
const JOIN_LIMIT: usize = 256 * 1024;

/// A sink that sends `sink` the same frames in the same order, from a thread
/// of its own, with output joined. It answers `false` once `sink` has.
pub(super) fn joined(mut sink: FrameSink) -> FrameSink {
    let (sender, frames) = mpsc::channel();
    thread::spawn(move || send_joined(&frames, &mut sink));
    Box::new(move |frame| sender.send(frame).is_ok())
}

fn send_joined(frames: &Receiver<TerminalFrame>, sink: &mut FrameSink) {
    // When output may next be sent, and a frame that ended a join.
    let mut due = Instant::now();
    let mut after = None;
    while let Some(frame) = after.take().or_else(|| frames.recv().ok()) {
        let TerminalFrame::Output { mut bytes, at } = frame else {
            if !sink(frame) {
                return;
            }
            continue;
        };
        while bytes.len() < JOIN_LIMIT {
            // Past `due` this still takes what has already come.
            match frames.recv_timeout(due.saturating_duration_since(Instant::now())) {
                Ok(TerminalFrame::Output { bytes: more, .. }) => bytes.extend_from_slice(&more),
                Ok(other) => {
                    after = Some(other);
                    break;
                }
                // Time is up, or the stream is over and this is its end.
                Err(_) => break,
            }
        }
        // `at` is the first's: a copy in joined output is as old as that.
        if !sink(TerminalFrame::Output { bytes, at }) {
            return;
        }
        due = Instant::now() + JOIN_FOR;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn output(bytes: &[u8], at: u64) -> TerminalFrame {
        TerminalFrame::Output {
            bytes: bytes.to_vec(),
            at,
        }
    }

    /// What `frames`, all there already and then over, reach the sink as.
    fn sent(frames: Vec<TerminalFrame>) -> Vec<TerminalFrame> {
        let (sender, receiver) = mpsc::channel();
        for frame in frames {
            sender.send(frame).unwrap();
        }
        drop(sender);
        let (seen, sink_saw) = mpsc::channel();
        let mut sink: FrameSink = Box::new(move |frame| seen.send(frame).is_ok());
        send_joined(&receiver, &mut sink);
        drop(sink);
        sink_saw.into_iter().collect()
    }

    #[test]
    fn output_that_waits_is_sent_as_one_in_order() {
        assert_eq!(
            sent(vec![output(b"a", 1), output(b"b", 2), output(b"c", 3)]),
            vec![output(b"abc", 1)]
        );
    }

    #[test]
    fn no_other_frame_is_joined_or_overtaken() {
        let exit = TerminalFrame::Exit {
            code: Some(0),
            signal: None,
        };
        assert_eq!(
            sent(vec![
                output(b"a", 1),
                output(b"b", 2),
                TerminalFrame::Cleared,
                output(b"c", 3),
                exit.clone(),
            ]),
            vec![
                output(b"ab", 1),
                TerminalFrame::Cleared,
                output(b"c", 3),
                exit
            ]
        );
    }

    #[test]
    fn a_large_message_does_not_wait_for_more() {
        let large = vec![b'x'; JOIN_LIMIT];
        assert_eq!(
            sent(vec![output(&large, 1), output(b"y", 2)]),
            vec![output(&large, 1), output(b"y", 2)]
        );
    }

    #[test]
    fn output_after_a_rest_is_sent_while_the_stream_is_open() {
        let (seen, sink_saw) = mpsc::channel();
        let mut sink = joined(Box::new(move |frame| seen.send(frame).is_ok()));
        for key in [b"a", b"b"] {
            assert!(sink(output(key, 1)));
            assert_eq!(
                sink_saw.recv_timeout(Duration::from_secs(5)).unwrap(),
                output(key, 1)
            );
        }
    }

    #[test]
    fn a_sink_nobody_hears_ends_the_stream() {
        let mut sink = joined(Box::new(|_| false));
        let started = Instant::now();
        while sink(TerminalFrame::Cleared) {
            assert!(started.elapsed() < Duration::from_secs(5), "still heard");
            thread::sleep(Duration::from_millis(1));
        }
    }
}
