//! What the demo app's build holds, read from Cargo and not from a window.

#[path = "../../longshell-core/tests/support/mod.rs"]
mod support;

use std::path::Path;
use std::process::Command;

use support::{foundations_in, refusal, resolve, Foundations, Package};

fn demo() -> Package<'static> {
    Package {
        name: "longshell-demo",
        folder: Path::new(env!("CARGO_MANIFEST_DIR")),
        lockfile: Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.lock")),
    }
}

/// Every package a build of the demo compiles in, with `features` on.
fn packages_built_with(features: &[&str]) -> String {
    let cargo = std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let output = Command::new(cargo)
        .args(["tree", "--locked", "--edges", "normal", "--prefix", "none"])
        .args(features)
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .output()
        .expect("run cargo");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).into_owned()
}

// Two copies of the foundation would each keep their own count of writes in
// flight. Cargo refuses to resolve two, so the build stops before it compiles.

#[test]
fn the_demo_resolves_one_copy_of_the_foundation() {
    let output = resolve(&demo(), Foundations::One);

    assert!(output.status.success(), "{}", refusal(&output));
    assert_eq!(foundations_in(&output).len(), 1, "{output:?}");
}

#[test]
fn the_demo_does_not_build_with_a_second_copy_of_the_foundation() {
    let output = resolve(&demo(), Foundations::Two);

    assert!(!output.status.success(), "{:?}", foundations_in(&output));
    let said = refusal(&output);
    assert!(
        said.contains("links to the native library `longshell-core`"),
        "{said}"
    );
}

// The WebDriver server lets anything on the machine drive the window, so only
// the build the tests use may have it.

#[test]
fn only_the_test_build_has_the_webdriver_server() {
    let server = "tauri-plugin-wdio-webdriver v";

    assert!(!packages_built_with(&[]).contains(server));
    assert!(packages_built_with(&["--features", "webdriver"]).contains(server));
}
