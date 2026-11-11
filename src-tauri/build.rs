use sha2::{Digest, Sha256};
use std::{
    env, fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

fn collect(root: &Path, path: &Path, files: &mut Vec<PathBuf>) {
    let meta = fs::symlink_metadata(path).expect("Fingerprint input is readable");
    assert!(
        !meta.file_type().is_symlink(),
        "Fingerprint inputs must be ordinary files"
    );
    if meta.is_dir() {
        for entry in fs::read_dir(path).expect("Fingerprint directory is readable") {
            collect(
                root,
                &entry.expect("Fingerprint entry is readable").path(),
                files,
            );
        }
    } else if meta.is_file() {
        assert!(path.starts_with(root));
        files.push(path.to_path_buf());
    }
}
fn fingerprint() {
    let native = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let root = native.parent().unwrap();
    let mut files = Vec::new();
    for input in [
        "src",
        "public",
        "demo",
        "dist",
        "src-tauri/src",
        "src-tauri/migrations",
        "src-tauri/capabilities",
        "src-tauri/icons",
        "src-tauri/windows",
        "src-tauri/build.rs",
        "src-tauri/Cargo.toml",
        "src-tauri/Cargo.lock",
        "src-tauri/tauri.conf.json",
        "src-tauri/tauri.laptop.conf.json",
        "src-tauri/tauri.stress.conf.json",
        "package.json",
        "package-lock.json",
        "index.html",
        "vite.config.ts",
        "tsconfig.json",
    ] {
        let path = root.join(input);
        println!("cargo:rerun-if-changed={}", path.display());
        // Optional public folder may be absent; all shipped inputs must be readable.
        if input == "public" && !path.exists() {
            continue;
        }
        collect(root, &path, &mut files);
    }
    files.sort_by_key(|p| {
        p.strip_prefix(root)
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/")
    });
    let mut hash = Sha256::new();
    let mut manifest = String::new();
    for path in files {
        let name = path
            .strip_prefix(root)
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        let digest = format!(
            "{:x}",
            Sha256::digest(fs::read(&path).expect("Fingerprint file is readable"))
        );
        let line = format!("{name}\t{digest}\n");
        hash.update(line.as_bytes());
        manifest.push_str(&line);
    }
    let fingerprint = format!("{:x}", hash.finalize());
    let profile = env::var("PROFILE").unwrap();
    let target = env::var("TARGET").unwrap();
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let edition = match (
        env::var_os("CARGO_FEATURE_LAPTOP").is_some(),
        env::var_os("CARGO_FEATURE_STRESS_TEST").is_some(),
    ) {
        (true, true) => "laptop-stress",
        (true, false) => "laptop",
        (false, true) => "stress",
        _ => "desktop",
    };
    let id = format!(
        "{}-{edition}-{profile}-{}-{stamp}",
        env::var("CARGO_PKG_VERSION").unwrap(),
        &fingerprint[..12]
    );
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("build-inputs.sha256"), manifest).unwrap();
    for (key, value) in [
        ("ORGANISATION_BUILD_ID", id),
        ("ORGANISATION_SOURCE_SHA256", fingerprint),
        ("ORGANISATION_BUILD_PROFILE", profile),
        ("ORGANISATION_BUILD_TARGET", target),
    ] {
        println!("cargo:rustc-env={key}={value}");
    }
}

fn main() {
    fingerprint();
    let manifest = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let photos = manifest.join("../demo/portraits");
    println!("cargo:rerun-if-changed=../demo/manifest.json");
    let mut source = String::from("const IMAGES: [&[u8]; 100] = [\n");
    for index in 1..=100 {
        let path = photos.join(format!("{index:03}.jpg"));
        println!("cargo:rerun-if-changed={}", path.display());
        source.push_str(&format!("include_bytes!({:?}),\n", path));
    }
    source.push_str("];\n");
    let output = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    std::fs::write(output.join("demo_images.rs"), source).expect("Unable to embed demo portraits");
    tauri_build::build()
}
