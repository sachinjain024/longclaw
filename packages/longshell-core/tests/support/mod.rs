//! Asks Cargo whether an app's dependencies can be resolved, with or without
//! a second copy of the foundation among them.
//!
//! An app's own tests use this file as well as the foundation's, so that each
//! app shows the same thing about itself.

use std::fs;
use std::path::Path;
use std::process::{Command, Output};

/// The package under test, as an app or another package depends on it.
pub struct Package<'a> {
    /// Its name in its `Cargo.toml`.
    pub name: &'a str,
    /// The folder that holds its `Cargo.toml`.
    pub folder: &'a Path,
    /// The lockfile it is built with, so that Cargo resolves the versions the
    /// real build uses and has no reason to ask the network for others.
    pub lockfile: &'a Path,
}

/// How many copies of the foundation the build is given.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Foundations {
    /// The one the package already depends on.
    One,
    /// That one, and another version of it from somewhere else. This is what
    /// happens when two packages in one app ask for different versions.
    Two,
}

/// Runs Cargo's resolver over `package`, and gives back what it said.
///
/// It builds nothing. Resolving is the first thing every Cargo command does,
/// so a build of the same dependencies fails wherever this does.
pub fn resolve(package: &Package, foundations: Foundations) -> Output {
    let scratch = tempfile::tempdir().expect("make a scratch folder");
    let build = scratch.path().join("build");
    fs::create_dir_all(build.join("src")).expect("make the build's folder");
    fs::write(build.join("src/lib.rs"), "").expect("write the build's source");
    fs::copy(package.lockfile, build.join("Cargo.lock")).expect("copy the lockfile");

    let mut manifest = format!(
        "[package]\nname = \"one-build\"\nversion = \"0.0.0\"\nedition = \"2021\"\n\n\
         [workspace]\n\n[dependencies]\n\
         under-test = {{ package = \"{}\", path = '{}' }}\n",
        package.name,
        package.folder.display(),
    );
    if foundations == Foundations::Two {
        let second = scratch.path().join("second");
        fs::create_dir_all(second.join("src")).expect("make the second copy's folder");
        fs::write(second.join("src/lib.rs"), "").expect("write the second copy's source");
        fs::write(second.join("build.rs"), "fn main() {}\n").expect("write its build script");
        // Every version of the foundation claims the same `links` name, so
        // this one does too. Its version is one no release will have.
        fs::write(
            second.join("Cargo.toml"),
            "[package]\nname = \"longshell-core\"\nversion = \"999.0.0\"\n\
             edition = \"2021\"\nlinks = \"longshell-core\"\n",
        )
        .expect("write the second copy's manifest");
        manifest.push_str("second = { package = \"longshell-core\", path = \"../second\" }\n");
    }
    fs::write(build.join("Cargo.toml"), manifest).expect("write the build's manifest");

    let cargo = std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    Command::new(cargo)
        .args(["tree", "--edges", "normal,build", "--prefix", "none"])
        // The list is read as text. A run that asks Cargo for colour, as a
        // CI job does, would get the mark of a repeated package in colour.
        .args(["--color", "never"])
        .arg("--manifest-path")
        .arg(build.join("Cargo.toml"))
        // A target folder or a profile set for the run that started this test
        // is not this build's.
        .env_remove("CARGO_TARGET_DIR")
        .output()
        .expect("run cargo")
}

/// The copies of the foundation Cargo listed, one for each version or source.
pub fn foundations_in(output: &Output) -> Vec<String> {
    let mut found: Vec<String> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter(|line| line.starts_with("longshell-core v"))
        .map(|line| line.trim_end_matches(" (*)").to_owned())
        .collect();
    found.sort();
    found.dedup();
    found
}

/// What Cargo printed when it refused.
pub fn refusal(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}
