use std::collections::BTreeMap;
use std::fmt::{Display, Formatter};
use std::io;
use std::path::Path;

use serde::Serialize;

use crate::AppNames;

pub type Result<T> = std::result::Result<T, Error>;

/// What went wrong, for code to act on. Only generic codes belong here: an app
/// with its own set converts these to it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The file is no longer the version the caller read.
    Conflict,
    PermissionDenied,
    Io,
    /// The operation cannot be done here, and nothing was changed. Its own
    /// code, and never an ordinary I/O failure: see [`UnsupportedReason`].
    Unsupported,
    /// The app is ending its process to restart, and holds new saves off.
    /// Nothing was written. It is recoverable: the same save works once the
    /// app is open again, or if the restart does not happen after all.
    Restarting,
}

/// Why an operation is [`ErrorCode::Unsupported`]: the `reason` in the error's
/// context. A closed set, since an app switches on it to say what would help.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnsupportedReason {
    /// This system has no way to do it.
    Platform,
    /// This disk cannot do it. Another one may.
    Volume,
    /// This copy of the app cannot do it.
    Install,
}

impl UnsupportedReason {
    /// Every reason, for an app that pins the set.
    pub const ALL: [Self; 3] = [Self::Platform, Self::Volume, Self::Install];

    /// The value the `reason` context entry carries.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Platform => "platform",
            Self::Volume => "volume",
            Self::Install => "install",
        }
    }
}

/// What was at the path when it was read again after a replace failed part way:
/// the `pathHolds` in the error's context. Read, not assumed, because another
/// program may have saved, renamed or deleted the file, and that may be why the
/// replace failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathHolds {
    /// The caller's new version.
    Caller,
    /// Anything else.
    Other,
    /// Nothing: the file is gone.
    Missing,
    /// It could not be read.
    Unknown,
}

impl PathHolds {
    /// Every answer, for an app that pins the set.
    pub const ALL: [Self; 4] = [Self::Caller, Self::Other, Self::Missing, Self::Unknown];

    /// The value the `pathHolds` context entry carries.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Caller => "caller",
            Self::Other => "other",
            Self::Missing => "missing",
            Self::Unknown => "unknown",
        }
    }
}

/// What a replace found at the path in place of the version the caller read.
pub(crate) enum Found<'a> {
    /// Another version, with this hash.
    Version(&'a str),
    /// Nothing: the file was gone.
    Gone,
    /// Something that could not be read.
    Unreadable,
}

/// A failure an app can show, decide on, and send to its webview.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Error {
    pub code: ErrorCode,
    /// Text a person can read. Code switches on `code`, never on this.
    pub message: String,
    /// Whether trying again, or fixing the cause and trying again, makes sense.
    pub recoverable: bool,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub context: BTreeMap<String, String>,
}

impl Error {
    pub fn new(code: ErrorCode, message: impl Into<String>, recoverable: bool) -> Self {
        Self {
            code,
            message: message.into(),
            recoverable,
            context: BTreeMap::new(),
        }
    }

    pub fn with_context(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.context.insert(key.into(), value.into());
        self
    }

    /// A filesystem failure as something a person can act on.
    ///
    /// `action` is what the person was doing, such as `Saving notes`. The
    /// message names the file and the causes worth naming. Anything else keeps
    /// the system's own words rather than guessing. The raw error is detail for
    /// a bug report, and goes to `context`.
    pub fn io(app: &AppNames, action: &str, path: &Path, error: io::Error) -> Self {
        let code = if error.kind() == io::ErrorKind::PermissionDenied {
            ErrorCode::PermissionDenied
        } else {
            ErrorCode::Io
        };
        let name = file_label(path);
        let cause = IoCause::of(&error);
        let why = match cause {
            Some(cause) => cause.describe(app),
            None => format!("{error}."),
        };
        let reported = Self::new(code, format!("{action} failed for {name}. {why}"), true)
            .with_context("path", path.display().to_string())
            .with_context("fileName", name)
            .with_context("systemError", error.to_string());
        match cause {
            Some(cause) => reported.with_context("cause", cause.as_str()),
            None => reported,
        }
    }

    /// The file is not the version the caller read.
    pub(crate) fn conflict(path: &Path, expected: &str, found: Found) -> Self {
        let name = file_label(path);
        let what = match found {
            Found::Version(_) | Found::Unreadable => "changed on disk",
            Found::Gone => "was removed",
        };
        let error = Self::new(
            ErrorCode::Conflict,
            format!("{name} {what} while it was being saved. The new version was not written."),
            true,
        )
        .with_context("path", path.display().to_string())
        .with_context("expectedHash", expected);
        match found {
            Found::Version(found) => error.with_context("foundHash", found),
            Found::Gone | Found::Unreadable => error,
        }
    }

