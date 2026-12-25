//! File paths ⌘-clicked in a pane (LC-309v 11).
//!
//! The text is anybody's: a program's, or another machine's over SSH. So the
//! page names a terminal and the text it read there, and everything that
//! decides is here:
//!
//! - **Nothing is run.** A file goes to a code editor as a document, named app
//!   and all, never to the app macOS would open it with. Anything else, and
//!   anything an editor would take as more than a file, is shown in Finder.
//! - **Hovering reaches no other machine.** A path is walked one step at a
//!   time, links included, and given up before the first step onto a volume
//!   that is not on this Mac. Where such a volume is mounted is told by the
//!   folder it is in, not by how a path spells it, and any doubt about its
//!   name there is "not a file".
//! - **A disk that hangs holds up one lookup**, not the pane or the app.
//! - **The page learns yes or no**, never the path, its kind or why not. It
//!   needs a terminal the host holds, and a page with one can already type
//!   `ls` into it, so this tells it nothing new.

use std::ffi::{OsStr, OsString};
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use parking_lot::Mutex;
use serde::Deserialize;
use tauri::State;

use super::commands::Terminals;
use crate::core::{AppError, AppResult, ErrorCode};
use crate::platform::macos;
use crate::run_off_thread;

/// The most paths one line of a pane asks after, and the longest of them.
/// `terminalPaths.ts` keeps to both.
const MAX_PATHS: usize = 64;
const MAX_PATH_BYTES: usize = 1024;

/// Links followed in one path before it is taken for a loop, as the kernel.
const MAX_LINKS: usize = 32;

/// How long a lookup may take. A disk that answers does so in microseconds.
const PATIENCE: Duration = Duration::from_secs(1);

/// Programs whose output names files on another machine, or in a container.
const ELSEWHERE: &[&str] = &[
    "ssh",
    "autossh",
    "sshpass",
    "mosh",
    "mosh-client",
    "et",
    "telnet",
    "docker",
    "podman",
    "kubectl",
    "vagrant",
    "limactl",
];

/// Where a terminal's paths are read from: its foreground program's folder.
#[derive(Debug, Default)]
pub struct Place {
    pub folder: Option<PathBuf>,
    pub command: Option<String>,
}

impl Place {
    fn is_elsewhere(&self) -> bool {
        let program = self
            .command
            .as_deref()
            .and_then(|line| line.split(' ').next());
        program.is_some_and(|program| ELSEWHERE.contains(&program))
    }
}

/// What a path in a pane turned out to be, with every link in it followed.
#[derive(Debug, Clone, PartialEq)]
enum Found {
    File(PathBuf),
    Folder(PathBuf),
}

/// A place in a file, as compilers count: from 1.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Position {
    line: u32,
    column: Option<u32>,
}

/// Which of `paths`, as a pane shows them, are files or folders on this Mac.
#[tauri::command]
pub async fn terminal_find_files(
    id: String,
    paths: Vec<String>,
    terminals: State<'_, Terminals>,
) -> AppResult<Vec<bool>> {
    let client = terminals.client()?;
    run_off_thread(move || {
        let missing = vec![false; paths.len()];
        let Some(place) = client.place(&id)?.filter(|_| paths.len() <= MAX_PATHS) else {
            return Ok(missing);
        };
        Ok(in_time(move || {
            let away = away(macos::volumes_elsewhere()?);
            let found = |path: &String| find(path, &place, &away).is_some();
            Some(paths.iter().map(found).collect())
        })
        .unwrap_or(missing))
    })
    .await
}

/// Opens a ⌘-clicked file in an editor, at `position` if it has one, or shows
/// it in Finder. The path is looked up again: it may have gone since.
#[tauri::command]
pub async fn terminal_open_file(
    id: String,
    path: String,
    position: Option<Position>,
    terminals: State<'_, Terminals>,
) -> AppResult<()> {
    let client = terminals.client()?;
    run_off_thread(move || {
        let place = client.place(&id)?.ok_or_else(gone)?;
        let found = in_time(move || find(&path, &place, &away(macos::volumes_elsewhere()?)))
            .ok_or_else(gone)?;
        let editor = editable(&found).and_then(macos::editor_for);
        let (Found::File(at) | Found::Folder(at)) = &found;
        let opened = editor.is_some_and(|editor| {
            let url = position.and_then(|position| position_url(editor.scheme, at, position));
            macos::open_in_editor(&editor, at, url.as_deref())
        });
        if opened {
            return Ok(());
        }
        crate::hand_to_macos(macos::reveal_in_finder(at), "show", at)
    })
    .await
}

