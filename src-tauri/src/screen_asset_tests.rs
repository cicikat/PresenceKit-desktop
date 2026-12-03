use super::*;
#[test]
fn screen_names_are_plain_and_extension_limited() {
    for name in ["../face.png", "a/b.png", r"a\b.png", "https://x.png", ".face.png", "face.svg", ""] {
        assert!(!plain_screen_name(name, ".png"), "{name}");
    }
    assert!(plain_screen_name("tvface_normal.png", ".png"));
}
#[test]
fn screen_reads_are_bounded_and_missing_is_optional() {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("screen-{}-{stamp}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let real = dir.canonicalize().unwrap();
    assert!(bounded_screen_file(&real, "missing.png", 4).unwrap().is_none());
    fs::write(real.join("face.png"), b"12345").unwrap();
    assert!(bounded_screen_file(&real, "face.png", 4).is_err());
    assert_eq!(bounded_screen_file(&real, "face.png", 5).unwrap().unwrap(), b"12345");
    fs::remove_file(real.join("face.png")).unwrap();
    fs::remove_dir(&real).unwrap();
}
