use super::*;
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_theme_dir() -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!(
        "emerald-theme-css-test-{}-{unique}",
        std::process::id()
    ))
}

#[test]
fn reads_css_only_from_the_requested_theme_directory() {
    let theme_dir = temp_theme_dir();
    fs::create_dir_all(theme_dir.join("plum-mist")).unwrap();
    fs::write(
        theme_dir.join("plum-mist").join("theme.css"),
        ".chat-ui { opacity: .9; }",
    )
    .unwrap();

    assert_eq!(
        read_theme_css_in_dir(&theme_dir, "plum-mist", "theme.css").unwrap(),
        ".chat-ui { opacity: .9; }"
    );

    fs::remove_dir_all(&theme_dir).unwrap();
}

#[test]
fn rejects_traversal_absolute_paths_and_non_css_files() {
    let theme_dir = temp_theme_dir();
    fs::create_dir_all(theme_dir.join("plum-mist")).unwrap();
    fs::write(theme_dir.join("plum-mist").join("theme.css"), "body {}").unwrap();

    for id in [".", "..", "../escape", "..\\escape", "/escape", "C:\\escape"] {
        assert!(
            read_theme_css_in_dir(&theme_dir, id, "theme.css").is_err(),
            "id={id}"
        );
    }
    for file in [
        "../theme.css",
        "nested/theme.css",
        "theme.json",
        "theme.css.txt",
    ] {
        assert!(
            read_theme_css_in_dir(&theme_dir, "plum-mist", file).is_err(),
            "file={file}"
        );
    }

    fs::remove_dir_all(&theme_dir).unwrap();
}