fn gone() -> AppError {
    AppError::new(
        ErrorCode::NotFound,
        "That file could not be found on this Mac any more.",
        true,
    )
}

/// Runs `look` for no longer than [`PATIENCE`]. One runs at a time, so a disk
/// that never answers takes one thread, and what is asked after it is "no".
fn in_time<T: Send + 'static>(look: impl FnOnce() -> Option<T> + Send + 'static) -> Option<T> {
    static LOOKING: Mutex<()> = Mutex::new(());
    let (answer, answered) = mpsc::channel();
    thread::spawn(move || {
        let Some(_one) = LOOKING.try_lock_for(PATIENCE) else {
            return;
        };
        let _ = answer.send(look());
    });
    answered.recv_timeout(PATIENCE).ok().flatten()
}

/// Where a volume elsewhere is mounted: the folder it is in, as the file
/// system knows it, and its name there.
struct Away {
    folder: (u64, u64),
    name: OsString,
}

/// `volumes` by the folders they are in. One mounted inside another is left
/// out: it cannot be reached but through that one, nor asked about.
fn away(volumes: Vec<PathBuf>) -> Vec<Away> {
    volumes
        .iter()
        .filter(|volume| {
            !volumes
                .iter()
                .any(|other| other != *volume && volume.starts_with(other))
        })
        .filter_map(|volume| {
            Some(Away {
                folder: identity(&fs::symlink_metadata(volume.parent()?).ok()?),
                name: volume.file_name()?.to_owned(),
            })
        })
        .collect()
}

fn identity(metadata: &fs::Metadata) -> (u64, u64) {
    (metadata.dev(), metadata.ino())
}

/// The file or folder `text` names in `place`. A FIFO, a socket or a device is
/// neither: an editor could wait on one for ever.
fn find(text: &str, place: &Place, away: &[Away]) -> Option<Found> {
    if place.is_elsewhere()
        || text.is_empty()
        || text.len() > MAX_PATH_BYTES
        || text.contains(char::is_control)
    {
        return None;
    }
    let path = match text.strip_prefix("~/") {
        Some(rest) => PathBuf::from(std::env::var_os("HOME")?).join(rest),
        None if text.starts_with('/') => text.into(),
        None => place.folder.as_ref()?.join(text),
    };
    walk(&path, away)
}

/// Follows `path` from the root, one step at a time, so that no step is taken
/// on a volume in `away`, nor inside a cloud folder not downloaded yet.
fn walk(path: &Path, away: &[Away]) -> Option<Found> {
    let mut at = PathBuf::from("/");
    let mut here = fs::symlink_metadata(&at).ok()?;
    let mut left = path.to_path_buf();
    let mut links = 0;
    loop {
        let mut rest = left.components();
        let Some(step) = rest.next() else {
            return Some(if here.is_dir() {
                Found::Folder(at)
            } else {
                Found::File(at)
            });
        };
        // A step after a file is no path, though macOS has some that name part
        // of one.
        let open = here.is_dir() && !macos::is_not_downloaded(&here);
        match step {
            Component::RootDir => {
                at = "/".into();
                here = fs::symlink_metadata(&at).ok()?;
            }
            _ if !open => return None,
            Component::ParentDir => {
                at.pop();
                here = fs::symlink_metadata(&at).ok()?;
            }
            Component::Normal(name) => {
                if may_leave(&at, &here, name, away) {
                    return None;
                }
                let next = at.join(name);
                let metadata = fs::symlink_metadata(&next).ok()?;
                if metadata.is_symlink() {
                    links += 1;
                    if links > MAX_LINKS {
                        return None;
                    }
                    left = fs::read_link(&next).ok()?.join(rest.as_path());
                    continue;
                }
                if !metadata.is_dir() && !metadata.is_file() {
                    return None;
                }
                at = next;
                here = metadata;
            }
            Component::CurDir | Component::Prefix(_) => {}
        }
        left = rest.as_path().to_path_buf();
    }
}

