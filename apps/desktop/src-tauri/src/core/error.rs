use std::collections::BTreeMap;
use std::fmt::{Display, Formatter};
use std::io;

use longshell_core::AppNames;
pub use longshell_core::IoCause;
use serde::Serialize;

/// What LongClaw calls itself in the package's sentences and temporary files.
/// The second one is on people's disks: `.ticket.md.longclaw-<uuid>.tmp`.
pub const LONGCLAW: AppNames = AppNames {
    display: "LongClaw",
    file_tag: "longclaw",
};

pub type AppResult<T> = Result<T, AppError>;

/// What a save is told when it begins in the instant LongClaw is restarting
/// to update (LC-319p, correction 4). Nothing was written.
pub const RESTARTING_TO_UPDATE: &str =
    "Your change was not saved because LongClaw is restarting to update.";

/// The `reason` that refusal carries in its context.
pub const RESTARTING_REASON: &str = "restarting";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Cancelled,
    InvalidProject,
    ProjectUnavailable,
    TicketNotFound,
    ParseFailed,
    UnsupportedVersion,
    Conflict,
    PermissionDenied,
    Io,
    Internal,
    /// A file over the 10 MB attachment limit (LC-206).
    TooLarge,
    /// A file whose content is not an image, text or video (LC-206).
    UnsupportedMediaType,
    /// A file a write names that is not there: an orphan to restore, or a doc
    /// to reference. A ticket that is not there is `TicketNotFound`.
    NotFound,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    pub recoverable: bool,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub context: BTreeMap<String, String>,
}

impl AppError {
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

    /// Fills a key the error did not already carry.
    ///
    /// For a seam that knows more about a failure than the layer that raised it —
    /// `Engine::commit` knows the ticket key and the file every write was aimed
    /// at, and the filesystem underneath it only ever knew a path. It fills gaps
    /// and never corrects: whoever raised the error was closer to it.
    pub fn with_context_if_absent(
        mut self,
        key: impl Into<String>,
        value: impl Into<String>,
    ) -> Self {
        self.context
            .entry(key.into())
            .or_insert_with(|| value.into());
        self
    }

    /// A filesystem failure as something the human can act on: `message` names
    /// the file and, where there is one worth naming, the cause. See
    /// [`longshell_core::Error::io`].
    ///
    /// The causes are a closed set the frontend switches on to offer a recovery,
    /// so `tests/fixtures/ipc-contract.json` § `writeFailureCauses` pins them and
    /// both sides assert against it (ADR 0010).
    pub fn io(action: &str, path: &std::path::Path, error: io::Error) -> Self {
        longshell_core::Error::io(&LONGCLAW, action, path, error).into()
    }

    pub fn parse(path: &std::path::Path, message: impl Into<String>) -> Self {
        Self::new(ErrorCode::ParseFailed, message, true)
            .with_context("path", path.display().to_string())
    }
}

/// The package has generic codes only, and this is where they join LongClaw's
/// closed set (ADR 0010). The match has no catch-all, so a code the package adds
/// is a decision made here rather than an `internal` nobody chose.
impl From<longshell_core::Error> for AppError {
    fn from(error: longshell_core::Error) -> Self {
        let code = match error.code {
            // LongClaw holds new saves off for one reason, which is a restart
            // to update, so its sentence can say so where the package's
            // cannot. It is a save that was not made and can be made again,
            // which is an I/O failure in this set and never a conflict: the
            // file did not change under anybody.
            longshell_core::ErrorCode::Restarting => {
                return Self {
                    code: ErrorCode::Io,
                    message: RESTARTING_TO_UPDATE.to_owned(),
                    recoverable: true,
                    context: error.context,
                }
                .with_context("reason", RESTARTING_REASON);
            }
            longshell_core::ErrorCode::Conflict => ErrorCode::Conflict,
            longshell_core::ErrorCode::PermissionDenied => ErrorCode::PermissionDenied,
            longshell_core::ErrorCode::Io => ErrorCode::Io,
            // LongClaw has shown a save it cannot make safely as an I/O failure
            // since before the package had a code for it, and still does. A
            // ticket save never gets this far: `storage::refused_save` gives it
            // LongClaw's own sentence first.
            longshell_core::ErrorCode::Unsupported => ErrorCode::Io,
        };
        Self {
            code,
            message: error.message,
            recoverable: error.recoverable,
            context: error.context,
        }
    }
}

impl Display for AppError {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for AppError {}

/// Why a file or one embedded record inside it could not be read.
///
/// Diagnostics travel inside successful payloads — a degraded ticket is data,
/// not a failed command — so unlike the `AppError` channel that ADR 0010
/// describes, a diagnostic carries a typed line number the raw-file view can
/// point at.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
}

impl Diagnostic {
    pub fn parse(message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::ParseFailed,
            message: message.into(),
            line: None,
        }
    }

    pub fn parse_at(message: impl Into<String>, line: u32) -> Self {
        Self::parse(message).at_line(line)
    }

    /// A construct outside the YAML subset the format contract defines.
    pub fn subset(detail: impl AsRef<str>, line: u32) -> Self {
        Self::parse_at(
            format!(
                "Frontmatter uses YAML outside the constrained subset: {}",
                detail.as_ref()
            ),
            line,
        )
    }

    /// A file this build must show read-only instead of migrating or rewriting.
    pub fn unsupported_version(message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::UnsupportedVersion,
            message: message.into(),
            line: None,
        }
    }

    pub fn at_line(mut self, line: u32) -> Self {
        self.line = Some(line);
        self
    }

    /// Translates a line number measured inside an embedded block into the line
    /// number of the whole file.
    pub fn shift_lines(mut self, offset: u32) -> Self {
        self.line = self.line.map(|line| line + offset);
        self
    }

    /// A newer format version is shown as-is; every other diagnostic invites a
    /// fix, so the app offers a retry.
    pub fn is_read_only(&self) -> bool {
        self.code == ErrorCode::UnsupportedVersion
    }
}

