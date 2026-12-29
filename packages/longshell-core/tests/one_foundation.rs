//! One build holds one copy of the foundation.
//!
//! Two copies would each keep their own count of writes in flight, and an app
//! that asked one of them whether it was safe to quit would not hear about a
//! write the other was doing. So the foundation claims a `links` name, which
//! Cargo allows one package in a build to hold, and a build that would hold
//! two copies stops before it compiles anything.

mod support;

use std::path::Path;

use support::{foundations_in, refusal, resolve, Foundations, Package};

fn foundation() -> Package<'static> {
    Package {
        name: "longshell-core",
        folder: Path::new(env!("CARGO_MANIFEST_DIR")),
        lockfile: Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../Cargo.lock")),
    }
}

#[test]
fn a_build_with_one_copy_of_the_foundation_resolves() {
    let output = resolve(&foundation(), Foundations::One);

    assert!(output.status.success(), "{}", refusal(&output));
    assert_eq!(foundations_in(&output).len(), 1, "{output:?}");
}

#[test]
fn a_build_with_two_copies_of_the_foundation_is_refused_by_cargo() {
    let output = resolve(&foundation(), Foundations::Two);

    assert!(!output.status.success(), "{:?}", foundations_in(&output));
    let said = refusal(&output);
    assert!(
        said.contains("links to the native library `longshell-core`"),
        "{said}"
    );
}