/// Whether `name` in the folder `at` could be one of the volumes in `away`, or
/// one of the names at the root, such as `/.vol`, that reach any file by
/// another way.
///
/// macOS takes many spellings for one name (`ſhare` is `share`, `straße` is
/// `strasse`), and to look a name up is to reach the volume. The folder's own
/// list says how each name is really spelled, and reading it reaches nothing.
fn may_leave(at: &Path, here: &fs::Metadata, name: &OsStr, away: &[Away]) -> bool {
    if at == Path::new("/") && name.as_encoded_bytes().starts_with(b".") {
        return true;
    }
    away.iter()
        .filter(|volume| volume.folder == identity(here))
        .any(|volume| {
            if name.is_ascii() && volume.name.is_ascii() {
                return name.eq_ignore_ascii_case(&volume.name);
            }
            name == volume.name || !lists(at, &[name, &volume.name])
        })
}

/// Whether every one of `names` is in the folder `at`, spelled exactly so.
fn lists(at: &Path, names: &[&OsStr]) -> bool {
    let Ok(entries) = fs::read_dir(at) else {
        return false;
    };
    let listed: Vec<OsString> = entries.flatten().map(|entry| entry.file_name()).collect();
    names
        .iter()
        .all(|name| listed.iter().any(|entry| entry == name))
}

/// The file an editor may be given. A folder is not one: opening it could run
/// the tasks it holds. Nor is a workspace file, which opens folders.
fn editable(found: &Found) -> Option<&Path> {
    match found {
        Found::File(at) => at
            .extension()
            .is_none_or(|extension| !extension.eq_ignore_ascii_case("code-workspace"))
            .then_some(at),
        Found::Folder(_) => None,
    }
}

