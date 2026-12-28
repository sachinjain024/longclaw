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

/// The context entry that marks a replace refused because two files cannot be
/// exchanged here.
const REFUSAL: (&str, &str) = ("refusal", "exchange");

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

    /// The file is not the version the caller read. `found` is the hash of the
    /// version that was there instead, or `None` when the file was gone.
    pub(crate) fn conflict(path: &Path, expected: &str, found: Option<&str>) -> Self {
        let name = file_label(path);
        let what = match found {
            Some(_) => "changed on disk",
            None => "was removed",
        };
        let error = Self::new(
            ErrorCode::Conflict,
            format!("{name} {what} while it was being saved. The new version was not written."),
            true,
        )
        .with_context("path", path.display().to_string())
        .with_context("expectedHash", expected);
        match found {
            Some(found) => error.with_context("foundHash", found),
            None => error,
        }
    }

    pub(crate) fn exchange_refused(app: &AppNames, path: &Path) -> Self {
        Self::new(
            ErrorCode::Io,
            format!(
                "Two files cannot be exchanged atomically here, so {} cannot guarantee that a \
                 save will not overwrite someone else's change. {} was left as it was.",
                app.display,
                file_label(path)
            ),
            true,
        )
        .with_context("path", path.display().to_string())
        .with_context(REFUSAL.0, REFUSAL.1)
    }

    /// Whether this is a replace that was refused, with nothing changed, because
    /// the system or the volume cannot exchange two files.
    pub fn is_exchange_refusal(&self) -> bool {
        self.context.get(REFUSAL.0).map(String::as_str) == Some(REFUSAL.1)
    }
}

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
