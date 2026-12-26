fn main() {
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") { return; }
    let out = std::env::var("OUT_DIR").unwrap();
    let res = format!("{out}/icon.o");
    let ok = std::process::Command::new("x86_64-w64-mingw32-windres").args(["icon.rc", "-O", "coff", "-o", &res]).status().map(|s| s.success()).unwrap_or(false);
    if ok { println!("cargo:rustc-link-arg-bins={res}"); }
    println!("cargo:rerun-if-changed=icon.rc");
    println!("cargo:rerun-if-changed=payload/GlassDesk.exe");
}
