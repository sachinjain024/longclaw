//! The versions a check found, and the one file a download left, each held
//! under the release it is.
//!
//! `path.rs` alone says which release is on offer and whether it is
//! downloaded. This says only which file is which: a download or an install
//! names the release it is for, and is never handed another one's file. So a
//! check that ends at the same moment as a download, on either side of it,
//! cannot leave one version's file under another version's name.

use std::sync::Mutex;

use crate::{Release, UpdateFault};

/// `U` is what it takes to fetch and install one release.
pub(crate) struct KeptFile<U> {
    /// What the last check found.
    found: Mutex<Option<(Release, U)>>,
    /// The verified file of the last download that finished. A check does
    /// not drop it, since only `path.rs` knows which release is on offer. The
    /// next download replaces it.
    kept: Mutex<Option<(Release, U, Vec<u8>)>>,
}

impl<U: Clone> KeptFile<U> {
    pub(crate) fn new() -> Self {
        Self {
            found: Mutex::new(None),
            kept: Mutex::new(None),
        }
    }

    /// Records a check's answer.
    pub(crate) fn found(&self, answer: Option<(Release, U)>) {
        *self.found.lock().expect("found update lock") = answer;
    }

    /// What it takes to fetch `release`.
    pub(crate) fn update_for(&self, release: &Release) -> Option<U> {
        let found = self.found.lock().expect("found update lock").clone();
        if let Some((_, update)) = found.filter(|(found, _)| found == release) {
            return Some(update);
        }
        // Fetched before, and a later check found another one.
        let kept = self.kept.lock().expect("kept file lock");
        kept.as_ref()
            .filter(|(kept, ..)| kept == release)
            .map(|(_, update, _)| update.clone())
    }

    /// Keeps the verified file of `release`.
    pub(crate) fn keep(&self, release: Release, update: U, bytes: Vec<u8>) {
        *self.kept.lock().expect("kept file lock") = Some((release, update, bytes));
    }

    /// Hands the verified file of `release` to an install, and keeps it when
    /// the install fails.
    ///
    /// **The file is the retry.** A press that used up the only copy would
    /// make every _Try again_ after it fail before it touched the disk, with
    /// the same sentence at once, which looks like nothing happening.
    ///
    /// The lock is not held across the install: on macOS that can wait for a
    /// person to answer a password prompt.
    #[cfg_attr(
        not(any(test, target_os = "macos", target_os = "linux", windows)),
        allow(dead_code)
    )]
    pub(crate) fn install<F>(&self, release: &Release, install: F) -> Result<(), UpdateFault>
    where
        F: FnOnce(&U, &[u8]) -> Result<(), UpdateFault>,
    {
        let (kept, update, bytes) = self
            .kept
            .lock()
            .expect("kept file lock")
            .take_if(|(kept, ..)| kept == release)
            .ok_or(UpdateFault::CorruptDownload)?;

        install(&update, &bytes).inspect_err(|_| {
            self.kept
                .lock()
                .expect("kept file lock")
                // A download that finished meanwhile is the newer answer.
                .get_or_insert((kept, update, bytes));
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(version: &str) -> Release {
        Release {
            version: version.to_owned(),
            date: None,
            notes: None,
        }
    }

    fn with_a_file() -> KeptFile<()> {
        let files = KeptFile::new();
        files.keep(release("0.2.0"), (), b"the verified archive".to_vec());
        files
    }

    /// The defect this guards against: _Try again_ does nothing.
    ///
    /// Nothing about the *cause* of the install failure matters here. What
    /// matters is that the second press is a real second attempt, and not a
    /// refusal because the first press used the file up.
    #[test]
    fn a_failed_install_leaves_the_file_for_the_next_press() {
        let files = with_a_file();

        let first = files.install(&release("0.2.0"), |_, _| Err(UpdateFault::InstallFailed));
        assert_eq!(first, Err(UpdateFault::InstallFailed));

        let mut seen: Option<Vec<u8>> = None;
        let second = files.install(&release("0.2.0"), |_, bytes| {
            seen = Some(bytes.to_vec());
            Ok(())
        });
        assert_eq!(second, Ok(()));
        assert_eq!(
            seen.as_deref(),
            Some(&b"the verified archive"[..]),
            "the retry must install the file the first press downloaded, not refuse"
        );
    }

    /// The other half: a success uses the file up, so a restart that did not
    /// happen cannot install a second time from a stale copy.
    #[test]
    fn a_successful_install_uses_the_file_up() {
        let files = with_a_file();

        assert_eq!(files.install(&release("0.2.0"), |_, _| Ok(())), Ok(()));
        assert_eq!(
            files.install(&release("0.2.0"), |_, _| Ok(())),
            Err(UpdateFault::CorruptDownload),
            "with nothing downloaded there is nothing to install"
        );
    }

    /// With no file of that release the install is never attempted, and the
    /// file that is there stays.
    #[test]
    fn a_release_with_no_file_is_refused_without_attempting_an_install() {
        let files = with_a_file();
        let mut attempted = false;

        let result = files.install(&release("0.3.0"), |_, _| {
            attempted = true;
            Ok(())
        });

        assert_eq!(result, Err(UpdateFault::CorruptDownload));
        assert!(!attempted);
        assert_eq!(files.install(&release("0.2.0"), |_, _| Ok(())), Ok(()));
    }
}
