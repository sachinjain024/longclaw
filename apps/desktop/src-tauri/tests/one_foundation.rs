//! LongClaw's build holds one copy of the Longshell foundation (LC-319p 1.2a).
//!
//! The foundation counts the writes in flight, and LongClaw asks that count
//! before it restarts to update. A second copy, which a plugin asking for
//! another version would bring, would keep a count of its own, and a ticket
//! being saved through it would not hold the restart. So the build stops
//! instead: Cargo refuses to resolve two copies, before anything compiles.
//!
//! The foundation's own test of this is `packages/longshell-core/tests/`
//! `one_foundation.rs`. This one is about LongClaw's dependencies, so it reads
//! LongClaw's manifest and lockfile. The helper is the foundation's, read from
//! where it lives; when `packages/` leaves this repository (step 2.4) it comes
//! here.

#[path = "../../../../packages/longshell-core/tests/support/mod.rs"]
mod support;

use std::path::Path;

use support::{foundations_in, refusal, resolve, Foundations, Package};

fn longclaw() -> Package<'static> {
    Package {
        name: "longclaw-desktop",
        folder: Path::new(env!("CARGO_MANIFEST_DIR")),
        lockfile: Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.lock")),
    }
}

#[test]
fn longclaw_resolves_one_copy_of_the_foundation() {
    let output = resolve(&longclaw(), Foundations::One);

    assert!(output.status.success(), "{}", refusal(&output));
    assert_eq!(foundations_in(&output).len(), 1, "{output:?}");
}

#[test]
fn longclaw_does_not_build_with_a_second_copy_of_the_foundation() {
    let output = resolve(&longclaw(), Foundations::Two);

    assert!(!output.status.success(), "{:?}", foundations_in(&output));
    let said = refusal(&output);
    assert!(
        said.contains("links to the native library `longshell-core`"),
        "{said}"
    );
}
