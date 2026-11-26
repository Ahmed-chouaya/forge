use std::path::Path;

fn main() {
    let dist = Path::new(env!("CARGO_MANIFEST_DIR")).join("../web/dist");
    println!("cargo:rerun-if-changed={}", dist.display());
    if !dist.join("index.html").exists() {
        std::fs::create_dir_all(&dist).expect("create web/dist");
        std::fs::write(dist.join("index.html"), "<!doctype html><title>Forge</title><body style=\"background:#050404;color:#f6e9d6;font-family:monospace;padding:2rem\">The web UI is not built. Run <code>npm run app:build</code> in the forge repo.</body>").expect("write placeholder");
    }
}
