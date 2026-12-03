use super::*;
use std::time::{SystemTime, UNIX_EPOCH};

#[test]
fn lists_supported_dream_fonts_with_compatible_shape() {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let font_dir = std::env::temp_dir().join(format!(
        "emerald-dream-font-test-{}-{unique}",
        std::process::id()
    ));
    fs::create_dir_all(font_dir.join("nested")).unwrap();
    fs::write(font_dir.join("Alpha.ttf"), []).unwrap();
    fs::write(font_dir.join("Beta.WOFF2"), []).unwrap();
    fs::write(font_dir.join("ignored.txt"), []).unwrap();

    let value = list_dream_fonts_in_dir(&font_dir).unwrap();
    fs::remove_dir_all(&font_dir).unwrap();

    assert_eq!(
        value,
        serde_json::json!([
            {
                "fileName": "Alpha.ttf",
                "label": "Alpha",
                "url": "/fonts/Alpha.ttf",
            },
            {
                "fileName": "Beta.WOFF2",
                "label": "Beta",
                "url": "/fonts/Beta.WOFF2",
            },
        ])
    );
}
