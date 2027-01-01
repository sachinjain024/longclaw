//! The saves running in this process, and the hold a restart takes on them.
//!
//! A restart never interrupts a save. An app that is about to end its own
//! process, to open a new version of itself, takes a [`RestartHold`] first:
//!
//! - **It is granted only when no save is running.** Checking that and
//!   granting it are one step, under one lock, so no save can begin between
//!   them.
//! - **While it is held, a new save is refused before it writes anything,**
//!   with [`ErrorCode::Restarting`](crate::ErrorCode::Restarting). It is not
//!   queued: a queued save would vanish with the process.
//! - **The app's last writes** go through
//!   [`atomic_write_at_exit`](crate::atomic_write_at_exit), which the hold
//!   does not refuse and which only shutdown code calls. Where a process is
//!   ended with no exit event, [`make_last_writes`] makes the ones that were
//!   registered with [`on_last_writes`].
//! - **One save can be several writes.** An app marks the whole operation
//!   with [`begin_save`], and the hold is not granted until the [`Save`] it
//!   returns is dropped.

use std::cell::RefCell;
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};

use crate::error::{Error, Result};
use crate::AppNames;

/// What is running, and whether a restart holds new saves off. One lock over
/// both is what makes "no save is running" and "the hold is granted" a single
/// step.
struct Saves {
    /// Writes and marked saves that have begun and not ended. A write inside
    /// a marked save counts as well, so this is not a number of operations:
    /// only whether it is zero means anything.
    running: usize,
    held: bool,
}

static SAVES: Mutex<Saves> = Mutex::new(Saves {
    running: 0,
    held: false,
});

/// Signalled when the last running save ends, and when the hold is released.
static CHANGED: Condvar = Condvar::new();

/// Nothing panics while this lock is held, so a poisoned one still holds a
/// true count. Refusing every save after some other thread's panic would be
/// worse than reading it.
fn saves() -> MutexGuard<'static, Saves> {
    SAVES.lock().unwrap_or_else(PoisonError::into_inner)
}

/// How many writes and marked saves are running right now, across the whole
/// process. Zero means the disk has settled.
///
/// The count lives with the write and not beside the button that reads it. A
/// webview knows what it asked for; this knows what is actually outstanding
/// on disk, including a write the webview did not start.
pub fn writes_in_flight() -> usize {
    saves().running
}

/// One save, from its beginning to its end. While one is alive, no
/// [`RestartHold`] is granted.
///
/// Every write this crate makes is one of these for as long as it runs. An
/// operation that makes several writes holds one of its own around all of
/// them, from [`begin_save`], so a restart cannot fall between two of them.
#[must_use = "the save ends when this is dropped"]
#[derive(Debug)]
pub struct Save(());

impl Save {
    /// Begins a save, unless a restart holds new ones off. `path` is the file
    /// a single write is for, which the refusal then names.
    pub(crate) fn begin(app: &AppNames, action: &str, path: Option<&Path>) -> Result<Self> {
        let mut saves = saves();
        if saves.held {
            return Err(Error::restarting(app, action, path));
        }
        saves.running += 1;
        Ok(Self(()))
    }
}

impl Drop for Save {
    fn drop(&mut self) {
        let mut saves = saves();
        saves.running -= 1;
        if saves.running == 0 {
            CHANGED.notify_all();
        }
    }
}

/// Marks an operation of several writes as one save.
///
/// Hold what it returns until the last write is done. A [`RestartHold`] wanted
/// in between is not granted until then, so the writes inside are never
/// refused part way: either the whole operation is refused here, before it
/// has written anything, or all of it runs.
///
/// `action` is what the person was doing, such as `Attaching a file`, and the
/// refusal carries it.
///
/// The writes need not be on the thread that began the save.
pub fn begin_save(app: &AppNames, action: &str) -> Result<Save> {
    Save::begin(app, action, None)
}

/// Holds new saves off while the app ends its process to restart.
///
/// Dropping it releases the hold, and saves begin again. An app that goes on
/// to restart never drops it.
#[must_use = "the hold is released when this is dropped"]
#[derive(Debug)]
pub struct RestartHold(());

impl RestartHold {
    /// Takes the hold if no save is running, and says no otherwise. `None`
    /// too when the hold is already taken.
    pub fn try_take() -> Option<Self> {
        let mut saves = saves();
        if saves.running > 0 || saves.held {
            return None;
        }
        saves.held = true;
        Some(Self(()))
    }

    /// Waits for every running save to end, then takes the hold.
    ///
    /// A save that begins while this waits is not refused, and is waited for
    /// as well: the hold is granted at the first moment nothing is running.
    /// This blocks, so call it from a thread that may.
    pub fn take_after_saves() -> Self {
        let mut saves = saves();
        if saves.running > 0 {
            let running = saves.running;
            // The hook runs with the lock released, so that what it does may
            // end a save.
            drop(saves);
            if let Some(waiting) = HOLD_SEAMS.with(|cell| cell.borrow().waiting.clone()) {
                waiting(running);
            }
            saves = self::saves();
        }
        while saves.running > 0 || saves.held {
            saves = CHANGED.wait(saves).unwrap_or_else(PoisonError::into_inner);
        }
        saves.held = true;
        Self(())
    }
}

impl Drop for RestartHold {
    fn drop(&mut self) {
        saves().held = false;
        CHANGED.notify_all();
    }
}

type LastWrite = Arc<dyn Fn() + Send + Sync>;

static LAST_WRITES: Mutex<Vec<LastWrite>> = Mutex::new(Vec::new());

/// Registers one of the app's last writes, for a process that is ended with
/// no exit event: on Windows, an update's installer is started and the app
/// ends at once.
///
/// It runs with new saves held off, so it writes with
/// [`atomic_write_at_exit`](crate::atomic_write_at_exit). It cannot stop the
/// process from ending, and it may run more than once: an installer that
/// does not start leaves the app running. An app that ends in the usual way
/// does not run it, so what must be written then as well belongs in the exit
/// event too.
pub fn on_last_writes(write: impl Fn() + Send + Sync + 'static) {
    LAST_WRITES
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .push(Arc::new(write));
}

/// Makes every write registered with [`on_last_writes`], in the order they
/// were registered. Only the code that is about to end the process calls it,
/// with the [`RestartHold`] taken.
pub fn make_last_writes() {
    // Run with the lock released, so that a write may register another.
    let writes = LAST_WRITES
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone();
    for write in writes {
        write();
    }
}

/// What runs when [`RestartHold::take_after_saves`] finds saves running,
/// before it waits for them, given how many there are.
pub type WaitingForSaves = Arc<dyn Fn(usize) + Send + Sync>;

/// Hooks that let a test drive the hold. Production never installs any.
///
/// They are public for the reason [`ReplaceSeams`](crate::ReplaceSeams) are:
/// what is under test is an order of events, and a test that waits for it to
/// happen by luck shows nothing. They are installed on the calling thread,
/// and read by the thread that asks for the hold.
#[derive(Clone, Default)]
pub struct HoldSeams {
    /// Runs once, when the hold is wanted and a save is running, with no lock
    /// held. A test ends the save from here, which shows that the hold waited
    /// for it.
    pub waiting: Option<WaitingForSaves>,
}

thread_local! {
    static HOLD_SEAMS: RefCell<HoldSeams> = RefCell::new(HoldSeams::default());
}

pub fn install_hold_seams(seams: HoldSeams) {
    HOLD_SEAMS.with(|cell| *cell.borrow_mut() = seams);
}

pub fn clear_hold_seams() {
    HOLD_SEAMS.with(|cell| *cell.borrow_mut() = HoldSeams::default());
}
