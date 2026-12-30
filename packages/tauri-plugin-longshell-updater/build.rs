/// The commands a window may be allowed to call, one permission each.
const COMMANDS: &[&str] = &[
    "status",
    "check",
    "next_check",
    "download",
    "install",
    "open_download_page",
    "open_release_notes",
];

/// What a program that opens a Tauri app must declare on Windows: that it
/// uses version 6 of the common controls. An app's own build embeds this in
/// the app. A test program is not an app, and without it Windows refuses to
/// start one that opens Tauri's test app.
const TEST_MANIFEST: &str = r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity
        type="win32"
        name="Microsoft.Windows.Common-Controls"
        version="6.0.0.0"
        processorArchitecture="*"
        publicKeyToken="6595b64144ccf1df"
        language="*"
      />
    </dependentAssembly>
  </dependency>
</assembly>
"#;

/// Embeds the manifest in this package's test programs, and in nothing an
/// app is built from.
fn embed_manifest_in_tests() {
    let windows = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows");
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if !(windows && msvc) {
        return;
    }
    let out = std::env::var("OUT_DIR").expect("cargo sets OUT_DIR");
    let manifest = std::path::Path::new(&out).join("tests.manifest");
    std::fs::write(&manifest, TEST_MANIFEST).expect("write the manifest for the tests");
    println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
    println!(
        "cargo:rustc-link-arg-tests=/MANIFESTINPUT:{}",
        manifest.display()
    );
}

fn main() {
    embed_manifest_in_tests();
    tauri_plugin::Builder::new(COMMANDS).build();
}
