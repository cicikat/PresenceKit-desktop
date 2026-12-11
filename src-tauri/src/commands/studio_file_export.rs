use super::studio::read_studio_space_file;
use serde::Deserialize;
use std::{io::Write, path::Path};
use tauri_plugin_dialog::DialogExt;

const MAX_BYTES: usize = 256 * 1024;
const CHANGED: &str = "Studio file changed or incomplete";
#[derive(Deserialize)]
struct Item {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    #[serde(rename = "ref")]
    filename: String,
    revision: u64,
}
#[derive(Deserialize)]
struct Page {
    item: Item,
    content: String,
    size: usize,
    chars: usize,
    truncated: bool,
    next_offset: Option<usize>,
}
#[derive(Default)]
struct Original {
    text: String,
    offset: usize,
    identity: Option<(String, u64, usize, usize)>,
}
impl Original {
    fn add(&mut self, id: &str, p: Page) -> Result<bool, String> {
        let identity = (p.item.filename.clone(), p.item.revision, p.size, p.chars);
        if p.item.id != id
            || p.item.kind != "file"
            || p.size > MAX_BYTES
            || p.chars > p.size
            || self
                .identity
                .as_ref()
                .is_some_and(|first| first != &identity)
            || p.content.len() > p.size.saturating_sub(self.text.len())
        {
            return Err(CHANGED.into());
        }
        let next = self.offset + p.content.chars().count();
        if next > p.chars
            || (p.truncated && (next == self.offset || next >= p.chars))
            || p.next_offset.is_some_and(|cursor| cursor != next)
            || (!p.truncated && (next != p.chars || self.text.len() + p.content.len() != p.size))
        {
            return Err(CHANGED.into());
        }
        self.identity.get_or_insert(identity);
        self.offset = next;
        self.text.push_str(&p.content);
        Ok(!p.truncated)
    }
}
fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}
fn suggestion(filename: &str) -> &str {
    let name = filename.rsplit(['/', '\\']).next().unwrap_or("");
    if name.is_empty()
        || name == "."
        || name == ".."
        || name
            .chars()
            .any(|c| c.is_control() || "<>:\"|?*".contains(c))
    {
        "document.txt"
    } else {
        name
    }
}

/// No caller-controlled local path or bytes. Read only file-class items through their scoped route.
#[tauri::command]
pub async fn save_studio_file_original(
    app: tauri::AppHandle,
    space_id: String,
    item_id: String,
    char_id: String,
) -> Result<bool, String> {
    if !valid_id(&space_id) || !valid_id(&item_id) || char_id.trim().is_empty() {
        return Err("Invalid studio file scope".into());
    }
    let mut full = Original::default();
    for _ in 0..64 {
        let raw = read_studio_space_file(
            app.clone(),
            space_id.clone(),
            item_id.clone(),
            Some(full.offset),
            Some(char_id.clone()),
        )
        .await?;
        // Older backends paged normalized text (e.g. CRLF -> LF). They cannot promise original bytes.
        if raw.get("next_offset").is_none()
            || raw
                .pointer("/item/data/preview_v1/version")
                .and_then(|n| n.as_u64())
                != Some(1)
        {
            return Err("Original file export requires a current server".into());
        }
        let page: Page = serde_json::from_value(raw).map_err(|_| CHANGED.to_owned())?;
        if !full.add(&item_id, page)? {
            continue;
        }
        let label = suggestion(&full.identity.as_ref().ok_or(CHANGED)?.0).to_owned();
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.dialog()
            .file()
            .set_file_name(label)
            .save_file(move |path| {
                let _ = tx.send(path);
            });
        let Some(path) = rx.await.map_err(|_| "Save dialog unavailable")? else {
            return Ok(false);
        };
        let path = path.into_path().map_err(|_| "Invalid selection")?;
        return tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
            let parent = path.parent().ok_or("Invalid selection")?;
            let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|_| "Save failed")?;
            temp.write_all(full.text.as_bytes())
                .map_err(|_| "Save failed")?;
            temp.flush().map_err(|_| "Save failed")?;
            temp.persist(Path::new(&path)).map_err(|_| "Save failed")?;
            Ok(true)
        })
        .await
        .map_err(|_| "Save unavailable".to_owned())?;
    }
    Err(CHANGED.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn page(content: &str, revision: u64, truncated: bool) -> Page {
        Page {
            item: Item {
                id: "item".into(),
                kind: "file".into(),
                filename: "notes/file.md".into(),
                revision,
            },
            content: content.into(),
            size: 9,
            chars: 6,
            truncated,
            next_offset: if truncated { Some(3) } else { None },
        }
    }
    #[test]
    fn exact_crlf_unicode_and_no_spliced_or_partial_original() {
        let mut out = Original::default();
        assert!(!out.add("item", page("x\r\n", 1, true)).unwrap());
        assert!(out.add("item", page("\u{1F408}YZ", 2, false)).is_err());
        assert!(out.add("item", page("\u{1F408}Y", 1, false)).is_err());
        assert!(out.add("item", page("\u{1F408}YZ", 1, false)).unwrap());
        assert_eq!(out.text.as_bytes(), "x\r\n\u{1F408}YZ".as_bytes());
    }
}