/// The address that opens `file` at `position` in the editor `scheme` belongs
/// to. The editors read numbers after a `:` as the position, so a path with a
/// `:` of its own has none, and opens without its line.
fn position_url(scheme: &str, file: &Path, position: Position) -> Option<String> {
    let path = file.to_str().filter(|path| !path.contains(':'))?;
    let path: String = path
        .bytes()
        .map(|byte| match char::from(byte) {
            c if c.is_ascii_alphanumeric() || "/-._~".contains(c) => c.to_string(),
            _ => format!("%{byte:02X}"),
        })
        .collect();
    let (line, column) = (position.line.max(1), position.column.unwrap_or(1).max(1));
    Some(format!("{scheme}://file{path}:{line}:{column}"))
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::symlink;

    use super::*;

    /// A folder with a few files in it, by its own path with no links.
    fn project() -> (tempfile::TempDir, PathBuf) {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        fs::create_dir_all(root.join("src/a folder")).unwrap();
        for file in ["src/App.tsx", "src/a folder/é.ts", "-rf", "run.command"] {
            fs::write(root.join(file), "x").unwrap();
        }
        (temp, root)
    }

    fn at(folder: &Path) -> Place {
        Place {
            folder: Some(folder.into()),
            command: Some("zsh".into()),
        }
    }

    #[test]
    fn a_path_is_found_from_the_terminals_folder() {
        let (_temp, root) = project();
        let find = |text: &str| find(text, &at(&root), &[]);
        let file = |name: &str| Some(Found::File(root.join(name)));
        assert_eq!(find("src/App.tsx"), file("src/App.tsx"));
        assert_eq!(find("./src/../src//App.tsx"), file("src/App.tsx"));
        assert_eq!(find("src/a folder/é.ts"), file("src/a folder/é.ts"));
        assert_eq!(
            find(root.join("run.command").to_str().unwrap()),
            file("run.command")
        );
        assert_eq!(find("src/"), Some(Found::Folder(root.join("src"))));
        assert_eq!(find("-rf"), file("-rf"));
        for text in [
            "",
            "src/gone.ts",
            "src/App.tsx/x",
            "src/App.tsx/..",
            "src/App.tsx/..namedfork/rsrc",
            "src/App.tsx\n",
            "src/App.tsx\0",
            "file:///etc/hosts",
            "~nobody/x",
        ] {
            assert_eq!(find(text), None, "{text:?}");
        }
        assert_eq!(find(&"a/".repeat(MAX_PATH_BYTES)), None);
    }

    #[test]
    fn without_a_folder_only_a_full_path_is_found() {
        let (_temp, root) = project();
        let nowhere = Place::default();
        assert_eq!(find("src/App.tsx", &nowhere, &[]), None);
        assert!(find(root.join("src/App.tsx").to_str().unwrap(), &nowhere, &[]).is_some());
    }

    #[test]
    fn a_program_on_another_machine_has_no_files_here() {
        let (_temp, root) = project();
        for (command, here) in [
            ("ssh box", false),
            ("ssh", false),
            ("docker run -it x sh", false),
            ("sshx", true),
            ("vim ssh", true),
        ] {
            let place = Place {
                command: Some(command.into()),
                ..at(&root)
            };
            assert_eq!(
                find("src/App.tsx", &place, &[]).is_some(),
                here,
                "{command}"
            );
        }
    }

    #[test]
    fn links_are_followed_and_loops_are_not() {
        let (_temp, root) = project();
        symlink("src", root.join("near")).unwrap();
        symlink(root.join("near/App.tsx"), root.join("far")).unwrap();
        symlink("loop", root.join("loop")).unwrap();
        symlink("gone", root.join("dangling")).unwrap();
        let find = |text: &str| find(text, &at(&root), &[]);
        let app = Some(Found::File(root.join("src/App.tsx")));
        assert_eq!(find("far"), app);
        assert_eq!(find("near/../near/App.tsx"), app);
        assert_eq!(find("loop"), None);
        assert_eq!(find("dangling"), None);
    }

    #[test]
    fn a_pipe_or_a_device_is_not_a_file() {
        let (_temp, root) = project();
        let pipe = root.join("pipe");
        let name = std::ffi::CString::new(pipe.to_str().unwrap()).unwrap();
        // SAFETY: a NUL-terminated path.
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        assert_eq!(find("pipe", &at(&root), &[]), None);
        assert_eq!(find("/dev/null", &at(&root), &[]), None);
    }

    /// The volumes here are ordinary folders, so a path into one would be
    /// found if anything looked.
    #[test]
    fn no_step_is_taken_on_a_volume_elsewhere() {
        let (_temp, root) = project();
        for share in ["Share", "strasse", "Größe", "caf\u{e9}", "日本", "src/in"] {
            fs::create_dir(root.join(share)).unwrap();
            fs::write(root.join(share).join("a.ts"), "x").unwrap();
        }
        symlink("Share/a.ts", root.join("link")).unwrap();
        symlink(root.join("Share"), root.join("folder-link")).unwrap();
        symlink("\u{17f}hare", root.join("folded-link")).unwrap();
        let at = at(&root);
        let mounted = |names: &[&str]| away(names.iter().map(|name| root.join(name)).collect());
        let volumes = mounted(&["Share", "strasse", "Größe", "caf\u{e9}", "src/in"]);
        for text in [
            "Share",
            "Share/a.ts",
            "SHARE/a.ts",
            "src/../share/a.ts",
            "\u{17f}hare/a.ts",
            "stra\u{df}e/a.ts",
            "STRA\u{1e9e}E/a.ts",
            "\u{17f}tra\u{17f}\u{17f}e/a.ts",
            "Größe/a.ts",
            "GRÖSSE/a.ts",
            "gro\u{308}\u{df}e/a.ts",
            "caf\u{e9}/a.ts",
            "cafe\u{301}/a.ts",
            "CAFE\u{301}/a.ts",
            "\u{17f}rc/in/a.ts",
            "SRC/IN/a.ts",
            "link",
            "folder-link/a.ts",
            "folded-link/a.ts",
        ] {
            assert_eq!(find(text, &at, &volumes), None, "{text}");
            // Not because there is nothing there: macOS takes the spelling.
            assert!(find(text, &at, &[]).is_some(), "{text} is not a file");
        }
        // Beside them, a name spelled as it is on disk is still a file.
        for text in ["src/App.tsx", "日本/a.ts", "src/a folder/é.ts"] {
            assert!(find(text, &at, &volumes).is_some(), "{text}");
        }
        // The terminal's own folder can be on one.
        let inside = super::tests::at(&root.join("Share"));
        assert_eq!(find("a.ts", &inside, &volumes), None);
        // The kernel can name the same folder through the data volume.
        let data = Path::new("/System/Volumes/Data").join(root.strip_prefix("/").unwrap());
        assert_eq!(
            find("Share/a.ts", &at, &away(vec![data.join("Share")])),
            None
        );
        let spelled = Path::new("/\u{17f}ystem/Volume\u{17f}/Data")
            .join(root.strip_prefix("/").unwrap())
            .join("Share/a.ts");
        assert_eq!(find(spelled.to_str().unwrap(), &at, &volumes), None);
        assert!(find(spelled.to_str().unwrap(), &at, &[]).is_some());
    }

    #[test]
    fn a_volume_inside_another_is_not_asked_about() {
        let (_temp, root) = project();
        let volumes = away(vec![root.join("src"), root.join("src/a folder")]);
        assert_eq!(volumes.len(), 1);
        assert_eq!(volumes[0].name, "src");
    }

    #[test]
    fn this_macs_own_devices_and_the_names_that_reach_any_file_are_refused() {
        let volumes = away(macos::volumes_elsewhere().unwrap());
        for text in [
            "/dev",
            "/DEV/fd",
            "/.vol/1/2",
            "/.nofollow/etc/hosts",
            "/.file/id=1.2",
            "/.RESOLVE/1/etc",
        ] {
            assert_eq!(find(text, &Place::default(), &volumes), None, "{text}");
        }
        assert!(find("/etc/hosts", &Place::default(), &volumes).is_some());
    }

    #[test]
    fn a_lookup_that_never_ends_holds_nothing_else_up() {
        assert_eq!(in_time(|| Some(1)), Some(1));
        let (release, held) = mpsc::channel::<()>();
        let started = std::time::Instant::now();
        assert_eq!(in_time(move || held.recv().ok()), None);
        // One at a time: the next gives up too, rather than joining it.
        assert_eq!(in_time(|| Some(2)), None);
        assert!(started.elapsed() < PATIENCE * 4);
        release.send(()).unwrap();
        assert_eq!(in_time(|| Some(3)), Some(3));
    }

    #[test]
    fn an_editor_gets_files_and_never_a_folder_or_a_workspace() {
        let file = |name: &str| Found::File(Path::new("/p").join(name));
        for name in ["a.ts", "run.command", "run.sh", "x.terminal", "Makefile"] {
            assert!(editable(&file(name)).is_some(), "{name}");
        }
        assert_eq!(editable(&file("a.code-workspace")), None);
        assert_eq!(editable(&file("a.Code-Workspace")), None);
        assert_eq!(editable(&Found::Folder("/p/Fix.app".into())), None);
    }

    #[test]
    fn a_url_is_only_ever_the_file_and_its_place() {
        let url = |path: &str, line, column| {
            position_url("vscode", Path::new(path), Position { line, column })
        };
        assert_eq!(
            url("/p/App.tsx", 42, None).unwrap(),
            "vscode://file/p/App.tsx:42:1"
        );
        assert_eq!(
            url("/p/App.tsx", 0, Some(7)).unwrap(),
            "vscode://file/p/App.tsx:1:7"
        );
        assert_eq!(
            url("/p/a b?windowId=_blank#é%2F\"'&.ts", 1, None).unwrap(),
            "vscode://file/p/a%20b%3FwindowId%3D_blank%23%C3%A9%252F%22%27%26.ts:1:1"
        );
        assert_eq!(url("/p/a:7.ts", 42, None), None);
    }
}
