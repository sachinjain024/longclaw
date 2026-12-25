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
//!   that is not on this Mac.
//! - **The page learns yes or no**, never the path, its kind or why not. It
//!   needs a terminal the host holds, and a page with one can already type
//!   `ls` into it, so this tells it nothing new.

use std::fs;
use std::path::{Component, Path, PathBuf};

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
        let place = client.place(&id)?;
        let away = macos::volumes_elsewhere();
        Ok(found(&paths, place.as_ref(), away.as_deref()))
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
        let place = client.place(&id)?;
        let away = macos::volumes_elsewhere();
        let found = place
            .zip(away)
            .and_then(|(place, away)| find(&path, &place, &away))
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

/// `away` is the volumes a path may not reach, or `None` when macOS would not
/// say, and then nothing is found.
fn found(paths: &[String], place: Option<&Place>, away: Option<&[PathBuf]>) -> Vec<bool> {
    let looking = place.zip(away).filter(|_| paths.len() <= MAX_PATHS);
    paths
        .iter()
        .map(|path| looking.is_some_and(|(place, away)| find(path, place, away).is_some()))
        .collect()
}

/// The file or folder `text` names in `place`. A FIFO, a socket or a device is
/// neither: an editor could wait on one for ever.
fn find(text: &str, place: &Place, away: &[PathBuf]) -> Option<Found> {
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
    let away: Vec<_> = away.iter().map(|volume| steps(volume)).collect();
    walk(&path, &away)
}

/// Follows `path` from the root, one step at a time, so that no step is taken
/// on a volume in `away`, nor inside a cloud folder not downloaded yet.
fn walk(path: &Path, away: &[Vec<String>]) -> Option<Found> {
    let mut at = PathBuf::from("/");
    let mut left = path.to_path_buf();
    let mut links = 0;
    // Whether `at` is a folder that can be looked in. A step after a file is
    // no path, though macOS has some that name part of one.
    let mut open = path.is_absolute();
    let mut folder = true;
    loop {
        let mut rest = left.components();
        let step = match rest.next() {
            None if folder => return Some(Found::Folder(at)),
            None => return Some(Found::File(at)),
            Some(step) => step,
        };
        match step {
            Component::RootDir => (at, open, folder) = ("/".into(), true, true),
            _ if !open => return None,
            Component::ParentDir => {
                at.pop();
            }
            Component::Normal(name) => {
                let next = at.join(name);
                if is_away(&next, away) {
                    return None;
                }
                let metadata = fs::symlink_metadata(&next).ok()?;
                if metadata.is_symlink() {
                    links += 1;
                    if links > MAX_LINKS {
                        return None;
                    }
                    left = fs::read_link(&next).ok()?.join(rest.as_path());
                    continue;
                }
                folder = metadata.is_dir();
                if !folder && !metadata.is_file() {
                    return None;
                }
                open = folder && !macos::is_not_downloaded(&metadata);
                at = next;
            }
            Component::CurDir | Component::Prefix(_) => {}
        }
        left = rest.as_path().to_path_buf();
    }
}

/// Whether `path` is on one of the volumes in `away`, or spelled with one of
/// the names at the root, such as `/.vol`, that reach any file by another way.
fn is_away(path: &Path, away: &[Vec<String>]) -> bool {
    let path = steps(path);
    path.first().is_some_and(|first| first.starts_with('.'))
        || away.iter().any(|volume| {
            !volume.is_empty()
                && volume.len() <= path.len()
                && volume.iter().zip(&path).all(|(a, b)| same_name(a, b))
        })
}

/// A path's names as macOS compares them: without case, and without the
/// prefix the data volume's folders also have.
fn steps(path: &Path) -> Vec<String> {
    let names: Vec<String> = path
        .components()
        .filter(|step| matches!(step, Component::Normal(_)))
        .map(|step| step.as_os_str().to_string_lossy().to_lowercase())
        .collect();
    match names.as_slice() {
        [system, volumes, data, rest @ ..]
            if system == "system" && volumes == "volumes" && data == "data" =>
        {
            rest.to_vec()
        }
        _ => names,
    }
}

/// An accent can be spelled in more than one way, so two names that both have
/// letters past ASCII count as the same: the answer is then "not a link".
fn same_name(a: &str, b: &str) -> bool {
    a == b || !(a.is_ascii() || b.is_ascii())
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
    use super::*;
    use std::os::unix::fs::symlink;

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

    /// The volume here is an ordinary folder, so a path into it would be found
    /// if anything looked.
    #[test]
    fn no_step_is_taken_on_a_volume_elsewhere() {
        let (_temp, root) = project();
        fs::create_dir(root.join("Share")).unwrap();
        fs::write(root.join("Share/a.ts"), "x").unwrap();
        symlink("Share/a.ts", root.join("link")).unwrap();
        symlink(root.join("Share"), root.join("folder-link")).unwrap();
        let away = [root.join("Share")];
        let find = |text: &str, away: &[PathBuf]| find(text, &at(&root), away);
        for text in [
            "Share",
            "Share/a.ts",
            "SHARE/a.ts",
            "src/../share/a.ts",
            "link",
            "folder-link/a.ts",
        ] {
            assert_eq!(find(text, &away), None, "{text}");
        }
        assert!(find("Share/a.ts", &[]).is_some());
        assert!(find("src/App.tsx", &away).is_some());
        assert_eq!(super::find("a.ts", &at(&away[0]), &away), None);

        let data = Path::new("/System/Volumes/Data").join(away[0].strip_prefix("/").unwrap());
        assert_eq!(find("Share/a.ts", &[data]), None);
    }

    #[test]
    fn names_that_reach_any_file_another_way_are_refused() {
        for path in [
            "/.vol/1/2",
            "/.nofollow/net/x",
            "/.file/id=1.2",
            "/.RESOLVE/1/x",
        ] {
            assert!(is_away(Path::new(path), &[]), "{path}");
        }
        assert!(!is_away(Path::new("/Users/me/.zshrc"), &[]));
        let cafe = [steps(Path::new("/Volumes/caf\u{e9}"))];
        assert!(is_away(Path::new("/Volumes/cafe\u{301}/x"), &cafe));
        assert!(!is_away(Path::new("/Volumes/cafe/x"), &cafe));
    }

    #[test]
    fn the_page_is_told_yes_or_no_for_a_bounded_number() {
        let (_temp, root) = project();
        let place = at(&root);
        let paths = ["src/App.tsx".to_owned(), "gone.ts".to_owned()];
        assert_eq!(found(&paths, Some(&place), Some(&[])), [true, false]);
        assert_eq!(found(&paths, None, Some(&[])), [false, false]);
        assert_eq!(found(&paths, Some(&place), None), [false, false]);
        let many = vec!["src/App.tsx".to_owned(); MAX_PATHS + 1];
        assert!(!found(&many, Some(&place), Some(&[])).contains(&true));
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
