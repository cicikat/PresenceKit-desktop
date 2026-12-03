use super::*;
use crate::character_package::{pkg_safe_name, pkg_scan, pkg_target_name};
use std::io::Write;

fn make_zip(path: &Path, files: &[(&str, &[u8])]) {
    let f = fs::File::create(path).unwrap();
    let mut w = zip::ZipWriter::new(f);
    let opts = zip::write::SimpleFileOptions::default();
    for (n, b) in files {
        w.start_file(*n, opts).unwrap();
        w.write_all(b).unwrap();
    }
    w.finish().unwrap();
}

#[test]
fn rejects_unsafe_names() {
    for bad in ["../a", "/a", "a/../b", r"a\b", "/abs/x", ".hidden", "a//b", ""] {
        assert!(!pkg_safe_name(bad), "{bad}");
    }
    assert!(pkg_safe_name("motions/walk.glb"));
}

#[test]
fn scan_rejects_traversal_and_duplicates() {
    let dir = std::env::temp_dir().join(format!("pkgtest-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let p = dir.join("bad.zip");
    make_zip(&p, &[("../evil.txt", b"x")]);
    let mut a = zip::ZipArchive::new(fs::File::open(&p).unwrap()).unwrap();
    assert!(pkg_scan(&mut a).is_err());
    let q = dir.join("dup.zip");
    make_zip(&q, &[("a.txt", b"1"), ("A.txt", b"2")]);
    let mut a = zip::ZipArchive::new(fs::File::open(&q).unwrap()).unwrap();
    assert!(pkg_scan(&mut a).is_err());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn target_mapping_is_flat_and_scoped() {
    let m: serde_json::Value = serde_json::json!({
        "model": {"uri": "model.glb"},
        "resources": {"materials": "materials/materials.json"}
    });
    assert_eq!(pkg_target_name("hero", &m, "model.glb").as_deref(), Some("hero.glb"));
    assert_eq!(pkg_target_name("hero", &m, "materials/materials.json").as_deref(), Some("hero.materials.json"));
    assert_eq!(pkg_target_name("hero", &m, "motions/a.glb").as_deref(), Some("motions/a.glb"));
    assert_eq!(pkg_target_name("hero", &m, "preview.png"), None);
    let screen = serde_json::json!({"resources":{"screen":"screens/screen.json"}});
    assert_eq!(pkg_target_name("hero", &screen, "screens/screen.json").as_deref(), Some("hero.screen.json"));
    assert_eq!(pkg_target_name("hero", &screen, "textures/tvface_normal.png").as_deref(), Some("tvface_normal.png"));
}
