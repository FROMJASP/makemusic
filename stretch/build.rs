// Signalsmith Stretch is header-only C++; deze schil maakt er een paar C-functies van
// (src/wrapper.cpp). Geen bindgen: de declaraties staan met de hand in src/lib.rs.
fn main() {
    println!("cargo:rerun-if-changed=src/wrapper.cpp");
    println!("cargo:rerun-if-changed=vendor");
    cc::Build::new()
        .file("src/wrapper.cpp")
        .include("vendor")
        .include("vendor/signalsmith-stretch")
        .cpp(true)
        .std("c++14")
        .opt_level(3)
        .warnings(false)
        .compile("ohmydaw-signalsmith");
}
