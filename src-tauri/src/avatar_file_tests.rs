use super::*;
use crate::commands::chat::{ChatAttachment, read_chat_attachment};
use std::time::{SystemTime, UNIX_EPOCH};

#[test]
fn cleanup_removes_only_old_generated_files_for_same_role() {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!(
        "emerald-avatar-cleanup-test-{}-{unique}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).unwrap();

    let images = dir.join("avatars");
    fs::create_dir_all(&images).unwrap();
    let keep = images.join("her_200.png");
    let old_same_role = images.join("her_100.png");
    let staged = images.join("her_300.png");
    let other_role = images.join("you_100.png");
    let default_avatar = images.join("her_default.png");
    let unrelated = dir.join("notes.txt");
    for path in [&staged, &keep, &old_same_role, &other_role, &default_avatar, &unrelated] {
        fs::write(path, []).unwrap();
    }

    use crate::commands::avatar::publish_metadata;
    let metadata = dir.join("avatars.json");
    let old = serde_json::json!({"her": {"path": old_same_role}, "you": {"path": other_role}});
    let new = serde_json::json!({"her": {"path": keep}, "you": {"path": other_role}});
    publish_metadata(&dir, &old.to_string()).unwrap();
    assert!(publish_metadata(&dir, "[]").is_err());
    assert_eq!(fs::read_to_string(&metadata).unwrap(), old.to_string());
    assert!(old_same_role.exists());

    publish_metadata(&dir, &new.to_string()).unwrap();
    assert_eq!(fs::read_to_string(&metadata).unwrap(), new.to_string());
    assert!(staged.exists());
    assert!(keep.exists());
    assert!(!old_same_role.exists());
    assert!(other_role.exists());
    assert!(default_avatar.exists());
    assert!(unrelated.exists());
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn generated_avatar_name_requires_exact_role_and_numeric_timestamp() {
    assert!(is_generated_avatar_for_role("dream_background_day_123.png", "dream_background_day"));
    assert!(!is_generated_avatar_for_role("dream_background_night_123.png", "dream_background_day"));
    assert!(!is_generated_avatar_for_role("her_default.png", "her"));
    assert!(!is_generated_avatar_for_role("her_123.jpg", "her"));
}

#[test]
fn chat_attachment_memory_source_validates_and_decodes() {
    let item = |name: &str, data: &str| ChatAttachment {
        filename: Some(name.into()), file_path: None, data_b64: Some(data.into()),
    };
    let (name, bytes) = read_chat_attachment(item("paste.png", "aGVsbG8=")).unwrap();
    assert_eq!(name, "paste.png");
    assert_eq!(bytes, b"hello");
    // Regression: JS accepting a document must not end in native HTTP 415.
    for name in ["ledger.CSV", "book.xlsx", "scan.pdf", "slides.pptx", "data.json", "script.py"] {
        let (filename, bytes) = read_chat_attachment(item(name, "aGVsbG8=")).unwrap();
        assert_eq!(filename, name);
        assert_eq!(bytes, b"hello");
    }
    assert!(read_chat_attachment(item("paste.exe", "aGVsbG8=")).unwrap_err().starts_with("HTTP 415"));
    assert!(read_chat_attachment(item("paste.png", "!invalid")).unwrap_err().starts_with("HTTP 422"));
    assert!(read_chat_attachment(ChatAttachment {
        filename: Some("paste.png".into()), file_path: Some("unused.png".into()), data_b64: Some("aGVsbG8=".into()),
    }).unwrap_err().starts_with("HTTP 422"));
}

#[test]
fn private_cover_has_an_isolated_storage_role() {
    assert!(is_known_avatar_role("private_cover"));
    assert!(!is_known_avatar_role("../private_cover"));
    assert!(!is_generated_avatar_for_role("chat_background_123.png", "private_cover"));
    assert!(is_generated_avatar_for_role("private_cover_123.png", "private_cover"));
}