impl Display for Diagnostic {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        match self.line {
            Some(line) => write!(formatter, "{} (line {line})", self.message),
            None => formatter.write_str(&self.message),
        }
    }
}

impl From<Diagnostic> for AppError {
    fn from(diagnostic: Diagnostic) -> Self {
        let error = Self::new(
            diagnostic.code,
            diagnostic.message,
            diagnostic.code != ErrorCode::UnsupportedVersion,
        );
        match diagnostic.line {
            Some(line) => error.with_context("line", line.to_string()),
            None => error,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn a_permission_failure_names_the_file_and_the_cause_rather_than_the_os_error() {
        let error = AppError::io(
            "Saving ticket",
            Path::new("/projects/app/.longclaw/tickets/LC-1/ticket.md"),
            io::Error::from(io::ErrorKind::PermissionDenied),
        );

        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(error.recoverable);
        assert!(error.message.contains("ticket.md"));
        assert!(error.message.contains("read-only"));
        // The raw `io::Error` is diagnostic detail, not presentation text.
        assert!(!error.message.contains("os error"));
        assert_eq!(
            error.context.get("path").map(String::as_str),
            Some("/projects/app/.longclaw/tickets/LC-1/ticket.md")
        );
        assert_eq!(
            error.context.get("fileName").map(String::as_str),
            Some("ticket.md")
        );
        assert!(error.context.contains_key("systemError"));
        assert_eq!(
            error.context.get("cause").map(String::as_str),
            Some("readOnly")
        );
    }

    #[test]
    fn a_full_volume_says_so_and_stays_recoverable() {
        let error = AppError::io(
            "Saving ticket",
            Path::new("/projects/app/.longclaw/tickets/LC-1/ticket.md"),
            io::Error::from(io::ErrorKind::StorageFull),
        );

        assert_eq!(error.code, ErrorCode::Io);
        assert!(error.recoverable);
        assert!(error.message.contains("ticket.md"));
        assert!(error.message.contains("no space left"));
        assert!(!error.message.contains("os error"));
        assert_eq!(
            error.context.get("cause").map(String::as_str),
            Some("noSpace")
        );
    }

    #[test]
    fn an_unclassified_io_failure_still_names_the_file_and_keeps_the_detail() {
        let error = AppError::io(
            "Reading ticket",
            Path::new("/projects/app/.longclaw/tickets/LC-1/ticket.md"),
            io::Error::other("the volume was ejected"),
        );

        assert_eq!(error.code, ErrorCode::Io);
        assert!(error.message.contains("ticket.md"));
        assert!(error.message.contains("the volume was ejected"));
        assert_eq!(
            error.context.get("systemError").map(String::as_str),
            Some("the volume was ejected")
        );
        // No cause the app can name, so it claims none and offers no recovery.
        assert!(!error.context.contains_key("cause"));
    }

    /// The updater plugin's commands answer the webview in a package's
    /// codes, without passing through this file, so `src/errors.ts` holds the
    /// same table. The fixture pins the two together, and the match has no
    /// catch-all, so a code the package adds has to be given a row.
    #[test]
    fn a_packages_codes_join_longclaws_as_the_ipc_contract_pins() {
        use longshell_core::ErrorCode as Package;

        let fixture: serde_json::Value =
            serde_json::from_str(include_str!("../../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        let all = [
            Package::Conflict,
            Package::PermissionDenied,
            Package::Io,
            Package::Unsupported,
            Package::Restarting,
        ];
        let mut joined = serde_json::Map::new();
        for code in all {
            match code {
                Package::Conflict
                | Package::PermissionDenied
                | Package::Io
                | Package::Unsupported
                | Package::Restarting => {}
            }
            let ours = AppError::from(longshell_core::Error::new(code, "A sentence.", true));
            joined.insert(
                serde_json::to_value(code)
                    .expect("a code serializes")
                    .as_str()
                    .expect("as a string")
                    .to_owned(),
                serde_json::to_value(ours.code).expect("a code serializes"),
            );
        }

        assert_eq!(
            serde_json::Value::Object(joined),
            fixture["packageErrorCodes"],
            "how a package's codes join LongClaw's changed; `src/errors.ts` holds the same table"
        );
    }

    #[test]
    fn the_cause_set_is_the_one_the_ipc_contract_pins() {
        let fixture: serde_json::Value =
            serde_json::from_str(include_str!("../../tests/fixtures/ipc-contract.json"))
                .expect("IPC contract fixture must be valid JSON");
        let emitted: Vec<&str> = IoCause::ALL.iter().map(|cause| cause.as_str()).collect();

        assert_eq!(
            serde_json::to_value(&emitted).expect("causes must serialize"),
            fixture["writeFailureCauses"],
            "the set of write-failure causes changed; `src/failure.ts` switches on it"
        );
    }

    #[test]
    fn context_already_set_is_not_overwritten_by_a_later_seam() {
        let error = AppError::new(ErrorCode::Conflict, "changed on disk", true)
            .with_context("ticketKey", "LC-1")
            .with_context_if_absent("ticketKey", "LC-9")
            .with_context_if_absent("path", "/projects/app/ticket.md");

        assert_eq!(
            error.context.get("ticketKey").map(String::as_str),
            Some("LC-1")
        );
        assert_eq!(
            error.context.get("path").map(String::as_str),
            Some("/projects/app/ticket.md")
        );
    }
}
