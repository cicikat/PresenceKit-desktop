use super::*;
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_layout_dir() -> PathBuf {
    let unique = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
    std::env::temp_dir().join(format!("emerald-layout-css-test-{}-{unique}", std::process::id()))
}

#[test]
fn reads_css_only_from_the_requested_layout_directory() {
    let layout_dir = temp_layout_dir();
    fs::create_dir_all(layout_dir.join("right-sidebar")).unwrap();
    fs::write(layout_dir.join("right-sidebar").join("layout.css"), ".chat-ui { opacity: .9; }").unwrap();
    assert_eq!(
        read_layout_css_in_dir(&layout_dir, "right-sidebar", "layout.css").unwrap(),
        ".chat-ui { opacity: .9; }"
    );
    fs::remove_dir_all(&layout_dir).unwrap();
}

#[test]
fn lists_layout_manifests_from_layout_directories() {
    let layout_dir = temp_layout_dir();
    fs::create_dir_all(layout_dir.join("sidebar-right")).unwrap();
    fs::write(
        layout_dir.join("sidebar-right").join("layout.json"),
        r#"{"id":"sidebar-right","name":"侧栏在右"}"#,
    )
    .unwrap();
    assert_eq!(
        list_layouts_in_dir(&layout_dir).unwrap(),
        serde_json::json!([{"id":"sidebar-right","name":"侧栏在右"}]),
    );
    fs::remove_dir_all(&layout_dir).unwrap();
}

#[test]
fn rejects_traversal_absolute_paths_and_non_css_files() {
    let layout_dir = temp_layout_dir();
    fs::create_dir_all(layout_dir.join("right-sidebar")).unwrap();
    fs::write(layout_dir.join("right-sidebar").join("layout.css"), "body {}").unwrap();
    for id in [".", "..", "../escape", "..\\escape", "/escape", "C:\\escape"] {
        assert!(read_layout_css_in_dir(&layout_dir, id, "layout.css").is_err(), "id={id}");
    }
    for file in ["../layout.css", "nested/layout.css", "layout.json", "layout.css.txt"] {
        assert!(read_layout_css_in_dir(&layout_dir, "right-sidebar", file).is_err(), "file={file}");
    }
    fs::remove_dir_all(&layout_dir).unwrap();
}
