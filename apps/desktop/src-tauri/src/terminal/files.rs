//! Files dropped on a pane and images pasted into one (LC-309v 8).
//!
//! Both reach the shell as paths typed into it, escaped here so that no file
//! name can run a command or press Return, whether or not the program asked
//! for bracketed paste. The webview asks for "what was just dropped" or "what
//! is on the clipboard" and names nothing: it cannot read another path, nor
//! choose what is written.
//!
//! **An image is pasted as a file's path**, not by pressing the agent's own
//! paste key (⌃V). A path works in every agent and in a plain shell, where ⌃V
//! means something else, and needs no guess about what is in front. The file
//! is in the user's cache folder for a week: an agent may read it again when
//! its session is resumed, and nobody else can read it at all.

use std::ffi::OsStr;
use std::fs::{self, DirBuilder, OpenOptions, Permissions};
use std::io::Write;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use parking_lot::Mutex;
use tauri::{AppHandle, State};
use uuid::Uuid;

use crate::core::{AppError, AppResult, ErrorCode};
use crate::platform::{pasteboard, Clipboard, FilePaths, MAX_PATHS};
use crate::run_off_thread;

/// How long a drop waits for its pane. The page asks as it hears of the drop.
const DROP_LIFE: Duration = Duration::from_secs(10);

const MAX_IMAGE_BYTES: usize = 50_000_000;
const IMAGE_LIFE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// All the pasted images kept at once; past it the oldest go early.
const IMAGES_LIMIT: u64 = 1_000_000_000;

const IMAGES_FOLDER: &str = "pasted-images";
const IMAGE_PREFIX: &str = "pasted-";

/// The files of the last drop on the window, until a pane takes them.
#[derive(Default)]
pub struct DroppedFiles {
    last: Mutex<Option<(Instant, FilePaths)>>,
    /// Whether the window's drops are heard of at all.
    followed: AtomicBool,
}

impl DroppedFiles {
    /// Every drop replaces the last, so one that is not of files clears it.
    pub fn hold(&self, paths: FilePaths) {
        *self.last.lock() = (paths != Ok(Vec::new())).then(|| (Instant::now(), paths));
    }

    /// Whether the window's drops could be followed. If not, a pane says what
    /// to do instead, and the log says why.
    pub fn follow(&self, followed: bool) {
        self.followed.store(followed, Ordering::Relaxed);
        if !followed {
            eprintln!("longclaw: the webview's file drops could not be followed");
        }
    }

    fn take(&self, now: Instant) -> AppResult<Vec<PathBuf>> {
        if !self.followed.load(Ordering::Relaxed) {
            return Err(AppError::new(
                ErrorCode::Internal,
                "LongClaw could not tell where that file is. Copy it in Finder, then paste it here.",
                true,
            ));
        }
        let last = self.last.lock().take();
        match last {
            Some((dropped, paths)) if now.saturating_duration_since(dropped) < DROP_LIFE => {
                readable(paths)
            }
            // A picture dragged out of Photos or a web page, say.
            _ => Err(AppError::new(
                ErrorCode::NotFound,
                "What you dropped is not a file on this Mac yet. Save it, then drop the file.",
                true,
            )),
        }
    }
}

/// The paths of the files just dropped on the window, ready to paste into a
/// shell. Once per drop.
#[tauri::command]
pub fn terminal_dropped_files(dropped: State<'_, Arc<DroppedFiles>>) -> AppResult<String> {
    shell_words(&dropped.take(Instant::now())?)
}

/// All the files or none, so that nobody has to notice one is missing.
fn readable(paths: FilePaths) -> AppResult<Vec<PathBuf>> {
    paths.map_err(|_| {
        AppError::new(
            ErrorCode::Io,
            "The name of one of those files could not be read, so nothing was added. Rename the file, then try again.",
            true,
        )
    })
}

