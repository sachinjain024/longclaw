//! Does nothing. Cargo asks for a build script beside the `links` key in
//! `Cargo.toml`, and that key is what keeps a build to one copy of this crate.

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
}