    /// The operation cannot be done here, and nothing was changed.
    ///
    /// `operation` names what was asked for, and `message` is the sentence a
    /// person reads. The context carries the `operation`, the `reason`, and the
    /// `path` where there is one.
    pub fn unsupported(
        operation: &str,
        path: Option<&Path>,
        reason: UnsupportedReason,
        message: impl Into<String>,
    ) -> Self {
        let error = Self::new(ErrorCode::Unsupported, message, true)
            .with_context("operation", operation)
            .with_context("reason", reason.as_str());
        match path {
            Some(path) => error.with_context("path", path.display().to_string()),
            None => error,
        }
    }

    /// Why this is [`ErrorCode::Unsupported`], or `None` when it is not.
    pub fn unsupported_reason(&self) -> Option<UnsupportedReason> {
        if self.code != ErrorCode::Unsupported {
            return None;
        }
        let reason = self.context.get("reason")?;
        UnsupportedReason::ALL
            .into_iter()
            .find(|known| known.as_str() == reason)
    }

    /// A save refused, before it wrote anything, because the app holds new
    /// saves off while it restarts. The context carries the `path` where the
    /// save was one write to one file.
    pub(crate) fn restarting(app: &AppNames, action: &str, path: Option<&Path>) -> Self {
        let error = Self::new(
            ErrorCode::Restarting,
            format!(
                "{action} was stopped before anything was written, because {} is restarting.",
                app.display
            ),
            true,
        );
        match path {
            Some(path) => error.with_context("path", path.display().to_string()),
            None => error,
        }
    }

    /// A replace refused, before it wrote anything, because two files cannot be
    /// exchanged here.
    pub(crate) fn replace_unsupported(
        app: &AppNames,
        path: &Path,
        reason: UnsupportedReason,
    ) -> Self {
        let place = match reason {
            UnsupportedReason::Volume => "This volume cannot exchange two files atomically",
            UnsupportedReason::Platform | UnsupportedReason::Install => {
                "Two files cannot be exchanged atomically on this system"
            }
        };
        Self::unsupported(
            CONDITIONAL_REPLACE,
            Some(path),
            reason,
            format!(
                "{place}, so {} cannot guarantee that a save will not overwrite someone else's \
                 change. {} was left as it was.",
                app.display,
                file_label(path)
            ),
        )
    }

    /// Says where a file this replace displaced was kept, and its hash where it
    /// could be read.
    pub(crate) fn with_recovered(self, recovered: &Path, hash: Option<&str>) -> Self {
        let error = self.with_context("recoveredPath", recovered.display().to_string());
        match hash {
            Some(hash) => error.with_context("recoveredHash", hash),
            None => error,
        }
    }

    /// Says where a second displaced file was kept, which only a replace made
    /// in two steps can come to hold.
    pub(crate) fn with_also_recovered(self, recovered: &Path, hash: &str) -> Self {
        self.with_context("alsoRecoveredPath", recovered.display().to_string())
            .with_context("alsoRecoveredHash", hash)
    }

    pub(crate) fn with_path_holds(self, holds: PathHolds) -> Self {
        self.with_context("pathHolds", holds.as_str())
    }
}

/// The `operation` an [`ErrorCode::Unsupported`] carries when it refuses
/// [`atomic_replace`](crate::atomic_replace).
pub const CONDITIONAL_REPLACE: &str = "conditionalReplace";

/// Why a filesystem operation failed, in the only terms an app acts on.
///
/// A closed set, since an app switches on it to offer a way out. An
/// `io::ErrorKind` this does not name is deliberately not a variant: the error
/// keeps the system's own words, which is better than sending somebody to check
/// permissions on an ejected volume.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IoCause {
    ReadOnly,
    NoSpace,
    Missing,
}

impl IoCause {
    /// Every cause, for an app that pins the set.
    pub const ALL: [Self; 3] = [Self::Missing, Self::NoSpace, Self::ReadOnly];

    fn of(error: &io::Error) -> Option<Self> {
        match error.kind() {
            io::ErrorKind::PermissionDenied => Some(Self::ReadOnly),
            io::ErrorKind::StorageFull => Some(Self::NoSpace),
            io::ErrorKind::NotFound => Some(Self::Missing),
            _ => None,
        }
    }

