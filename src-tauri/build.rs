fn main() {
    google_keys();
    gnu_skip_default_manifest();
    tauri_build::build();
    tests_get_manifest();
}

/// Bakes the Google OAuth keys into the build: from the environment, else from `.env.local` in the project root.
/// Nothing is printed. Without the keys the build still works and reports `configured: false`.
fn google_keys() {
    // The phone signs in through Google Play services: no key or secret goes into an APK.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        return;
    }
    println!("cargo:rerun-if-changed=../.env.local");
    let file = std::fs::read_to_string("../.env.local").unwrap_or_default();
    for name in ["GOOGLE_DESKTOP_CLIENT_ID", "GOOGLE_DESKTOP_CLIENT_SECRET"] {
        println!("cargo:rerun-if-env-changed={name}");
        let from_file = || {
            file.lines().find_map(|line| {
                let (key, value) = line.trim().split_once('=')?;
                (key.trim() == name).then(|| value.trim().trim_matches(['"', '\'']).to_string())
            })
        };
        if let Some(value) = std::env::var(name).ok().filter(|v| !v.is_empty()).or_else(from_file) {
            println!("cargo:rustc-env={name}={value}");
        }
    }
}

/// A test exe without the Windows manifest (Common Controls v6) does not start (STATUS_ENTRYPOINT_NOT_FOUND).
/// tauri-build links its resource into every target; with MinGW the tests are given it once more. MSVC must
/// not be: the same resource twice stops the link (CVT1100: duplicate resource, type VERSION).
fn tests_get_manifest() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") || std::env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("gnu") {
        return;
    }
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    for name in ["resource.lib", "libresource.a"] {
        let p = out.join(name);
        if p.exists() {
            println!("cargo:rustc-link-arg-tests={}", p.display());
        }
    }
}

/// The GNU toolchain (MinGW) adds its own manifest (`default-manifest.o`), which conflicts with Tauri's:
/// the linker keeps only one, Common Controls v6 is lost and the exe does not start.
/// GCC includes that file only if it finds it on its search path, so an empty object with the same name
/// is put first through `-B`. Not used with MSVC (CI).
fn gnu_skip_default_manifest() {
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("gnu") || std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("no-default-manifest");
    let _ = std::fs::create_dir_all(&out);
    let src = out.join("empty.c");
    let obj = out.join("default-manifest.o");
    std::fs::write(&src, "/* empty: replaces MinGW's default-manifest.o */\n").unwrap();
    let ok = std::process::Command::new("gcc").arg("-c").arg(&src).arg("-o").arg(&obj).status().is_ok_and(|s| s.success());
    if ok {
        println!("cargo:rustc-link-arg=-B{}", out.display());
    } else {
        println!("cargo:warning=gcc not found: MinGW will add its manifest and the exe may not start");
    }
}
