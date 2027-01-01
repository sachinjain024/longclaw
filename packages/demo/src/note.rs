//! The one thing the demo keeps: a note, in a file only the app writes.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use longshell_core::{atomic_write, AppNames, Error, Result};

/// What the demo calls itself, in a message and in the name of a temporary
/// file.
pub const APP: AppNames = AppNames {
    display: "Longshell Demo",
    file_tag: "longshell-demo",
};

const READING: &str = "Reading the note";
const SAVING: &str = "Saving the note";

/// The note, and the file that holds it.
pub struct Note {
    path: PathBuf,
}

impl Note {
    /// The note kept in `folder`. Nothing is read or written yet.
    pub fn in_folder(folder: &Path) -> Self {
        Self {
            path: folder.join("note.txt"),
        }
    }

    /// The saved text, or nothing if no note has been saved.
    pub fn read(&self) -> Result<String> {
        match fs::read_to_string(&self.path) {
            Ok(text) => Ok(text),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
            Err(error) => Err(Error::io(&APP, READING, &self.path, error)),
        }
    }

    /// Saves `text` as the note. A reader sees the old note or the new one,
    /// and never part of either.
    pub fn save(&self, text: &str) -> Result<()> {
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder).map_err(|error| Error::io(&APP, SAVING, folder, error))?;
        }
        atomic_write(&APP, SAVING, &self.path, text.as_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_note_that_was_never_saved_reads_as_empty() {
        let folder = tempfile::tempdir().unwrap();

        assert_eq!(Note::in_folder(folder.path()).read().unwrap(), "");
    }

    #[test]
    fn a_saved_note_is_read_back_and_leaves_no_temporary_file() {
        let folder = tempfile::tempdir().unwrap();
        let note = Note::in_folder(folder.path());

        note.save("first").unwrap();
        note.save("second").unwrap();

        assert_eq!(note.read().unwrap(), "second");
        let names: Vec<_> = fs::read_dir(folder.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, ["note.txt"]);
    }

    #[test]
    fn the_first_save_makes_the_folder() {
        let folder = tempfile::tempdir().unwrap();
        let note = Note::in_folder(&folder.path().join("not/made/yet"));

        note.save("kept").unwrap();

        assert_eq!(note.read().unwrap(), "kept");
    }

    #[test]
    fn a_note_that_cannot_be_saved_says_so_in_the_apps_name() {
        let folder = tempfile::tempdir().unwrap();
        // A file where the note's folder should be.
        let blocked = folder.path().join("blocked");
        fs::write(&blocked, "").unwrap();

        let error = Note::in_folder(&blocked).save("lost").unwrap_err();

        assert!(error.message.starts_with(SAVING), "{}", error.message);
    }
}