    /// The value the `cause` context entry carries.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ReadOnly => "readOnly",
            Self::NoSpace => "noSpace",
            Self::Missing => "missing",
        }
    }

    fn describe(self, app: &AppNames) -> String {
        match self {
            Self::ReadOnly => "The file or the folder it is in is read-only.".to_owned(),
            Self::NoSpace => "The volume it is on has no space left.".to_owned(),
            Self::Missing => format!("It is no longer where {} expected to find it.", app.display),
        }
    }
}

/// What to call a file in a sentence: its own name, and the whole path only
/// when it has no name to give.
fn file_label(path: &Path) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(str::to_owned)
        .unwrap_or_else(|| path.display().to_string())
}

impl Display for Error {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for Error {}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: AppNames = AppNames {
        display: "Notes",
        file_tag: "notes",
    };

    fn failure(error: io::Error) -> Error {
        Error::io(
            &APP,
            "Saving the list",
            Path::new("/home/me/list.txt"),
            error,
        )
    }

    #[test]
    fn a_permission_failure_names_the_file_and_the_cause_rather_than_the_system_error() {
        let error = failure(io::Error::from(io::ErrorKind::PermissionDenied));

        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(error.recoverable);
        assert!(error.message.contains("list.txt"));
        assert!(error.message.contains("read-only"));
        assert!(!error.message.contains("os error"));
        assert_eq!(error.context["path"], "/home/me/list.txt");
        assert_eq!(error.context["fileName"], "list.txt");
        assert!(error.context.contains_key("systemError"));
        assert_eq!(error.context["cause"], "readOnly");
    }

    #[test]
    fn a_full_volume_says_so_and_stays_recoverable() {
        let error = failure(io::Error::from(io::ErrorKind::StorageFull));

        assert_eq!(error.code, ErrorCode::Io);
        assert!(error.recoverable);
        assert!(error.message.contains("no space left"));
        assert_eq!(error.context["cause"], "noSpace");
    }

    #[test]
    fn an_unclassified_failure_names_the_file_keeps_the_detail_and_claims_no_cause() {
        let error = failure(io::Error::other("the volume was ejected"));

        assert_eq!(error.code, ErrorCode::Io);
        assert!(error.message.contains("list.txt"));
        assert!(error.message.contains("the volume was ejected"));
        assert_eq!(error.context["systemError"], "the volume was ejected");
        assert!(!error.context.contains_key("cause"));
    }

    /// The contract every package shares: its own code, and one of three
    /// reasons.
    #[test]
    fn an_unsupported_error_has_its_own_code_and_one_of_three_reasons() {
        assert_eq!(
            UnsupportedReason::ALL.map(UnsupportedReason::as_str),
            ["platform", "volume", "install"]
        );
        for reason in UnsupportedReason::ALL {
            let error = Error::unsupported("installUpdate", None, reason, "Not here.");
            assert_eq!(error.code, ErrorCode::Unsupported);
            assert_eq!(error.unsupported_reason(), Some(reason));
            assert_eq!(
                serde_json::to_value(&error).unwrap(),
                serde_json::json!({
                    "code": "unsupported",
                    "message": "Not here.",
                    "recoverable": true,
                    "context": { "operation": "installUpdate", "reason": reason.as_str() }
                })
            );
        }
        let with_a_path = Error::unsupported(
            CONDITIONAL_REPLACE,
            Some(Path::new("/home/me/list.txt")),
            UnsupportedReason::Volume,
            "Not on this disk.",
        );
        assert_eq!(with_a_path.context["path"], "/home/me/list.txt");
        // An ordinary failure is never unsupported, whatever its context says.
        let ordinary = failure(io::Error::other("no")).with_context("reason", "volume");
        assert_eq!(ordinary.unsupported_reason(), None);
    }

    #[test]
    fn what_the_path_holds_is_one_of_four_answers() {
        assert_eq!(
            PathHolds::ALL.map(PathHolds::as_str),
            ["caller", "other", "missing", "unknown"]
        );
    }

    /// The shape an app's webview reads.
    #[test]
    fn an_error_serializes_as_a_code_a_message_recoverable_and_context() {
        let error = Error::new(ErrorCode::PermissionDenied, "No.", false);
        assert_eq!(
            serde_json::to_value(&error).unwrap(),
            serde_json::json!({
                "code": "permission_denied", "message": "No.", "recoverable": false
            })
        );
        assert_eq!(
            serde_json::to_value(error.with_context("path", "/list.txt")).unwrap()["context"],
            serde_json::json!({ "path": "/list.txt" })
        );
    }
}
