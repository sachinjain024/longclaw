//! The theme the demo stores: the appearance a person chose, and the preset.
//!
//! The theme package switches the page and stores nothing. Storing the choice
//! is the app's job, and the demo keeps it in a file beside the note.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use longshell_core::{atomic_write, Error, ErrorCode, Result};
use serde::{Deserialize, Serialize};

use crate::note::APP;

const READING: &str = "Reading the theme";
const SAVING: &str = "Saving the theme";

/// What a person chose: `appearance` is "system", "light" or "dark", and
/// `preset` is the id of a preset. The page decides which values are those.
/// The file only has to hold two words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ThemeChoice {
    pub appearance: String,
    pub preset: String,
}

/// The stored choice, and the file that holds it.
pub struct StoredTheme {
    path: PathBuf,
}

impl StoredTheme {
    /// The choice kept in `folder`. Nothing is read or written yet.
    pub fn in_folder(folder: &Path) -> Self {
        Self {
            path: folder.join("theme.txt"),
        }
    }

    /// The stored choice, or nothing if none was stored or the file does not
    /// hold two words on two lines.
    pub fn read(&self) -> Result<Option<ThemeChoice>> {
        match fs::read_to_string(&self.path) {
            Ok(text) => Ok(parse(&text)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(Error::io(&APP, READING, &self.path, error)),
        }
    }

    /// Stores `choice`. A value that is not one word is refused, since the
    /// file could not be read back.
    pub fn save(&self, choice: &ThemeChoice) -> Result<()> {
        if !is_word(&choice.appearance) || !is_word(&choice.preset) {
            return Err(Error::new(
                ErrorCode::Io,
                format!(
                    "{SAVING} failed: {} can only store one word for each of the appearance and the preset.",
                    APP.display
                ),
                false,
            ));
        }
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder).map_err(|error| Error::io(&APP, SAVING, folder, error))?;
        }
        let text = format!("{}\n{}\n", choice.appearance, choice.preset);
        atomic_write(&APP, SAVING, &self.path, text.as_bytes())
    }
}

/// A word of letters, digits and hyphens, as an appearance and a preset's id
/// are.
fn is_word(text: &str) -> bool {
    !text.is_empty() && text.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn parse(text: &str) -> Option<ThemeChoice> {
    let mut lines = text.lines();
    let appearance = lines.next()?.trim();
    let preset = lines.next()?.trim();
    if lines.next().is_some() || !is_word(appearance) || !is_word(preset) {
        return None;
    }
    Some(ThemeChoice {
        appearance: appearance.to_owned(),
        preset: preset.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn choice(appearance: &str, preset: &str) -> ThemeChoice {
        ThemeChoice {
            appearance: appearance.to_owned(),
            preset: preset.to_owned(),
        }
    }

    #[test]
    fn a_theme_that_was_never_stored_reads_as_nothing() {
        let folder = tempfile::tempdir().unwrap();

        assert_eq!(StoredTheme::in_folder(folder.path()).read().unwrap(), None);
    }

    #[test]
    fn a_stored_theme_is_read_back_and_leaves_no_temporary_file() {
        let folder = tempfile::tempdir().unwrap();
        let stored = StoredTheme::in_folder(folder.path());

        stored.save(&choice("system", "indigo")).unwrap();
        stored.save(&choice("dark", "plum")).unwrap();

        assert_eq!(stored.read().unwrap(), Some(choice("dark", "plum")));
        let names: Vec<_> = fs::read_dir(folder.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, ["theme.txt"]);
    }

    /// The page decides what an appearance and a preset are. The file only
    /// has to hold two words, and one that does not is as good as no file.
    #[test]
    fn a_file_that_does_not_hold_two_words_reads_as_nothing() {
        let folder = tempfile::tempdir().unwrap();
        let stored = StoredTheme::in_folder(folder.path());

        for text in ["", "dark", "dark\n\n", "dark\nplum\nmore", "da rk\nplum"] {
            fs::write(folder.path().join("theme.txt"), text).unwrap();
            assert_eq!(stored.read().unwrap(), None, "{text:?}");
        }
    }

    #[test]
    fn a_file_another_system_wrote_is_read_with_its_line_endings() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("theme.txt"), "light\r\nclay\r\n").unwrap();

        assert_eq!(
            StoredTheme::in_folder(folder.path()).read().unwrap(),
            Some(choice("light", "clay"))
        );
    }

    #[test]
    fn a_choice_that_could_not_be_read_back_is_refused_and_nothing_is_written() {
        let folder = tempfile::tempdir().unwrap();
        let stored = StoredTheme::in_folder(folder.path());

        let error = stored.save(&choice("dark\nplum", "x")).unwrap_err();

        assert!(error.message.starts_with(SAVING), "{}", error.message);
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
    }
}