/// What a paste without text of its own puts in a shell: the paths of copied files, or
/// the path of the clipboard's image, saved as a file. `None` when there is
/// neither.
#[tauri::command]
pub async fn terminal_pasted_files(
    app: AppHandle,
    images: State<'_, Arc<PastedImages>>,
) -> AppResult<Option<String>> {
    let images = images.inner().clone();
    run_off_thread(move || {
        let (answer, clipboard) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = answer.send(pasteboard::read_clipboard());
        })
        .map_err(|_| unread())?;
        pasted(clipboard.recv().map_err(|_| unread())?, &images)
    })
    .await
}

fn pasted(clipboard: Clipboard, images: &PastedImages) -> AppResult<Option<String>> {
    match clipboard {
        Clipboard::Nothing => Ok(None),
        Clipboard::Files(paths) => shell_words(&readable(paths)?).map(Some),
        Clipboard::TooLarge => Err(too_large()),
        Clipboard::Image(image) => {
            let png = pasteboard::png(image).ok_or_else(unread)?;
            if png.len() > MAX_IMAGE_BYTES {
                return Err(too_large());
            }
            shell_words(&[images.save(&png)?]).map(Some)
        }
    }
}

fn unread() -> AppError {
    AppError::new(
        ErrorCode::UnsupportedMediaType,
        "The image on the clipboard could not be read.",
        true,
    )
}

fn too_large() -> AppError {
    AppError::new(
        ErrorCode::TooLarge,
        "The image on the clipboard is too large to paste. Images can be up to 50 MB.",
        true,
    )
}

/// Paths as one line of shell words, with a space after each so that typing
/// goes on from there.
fn shell_words(paths: &[PathBuf]) -> AppResult<String> {
    if paths.len() > MAX_PATHS {
        return Err(AppError::new(
            ErrorCode::TooLarge,
            format!("A terminal takes up to {MAX_PATHS} files at a time."),
            true,
        ));
    }
    Ok(paths
        .iter()
        .map(|path| shell_word(path.as_os_str()) + " ")
        .collect())
}

/// One path as a word that zsh and bash read back as that path.
///
/// Backslashes, as agents' prompts undo those too. A name with a control
/// character is written `$'…'` with that character spelled out, so none is
/// ever sent: a newline typed at a shell is Return.
fn shell_word(path: &OsStr) -> String {
    let plain = |c: char| c.is_ascii_alphanumeric() || "/._-+:,@%".contains(c);
    match path.to_str() {
        Some(text) if !text.contains(char::is_control) => text
            .chars()
            .flat_map(|c| [(c.is_ascii() && !plain(c)).then_some('\\'), Some(c)])
            .flatten()
            .collect(),
        _ => {
            let spelled: String = path
                .as_bytes()
                .iter()
                .map(|&byte| match char::from(byte) {
                    c if plain(c) => c.to_string(),
                    _ => format!("\\{byte:03o}"),
                })
                .collect();
            format!("$'{spelled}'")
        }
    }
}

/// The folder pasted images are saved in.
pub struct PastedImages {
    folder: PathBuf,
}

impl PastedImages {
    pub fn new(cache_dir: &Path) -> Self {
        Self {
            folder: cache_dir.join(IMAGES_FOLDER),
        }
    }

