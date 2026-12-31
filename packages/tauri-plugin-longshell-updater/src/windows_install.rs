//! What this plugin decides before Tauri's updater starts an installer on
//! Windows: which installer put the running copy where it is, whether the
//! file that was downloaded is one of the same type, and whether it may be
//! written where Tauri will write it.
//!
//! Starting the installer is Tauri's, and so is ending the app once it has
//! started. What this plugin does not have on Windows is the guarantee it has
//! on macOS and Linux: an installer that fails late can leave no version that
//! opens. The package's README says what a test showed for each case.
//!
//! The decisions are plain ones over paths and bytes, so the tests here run on
//! every system. Only the two functions that ask Windows are Windows' own.

use std::path::{Path, PathBuf};

/// The two installers an app can be given to people as on Windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallerType {
    /// A program made with NSIS (`-setup.exe`).
    Nsis,
    /// A Windows Installer package (`.msi`).
    Msi,
}

impl InstallerType {
    /// Which of the two a file is, by how it begins. This is how Tauri's
    /// updater decides how to run it. Anything else is neither, an archive
    /// with an installer inside it included.
    pub fn of(file: &[u8]) -> Option<Self> {
        // What every program on Windows begins with.
        const PROGRAM: &[u8] = b"MZ";
        // What a compound file begins with, which is what a package is.
        const PACKAGE: &[u8] = &[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
        if file.starts_with(PROGRAM) {
            Some(Self::Nsis)
        } else if file.starts_with(PACKAGE) {
            Some(Self::Msi)
        } else {
            None
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Nsis => "an NSIS installer",
            Self::Msi => "an MSI installer",
        }
    }
}

/// Refuses a verified download that is not an installer of the type that put
/// the running copy where it is. An update server can offer one: Tauri's
/// updater asks for the copy's own type first, and then takes the entry that
/// names no type. Run, it could leave a second copy of the app in another
/// folder. The error is in words for a log.
pub(crate) fn same_type(file: &[u8], installed_by: InstallerType) -> Result<(), String> {
    match InstallerType::of(file) {
        Some(found) if found == installed_by => Ok(()),
        found => Err(format!(
            "this copy was installed by {}, and the update is {}, so it was discarded",
            installed_by.name(),
            found.map_or("neither kind of installer", InstallerType::name)
        )),
    }
}

/// The folder of the program at `running`, if it is one of `recorded`: the
/// folders an installer wrote down for what it installed. A copy of the
/// program anywhere else is not the one an update would replace.
///
/// Both sides are read by their real paths, so a short name, a link or
/// another case of a letter does not make two folders out of one.
pub(crate) fn installed_folder(running: &Path, recorded: &[String]) -> Option<PathBuf> {
    let folder = std::fs::canonicalize(running).ok()?.parent()?.to_path_buf();
    recorded
        .iter()
        // NSIS writes the folder with quotes around it.
        .map(|folder| Path::new(folder.trim().trim_matches('"')))
        .filter(|recorded| recorded.is_absolute())
        .filter_map(|recorded| std::fs::canonicalize(recorded).ok())
        .any(|recorded| recorded == folder)
        .then_some(folder)
}

/// Refuses to have an installer written to `temporary` unless that is inside
/// `own`, the person's own folder, which Windows lets no other person write
/// to. Tauri's updater writes the verified installer to a new folder in the
/// temporary files and then has Windows run it. In a folder that other people
/// may write to, one of them could change it in between. The error is in
/// words for a log.
pub(crate) fn only_the_person_writes_to(
    temporary: &Path,
    own: Option<&Path>,
) -> Result<(), String> {
    let real = |path: &Path| std::fs::canonicalize(path).ok();
    match (real(temporary), own.and_then(real)) {
        (Some(temporary), Some(own)) if temporary.starts_with(&own) => Ok(()),
        _ => Err(format!(
            "the folder for temporary files ({}) is not inside the person's own folder, \
             so the installer was not written there",
            temporary.display()
        )),
    }
}

/// Asks the question above of the folder Tauri's updater will use.
#[cfg(windows)]
pub(crate) fn may_write_the_installer() -> Result<(), String> {
    let own = std::env::var_os("USERPROFILE").map(PathBuf::from);
    only_the_person_writes_to(&std::env::temp_dir(), own.as_deref())
}

/// The installer that put this process's program where it is, and the folder
/// it is in. Nothing for any other copy: a build run from where it was
/// compiled, or the program copied somewhere else.
#[cfg(windows)]
pub(crate) fn this_copy() -> Option<(InstallerType, PathBuf)> {
    use tauri::utils::config::BundleType;

    // Tauri's bundler writes into the program which installer it went into.
    let installer = match tauri::utils::platform::bundle_type()? {
        BundleType::Nsis => InstallerType::Nsis,
        BundleType::Msi => InstallerType::Msi,
        _ => return None,
    };
    let running = std::env::current_exe().ok()?;
    installed_folder(&running, &recorded_by(installer)).map(|folder| (installer, folder))
}

/// Every folder an installer of this type recorded in Windows' list of
/// installed apps, for this person and for everybody.
#[cfg(windows)]
fn recorded_by(installer: InstallerType) -> Vec<String> {
    const INSTALLED_APPS: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    let mut folders = Vec::new();
    for root in [
        windows_registry::CURRENT_USER,
        windows_registry::LOCAL_MACHINE,
    ] {
        let Ok(apps) = root.open(INSTALLED_APPS) else {
            continue;
        };
        let Ok(names) = apps.keys() else { continue };
        for name in names {
            let Ok(app) = apps.open(&name) else { continue };
            // Windows Installer marks its own.
            let is_msi = app.get_u32("WindowsInstaller").is_ok_and(|mark| mark == 1);
            if is_msi != (installer == InstallerType::Msi) {
                continue;
            }
            if let Ok(folder) = app.get_string("InstallLocation") {
                folders.push(folder);
            }
        }
    }
    folders
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const PACKAGE: &[u8] = b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1 and the rest";
    const PROGRAM: &[u8] = b"MZ and the rest";

    #[test]
    fn an_installer_of_the_other_type_is_refused_in_both_directions() {
        assert_eq!(same_type(PROGRAM, InstallerType::Nsis), Ok(()));
        assert_eq!(same_type(PACKAGE, InstallerType::Msi), Ok(()));

        let program_for_msi = same_type(PROGRAM, InstallerType::Msi).unwrap_err();
        assert!(
            program_for_msi.contains("the update is an NSIS installer"),
            "{program_for_msi}"
        );
        let package_for_nsis = same_type(PACKAGE, InstallerType::Nsis).unwrap_err();
        assert!(
            package_for_nsis.contains("the update is an MSI installer"),
            "{package_for_nsis}"
        );
    }

    #[test]
    fn a_file_that_is_neither_installer_is_refused_for_both() {
        for file in [
            &b""[..],
            b"M",
            b"PK\x03\x04 an archive with an installer in it",
            &PACKAGE[..7],
            b"<html>",
        ] {
            assert_eq!(InstallerType::of(file), None);
            for installer in [InstallerType::Nsis, InstallerType::Msi] {
                assert!(same_type(file, installer).is_err(), "{file:?}");
            }
        }
    }

    #[test]
    fn a_copy_is_installed_only_where_its_installer_recorded_it() {
        let temp = tempfile::tempdir().unwrap();
        let installed = temp.path().join("Programs").join("Notes");
        let copied = temp.path().join("Desktop");
        for folder in [&installed, &copied] {
            fs::create_dir_all(folder).unwrap();
            fs::write(folder.join("notes.exe"), b"").unwrap();
        }
        let plain = installed.display().to_string();
        let quoted = format!("\"{plain}\"");
        let trailing = format!("{plain}{}", std::path::MAIN_SEPARATOR);
        let real = fs::canonicalize(&installed).unwrap();

        for recorded in [&plain, &quoted, &trailing] {
            let recorded = [String::new(), recorded.clone()];
            assert_eq!(
                installed_folder(&installed.join("notes.exe"), &recorded),
                Some(real.clone()),
                "{recorded:?}"
            );
            assert_eq!(
                installed_folder(&copied.join("notes.exe"), &recorded),
                None,
                "{recorded:?}"
            );
        }
    }

    #[test]
    fn a_folder_that_is_not_the_one_recorded_is_not_an_install() {
        let temp = tempfile::tempdir().unwrap();
        let inside = temp.path().join("Notes").join("tools");
        fs::create_dir_all(&inside).unwrap();
        let program = inside.join("notes.exe");
        fs::write(&program, b"").unwrap();
        let above = temp.path().join("Notes").display().to_string();

        for recorded in [
            vec![],
            // An installer that recorded nothing, or a folder with no root.
            vec![String::new(), "\"\"".to_owned(), "tools".to_owned()],
            // The folder above it, and one that is gone.
            vec![above, temp.path().join("gone").display().to_string()],
        ] {
            assert_eq!(installed_folder(&program, &recorded), None, "{recorded:?}");
        }
    }

    #[test]
    fn an_installer_is_written_only_inside_the_persons_own_folder() {
        let temp = tempfile::tempdir().unwrap();
        let own = temp.path().join("sam");
        let temporary = own.join("AppData").join("Local").join("Temp");
        let shared = temp.path().join("Temp");
        // Begins with the same letters and is another folder.
        let beside = temp.path().join("samantha");
        for folder in [&temporary, &shared, &beside] {
            fs::create_dir_all(folder).unwrap();
        }

        assert_eq!(only_the_person_writes_to(&temporary, Some(&own)), Ok(()));
        for elsewhere in [&shared, &beside, &temp.path().join("gone")] {
            assert!(
                only_the_person_writes_to(elsewhere, Some(&own)).is_err(),
                "{elsewhere:?}"
            );
        }
        assert!(only_the_person_writes_to(&temporary, None).is_err());
    }
}