    /// Saves one image, readable by this user alone, and lets old ones go.
    fn save(&self, png: &[u8]) -> AppResult<PathBuf> {
        let path = self
            .folder
            .join(format!("{IMAGE_PREFIX}{}.png", Uuid::new_v4()));
        let failed = |error| AppError::io("Saving the pasted image", &path, error);
        DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&self.folder)
            .and_then(|()| fs::set_permissions(&self.folder, Permissions::from_mode(0o700)))
            .map_err(failed)?;
        // First, so the image just pasted is never one that goes.
        self.sweep(SystemTime::now(), IMAGES_LIMIT - png.len() as u64);
        let written = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)
            .and_then(|mut file| file.write_all(png));
        if let Err(error) = written {
            let _ = fs::remove_file(&path);
            return Err(failed(error));
        }
        Ok(path)
    }

    /// Lets go of images a week old, at launch and at each paste.
    pub fn sweep_now(&self) {
        self.sweep(SystemTime::now(), IMAGES_LIMIT);
    }

    /// Deletes this module's own files that are past their time, and the
    /// oldest of the rest until they fit in `limit` bytes.
    fn sweep(&self, now: SystemTime, limit: u64) {
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return;
        };
        let mut images: Vec<(SystemTime, u64, PathBuf)> = entries
            .flatten()
            .filter(|entry| {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                name.starts_with(IMAGE_PREFIX) && name.ends_with(".png")
            })
            .filter_map(|entry| {
                // Not followed: a link is not a file this wrote.
                let metadata = entry.metadata().ok().filter(|found| found.is_file())?;
                Some((metadata.modified().ok()?, metadata.len(), entry.path()))
            })
            .collect();
        images.sort_by_key(|image| std::cmp::Reverse(image.0));
        let mut kept = 0;
        for (saved, bytes, path) in images {
            kept += bytes;
            let old = now.duration_since(saved).is_ok_and(|age| age >= IMAGE_LIFE);
            if old || kept > limit {
                let _ = fs::remove_file(path);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    use longclaw_terminal_host::protocol::Size;
    use longclaw_terminal_host::pty::{spawn, Spawn};

    use crate::platform::{ClipboardImage, UnreadablePath};

    /// Names that would do something, or be read as something else, if a
    /// shell took them as they are.
    const NAMES: &[&str] = &[
        "plain.txt",
        "two words  and three.png",
        "it's \"quoted\".txt",
        "$(touch canary)",
        "`touch canary`",
        "a;touch canary;b&touch canary&|touch canary",
        "line\ntouch canary\nline",
        "return\rtouch canary\r",
        "\x1b[201~\rtouch canary\r",
        "\x03\x04\x15\x16\x1atouch canary\x7f",
        "tab\tand\x01control",
        "c1\u{85}\u{9b}200~\r",
        "$HOME ${HOME} ~ ~root",
        "!! !touch history!$",
        "it's\n!!'$(touch canary)",
        "-rf",
        "--help",
        "#comment",
        "=ls",
        "a*?[b]{c,d}e<f>g(h)^i",
        "back\\slash\\",
        "\\n\\",
        "à é ü ÿ",
        "cafe\u{301}",
        "no\u{a0}break\u{3000}wide\u{2028}line",
        "日本語 🦉.png",
        "%s %n",
        " leading and trailing ",
    ];

    fn typed(paths: &[PathBuf]) -> String {
        let words = shell_words(paths).unwrap();
        assert!(
            !words.contains(char::is_control),
            "a control character is left in {words:?}"
        );
        words
    }

    /// Pastes `paths` into a real interactive shell on a PTY, as a command's
    /// arguments, and answers with the arguments the command got.
    fn read_back(shell: &str, bracketed: bool, lang: &str, paths: &[PathBuf]) -> Vec<String> {
        let home = tempfile::tempdir().unwrap();
        for (file, prompt) in [
            (".zshrc", "PROMPT='READY> '"),
            (".bash_profile", "PS1='READY> '; HISTFILE="),
        ] {
            fs::write(home.path().join(file), prompt).unwrap();
        }
        let mut started = spawn(Spawn {
            program: Some(shell.into()),
            cwd: Some(home.path().into()),
            cli_dir: None,
            size: Size {
                cols: 200,
                rows: 50,
            },
            env: [
                ("HOME", home.path().as_os_str()),
                ("ZDOTDIR", home.path().as_os_str()),
                ("LANG", OsStr::new(lang)),
                ("LC_ALL", OsStr::new(lang)),
                ("TERM", OsStr::new("xterm-256color")),
            ]
            .map(|(name, value)| (name.into(), value.into()))
            .to_vec(),
        })
        .unwrap();
        let screen = Arc::new(Mutex::new(Vec::new()));
        let mut master = started.master.try_clone().unwrap();
        let seen = screen.clone();
        std::thread::spawn(move || {
            let mut buffer = [0; 4096];
            while let Ok(count @ 1..) = master.read(&mut buffer) {
                seen.lock().extend_from_slice(&buffer[..count]);
            }
        });
        let shown = || String::from_utf8_lossy(&screen.lock()).into_owned();
        let wait = |what: &str, done: &dyn Fn() -> bool| {
            let deadline = Instant::now() + Duration::from_secs(20);
            while !done() {
                assert!(Instant::now() < deadline, "{shell}: no {what}: {}", shown());
                std::thread::sleep(Duration::from_millis(10));
            }
        };
        wait("prompt", &|| shown().contains("READY> "));

        let words = typed(paths);
        let pasted = if bracketed {
            format!("\x1b[200~{words}\x1b[201~")
        } else {
            words
        };
        started
            .master
            .write_all(format!("printf '%s\\0' {pasted}> out; echo done > finished\r").as_bytes())
            .unwrap();
        wait("result", &|| home.path().join("finished").exists());
        let _ = started.child.kill();
        let _ = started.child.wait();

        assert!(
            !home.path().join("canary").exists(),
            "{shell}: a file name ran a command"
        );
        let got = fs::read(home.path().join("out")).unwrap();
        let mut words: Vec<String> = got
            .split(|&byte| byte == 0)
            .map(|word| String::from_utf8(word.to_vec()).unwrap())
            .collect();
        words.pop();
        words
    }

    #[test]
    fn a_shell_reads_every_name_back_and_runs_none_of_it() {
        // The host gives every shell a UTF-8 locale. bash started without one
        // reads a letter such as é as key presses, typed or pasted alike.
        for (lang, ascii) in [("en_US.UTF-8", false), ("C", true)] {
            let paths: Vec<PathBuf> = NAMES
                .iter()
                .filter(|name| !ascii || name.is_ascii())
                .map(|name| Path::new("/tmp/a folder").join(name))
                .collect();
            let expected: Vec<String> = paths
                .iter()
                .map(|path| path.display().to_string())
                .collect();
            for (shell, bracketed) in [
                ("/bin/zsh", true),
                ("/bin/zsh", false),
                ("/bin/bash", false),
            ] {
                assert_eq!(
                    read_back(shell, bracketed, lang, &paths),
                    expected,
                    "{shell}, bracketed {bracketed}, {lang}"
                );
            }
        }
    }

    #[test]
    fn a_path_is_escaped_with_backslashes_and_a_space_follows_it() {
        let words = |path: &str| shell_words(&[path.into()]).unwrap();
        assert_eq!(words("/a/b-1_2.png"), "/a/b-1_2.png ");
        assert_eq!(words("/a b/é's.png"), "/a\\ b/é\\'s.png ");
        assert_eq!(words("/a\nb!"), "$'/a\\012b\\041' ");
        assert_eq!(
            shell_words(&["/a".into(), "/b c".into()]).unwrap(),
            "/a /b\\ c "
        );
    }

    #[test]
    fn too_many_files_are_refused_rather_than_cut_short() {
        assert!(shell_words(&vec!["/a".into(); MAX_PATHS]).is_ok());
        let error = shell_words(&vec!["/a".into(); MAX_PATHS + 1]).unwrap_err();
        assert_eq!(error.code, ErrorCode::TooLarge);
    }

    #[test]
    fn a_drop_is_taken_once_and_only_while_it_is_fresh() {
        let dropped = DroppedFiles::default();
        let paths = vec![PathBuf::from("/a")];
        let refused = |now| dropped.take(now).unwrap_err().code;
        // Not followed is not the same as not a file.
        assert_eq!(refused(Instant::now()), ErrorCode::Internal);
        dropped.follow(true);
        assert_eq!(refused(Instant::now()), ErrorCode::NotFound);
        dropped.hold(Ok(paths.clone()));
        assert_eq!(dropped.take(Instant::now()).unwrap(), paths);
        assert_eq!(refused(Instant::now()), ErrorCode::NotFound);
        dropped.hold(Ok(paths.clone()));
        assert_eq!(refused(Instant::now() + DROP_LIFE), ErrorCode::NotFound);
        dropped.hold(Err(UnreadablePath));
        assert_eq!(refused(Instant::now()), ErrorCode::Io);
        // A ticket's drop after a file's leaves nothing to take.
        dropped.hold(Ok(paths));
        dropped.hold(Ok(Vec::new()));
        assert_eq!(refused(Instant::now()), ErrorCode::NotFound);
    }

    #[test]
    fn a_pasted_image_is_a_file_only_its_user_can_read() {
        let cache = tempfile::tempdir().unwrap();
        let images = PastedImages::new(&cache.path().join("not made yet"));
        let png = b"\x89PNG\r\n\x1a\nrest".to_vec();
        let answer = pasted(Clipboard::Image(ClipboardImage(png.clone())), &images)
            .unwrap()
            .unwrap();
        let saved: Vec<_> = fs::read_dir(&images.folder).unwrap().flatten().collect();
        assert_eq!(saved.len(), 1);
        assert_eq!(answer, typed(&[saved[0].path()]));
        assert_eq!(fs::read(saved[0].path()).unwrap(), png);
        let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&saved[0].path()), 0o600);
        assert_eq!(mode(&images.folder), 0o700);

        assert_eq!(pasted(Clipboard::Nothing, &images).unwrap(), None);
        assert_eq!(
            pasted(Clipboard::Files(Ok(vec!["/a b".into()])), &images).unwrap(),
            Some("/a\\ b ".into())
        );
        assert_eq!(
            pasted(Clipboard::TooLarge, &images).unwrap_err().code,
            ErrorCode::TooLarge
        );
        let mut large = png;
        large.resize(MAX_IMAGE_BYTES + 1, 0);
        assert_eq!(
            pasted(Clipboard::Image(ClipboardImage(large)), &images)
                .unwrap_err()
                .code,
            ErrorCode::TooLarge
        );
        assert_eq!(fs::read_dir(&images.folder).unwrap().count(), 1);
    }

    #[test]
    fn images_go_after_a_week_or_when_there_are_too_many() {
        let cache = tempfile::tempdir().unwrap();
        let images = PastedImages::new(cache.path());
        images.sweep_now();
        let now = SystemTime::now();
        let hour = Duration::from_secs(60 * 60);
        fs::create_dir(&images.folder).unwrap();
        let outside = cache.path().join("outside.png");
        fs::write(&outside, "kept").unwrap();
        std::os::unix::fs::symlink(&outside, images.folder.join("pasted-link.png")).unwrap();
        for (name, age) in [
            ("pasted-new.png", hour),
            ("pasted-days.png", IMAGE_LIFE - hour),
            ("pasted-old.png", IMAGE_LIFE + hour),
            ("someone-else.png", IMAGE_LIFE * 2),
        ] {
            let path = images.folder.join(name);
            fs::write(&path, [0; 10]).unwrap();
            fs::File::open(&path)
                .unwrap()
                .set_modified(now - age)
                .unwrap();
        }
        let left = || {
            let mut names: Vec<_> = fs::read_dir(&images.folder)
                .unwrap()
                .flatten()
                .map(|entry| entry.file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        };
        images.sweep_now();
        assert_eq!(
            left(),
            [
                "pasted-days.png",
                "pasted-link.png",
                "pasted-new.png",
                "someone-else.png"
            ]
        );
        images.sweep(now, 15);
        assert_eq!(
            left(),
            ["pasted-link.png", "pasted-new.png", "someone-else.png"]
        );
        assert!(outside.exists());
    }
}
